import { Share } from "react-native";
import type { SQLiteDatabase } from "expo-sqlite";
import { borrowerHelper } from "@/db-helpers/borrowers";
import { loanHelper } from "@/db-helpers/loans";
import { paymentHelper } from "@/db-helpers/payments";
import { formatPHP } from "@/services/interest/calculateInterest";
import {
  cancelAllAppNotifications,
  reconcileNotifications,
} from "@/services/notifications/notificationService";
import { syncStateHelper } from "@/services/sync/syncService";
import type { LanguageCode } from "@/i18n/types";

export interface BackupPayload {
  borrowers: Record<string, any>[];
  loans: Record<string, any>[];
  payments?: Record<string, any>[];
}

export type ParseBackupResult =
  | {
      ok: true;
      data: BackupPayload;
      counts: { borrowers: number; loans: number; payments: number };
    }
  | {
      ok: false;
      title: string;
      message: string;
    };

export async function exportBackupJSON(db: SQLiteDatabase): Promise<void> {
  const [borrowers, allLoans, allPayments] = await Promise.all([
    borrowerHelper.getAll(db),
    loanHelper.getAll(db),
    paymentHelper.getAll(db),
  ]);

  // Keep exported JSON referentially intact so restore succeeds under PRAGMA foreign_keys = ON
  const borrowerIds = new Set(borrowers.map((b) => b.id));
  const loans = allLoans.filter((l) => borrowerIds.has(l.borrower_id));
  const loanIds = new Set(loans.map((l) => l.id));
  const payments = allPayments.filter((p) => loanIds.has(p.loan_id));

  const backupData = {
    app: "PautangBai",
    version: "1.0.0",
    schema: "v1",
    exportedAt: new Date().toISOString(),
    summary: {
      borrowers: borrowers.length,
      loans: loans.length,
      payments: payments.length,
    },
    borrowers,
    loans,
    payments,
  };

  await Share.share({
    title: "PautangBai Full Backup",
    message: JSON.stringify(backupData, null, 2),
  });
}

export async function exportLoansCSV(db: SQLiteDatabase): Promise<void> {
  const [borrowers, loans] = await Promise.all([
    borrowerHelper.getAll(db),
    loanHelper.getAll(db),
  ]);

  let csv =
    "Borrower Name,Phone,Address,Principal,Interest Type,Interest Rate,Loan Date,Due Date,Status\n";
  const borrowerMap = new Map(borrowers.map((b) => [b.id, b]));

  loans.forEach((l) => {
    const b = borrowerMap.get(l.borrower_id);
    const name = (b?.name || "Unknown").replace(/"/g, '""');
    const phone = (b?.phone || "").replace(/"/g, '""');
    const address = (b?.address || "").replace(/"/g, '""');
    const formattedPrincipal = formatPHP(l.principal_minor).replace(/"/g, '""');
    const rate = l.interest_rate ? `${l.interest_rate}%` : "0%";

    csv += `"${name}","${phone}","${address}","${formattedPrincipal}","${l.interest_type}","${rate}","${l.loan_date}","${l.due_date || "None"}","${l.status}"\n`;
  });

  await Share.share({
    title: "PautangBai Lending Book (CSV)",
    message: csv,
  });
}

export function parseBackupJSON(rawInput: string): ParseBackupResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      ok: false,
      title: "Empty Input",
      message: "Please paste your PautangBai JSON backup content.",
    };
  }

  let parsed: any;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return {
      ok: false,
      title: "Invalid JSON",
      message: "Could not parse the pasted text as JSON. Check for truncation.",
    };
  }

  if (
    !parsed ||
    typeof parsed !== "object" ||
    !Array.isArray(parsed.borrowers) ||
    !Array.isArray(parsed.loans)
  ) {
    return {
      ok: false,
      title: "Invalid Format",
      message:
        "The pasted text is not a valid PautangBai backup JSON structure.",
    };
  }

  const paymentCount = Array.isArray(parsed.payments)
    ? parsed.payments.length
    : 0;

  return {
    ok: true,
    data: parsed as BackupPayload,
    counts: {
      borrowers: parsed.borrowers.length,
      loans: parsed.loans.length,
      payments: paymentCount,
    },
  };
}

export async function restoreBackupData(
  db: SQLiteDatabase,
  parsed: BackupPayload,
): Promise<void> {
  const nowIso = new Date().toISOString();

  // Filter records for referential integrity before touching SQLite so backups from older
  // installs (with soft-deleted parents) never fail under PRAGMA foreign_keys = ON.
  const validBorrowers = parsed.borrowers.filter(
    (b) => b && typeof b.id === "string" && b.id.length > 0 && typeof b.name === "string",
  );
  const validBorrowerIds = new Set(validBorrowers.map((b) => b.id));

  const validLoans = parsed.loans.filter(
    (l) =>
      l &&
      typeof l.id === "string" &&
      l.id.length > 0 &&
      typeof l.borrower_id === "string" &&
      validBorrowerIds.has(l.borrower_id) &&
      typeof l.principal_minor === "number" &&
      typeof l.loan_date === "string",
  );
  const validLoanIds = new Set(validLoans.map((l) => l.id));

  const validPayments = Array.isArray(parsed.payments)
    ? parsed.payments.filter(
        (p) =>
          p &&
          typeof p.id === "string" &&
          p.id.length > 0 &&
          typeof p.loan_id === "string" &&
          validLoanIds.has(p.loan_id) &&
          typeof p.amount_minor === "number" &&
          typeof p.payment_date === "string",
      )
    : [];

  await db.withTransactionAsync(async () => {
    await db.execAsync(`
      DELETE FROM local_notifications;
      DELETE FROM payments;
      DELETE FROM loans;
      DELETE FROM borrowers;
      DELETE FROM sync_queue;
    `);

    for (const b of validBorrowers) {
      await db.runAsync(
        `INSERT INTO borrowers (id, name, phone, email, address, notes, status, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        b.id,
        b.name,
        b.phone ?? null,
        b.email ?? null,
        b.address ?? null,
        b.notes ?? null,
        b.status ?? "active",
        b.created_at || nowIso,
        b.updated_at || nowIso,
        b.deleted_at ?? null,
      );
    }

    for (const l of validLoans) {
      await db.runAsync(
        `INSERT INTO loans (id, borrower_id, principal_minor, currency, interest_type, fixed_charge_minor, interest_rate, interest_period, interest_start_date, loan_date, due_date, notes, status, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        l.id,
        l.borrower_id,
        l.principal_minor,
        l.currency ?? "PHP",
        l.interest_type ?? "none",
        l.fixed_charge_minor ?? 0,
        l.interest_rate ?? null,
        l.interest_period ?? null,
        l.interest_start_date ?? null,
        l.loan_date,
        l.due_date ?? null,
        l.notes ?? null,
        l.status ?? "active",
        l.created_at || nowIso,
        l.updated_at || nowIso,
        l.deleted_at ?? null,
      );
    }

    for (const p of validPayments) {
      await db.runAsync(
        `INSERT INTO payments (id, loan_id, amount_minor, payment_date, payment_method, reference, notes, allocation_json, sync_status, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        p.id,
        p.loan_id,
        p.amount_minor,
        p.payment_date,
        p.payment_method ?? null,
        p.reference ?? null,
        p.notes ?? null,
        p.allocation_json ?? null,
        p.sync_status ?? "pending",
        p.created_at || nowIso,
        p.updated_at || nowIso,
        p.deleted_at ?? null,
      );
    }
  });

  // Only clear & rebuild OS notifications after the SQLite transaction commits,
  // so a failed/rolled-back restore never wipes existing reminders.
  await cancelAllAppNotifications(db);
  await reconcileNotifications(db);
}

export async function clearLocalDatabase(db: SQLiteDatabase): Promise<void> {
  await cancelAllAppNotifications(db);
  await db.execAsync(`
    DELETE FROM local_notifications;
    DELETE FROM payments;
    DELETE FROM loans;
    DELETE FROM borrowers;
    DELETE FROM sync_queue;
    DELETE FROM sync_state WHERE key NOT LIKE 'pref_%';
  `);
}

export const LANGUAGE_PREF_KEY = "pref_language";

const VALID_LANGUAGES = new Set<string>(["en", "ceb", "fil"]);

export async function getLanguagePreference(
  db: SQLiteDatabase,
): Promise<LanguageCode> {
  const raw = await syncStateHelper.get(db, LANGUAGE_PREF_KEY);
  return raw && VALID_LANGUAGES.has(raw) ? (raw as LanguageCode) : "en";
}

export async function saveLanguagePreference(
  db: SQLiteDatabase,
  language: LanguageCode,
): Promise<void> {
  await syncStateHelper.set(db, LANGUAGE_PREF_KEY, language);
}
