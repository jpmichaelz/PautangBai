import type { SQLiteDatabase } from "expo-sqlite";
import type { Loan, LoanInterestType } from "@/types/database";
import type { FrogMood } from "@/components/frog";
import { loanHelper } from "@/db-helpers/loans";
import { generateUUID } from "@/services/uuid";
import {
  getNotificationPermissionStatus,
  getNotificationPreferences,
  requestNotificationPermissions,
  scheduleNotificationReconcile,
} from "@/services/notifications/notificationService";
import {
  getLocalDateString,
  addDays,
  addWeeks,
  addMonthsSafe,
  isValidDateString,
} from "@/services/date/dateUtils";

export type LoanDateMode = "today" | "yesterday" | "custom";
export type DueDateDaysOption = "none" | "15" | "30" | "60" | "custom";

export interface UtangFormInput {
  selectedBorrowerId: string;
  principalMinor: number;
  interestType: LoanInterestType;
  calculatedFeeMinor: number;
  percentageRateInput: string;
  termUnits: string;
  loanDateMode: LoanDateMode;
  customLoanDate: string;
  dueDateDays: DueDateDaysOption;
  customDueDate: string;
  loanNotes: string;
}

export type UtangValidationField =
  | "borrower"
  | "principal"
  | "loanDate"
  | "dueDate";

export interface UtangFeedbackError {
  type: "error";
  mood?: FrogMood;
  title: string;
  message: string;
  buttonText?: string;
  field?: UtangValidationField;
}

export type UtangValidationResult =
  | {
      ok: true;
      loanDateStr: string;
      dueDateStr: string | null;
    }
  | {
      ok: false;
      feedback: UtangFeedbackError;
    };

export type SaveUtangResult =
  | { ok: true; loan: Loan }
  | { ok: false; feedback: UtangFeedbackError };

export function resolveUtangDueDate(params: {
  loanDateStr: string;
  interestType: LoanInterestType;
  termUnits: string;
  dueDateDays: DueDateDaysOption;
  customDueDate: string;
}): string | null {
  const { loanDateStr, interestType, termUnits, dueDateDays, customDueDate } =
    params;

  if (interestType === "percentage_daily") {
    const days = Math.max(1, parseInt(termUnits, 10) || 1);
    return addDays(loanDateStr, days);
  }
  if (interestType === "percentage_weekly") {
    const weeks = Math.max(1, parseInt(termUnits, 10) || 1);
    return addWeeks(loanDateStr, weeks);
  }
  if (interestType === "percentage_monthly") {
    const months = Math.max(1, parseInt(termUnits, 10) || 1);
    return addMonthsSafe(loanDateStr, months);
  }
  if (dueDateDays === "custom") {
    return customDueDate.trim() || null;
  }
  if (dueDateDays !== "none") {
    const days = parseInt(dueDateDays, 10) || 30;
    return addDays(loanDateStr, days);
  }
  return null;
}

export function validateUtangInput(
  input: UtangFormInput,
  todayStr: string = getLocalDateString(),
): UtangValidationResult {
  if (!input.selectedBorrowerId) {
    return {
      ok: false,
      feedback: {
        type: "error",
        mood: "thinking",
        title: "Kinsa ang Mangungutang?",
        message:
          "Palihug pagpili o pagdugang og mangungutang una ilista kining pautang.",
        buttonText: "Pili og Mangungutang",
        field: "borrower",
      },
    };
  }

  if (input.principalMinor <= 0) {
    return {
      ok: false,
      feedback: {
        type: "error",
        mood: "thinking",
        title: "Pila ang Pautang?",
        message:
          "Palihug ibutang ang insaktong kantidad sa pautang (pananglitan: ₱1,000 o ₱5,000).",
        buttonText: "Tarunga ang Kantidad",
        field: "principal",
      },
    };
  }

  let loanDateStr = todayStr;
  if (input.loanDateMode === "yesterday") {
    loanDateStr = addDays(todayStr, -1);
  } else if (input.loanDateMode === "custom") {
    const trimmed = input.customLoanDate.trim();
    if (!isValidDateString(trimmed)) {
      return {
        ok: false,
        feedback: {
          type: "error",
          mood: "thinking",
          title: "Sayop ang Petsa sa Utang",
          message:
            "Palihug gamita ang YYYY-MM-DD nga format (pananglitan: 2026-10-15).",
          buttonText: "Tarunga ang Petsa",
          field: "loanDate",
        },
      };
    }
    loanDateStr = trimmed;
  }

  const isPeriodInterest =
    input.interestType === "percentage_daily" ||
    input.interestType === "percentage_weekly" ||
    input.interestType === "percentage_monthly";

  if (!isPeriodInterest && input.dueDateDays === "custom") {
    const trimmedDue = input.customDueDate.trim();
    if (!isValidDateString(trimmedDue)) {
      return {
        ok: false,
        feedback: {
          type: "error",
          mood: "thinking",
          title: "Sayop ang Tingbayad (Due Date)",
          message:
            "Palihug gamita ang YYYY-MM-DD nga format (pananglitan: 2026-11-30).",
          buttonText: "Tarunga ang Petsa",
          field: "dueDate",
        },
      };
    }
    if (trimmedDue < loanDateStr) {
      return {
        ok: false,
        feedback: {
          type: "error",
          mood: "thinking",
          title: "Sayop ang Tingbayad (Due Date)",
          message: `Ang tingbayad (${trimmedDue}) dili pwede mas sayo kaysa petsa sa utang (${loanDateStr}).`,
          buttonText: "Tarunga ang Petsa",
          field: "dueDate",
        },
      };
    }
  }

  const dueDateStr = resolveUtangDueDate({
    loanDateStr,
    interestType: input.interestType,
    termUnits: input.termUnits,
    dueDateDays: input.dueDateDays,
    customDueDate: input.customDueDate,
  });

  return { ok: true, loanDateStr, dueDateStr };
}

export async function saveUtang(
  db: SQLiteDatabase,
  input: UtangFormInput,
): Promise<SaveUtangResult> {
  const validation = validateUtangInput(input);
  if (!validation.ok) {
    return validation;
  }

  const { loanDateStr, dueDateStr } = validation;
  const id = generateUUID();

  const savedLoan = await loanHelper.create(db, {
    id,
    borrower_id: input.selectedBorrowerId,
    principal_minor: input.principalMinor,
    currency: "PHP",
    interest_type: input.interestType,
    fixed_charge_minor: input.calculatedFeeMinor,
    interest_rate: input.interestType.startsWith("percentage")
      ? input.percentageRateInput.trim() || null
      : null,
    interest_period:
      input.interestType === "percentage_daily"
        ? "daily"
        : input.interestType === "percentage_weekly"
          ? "weekly"
          : input.interestType === "percentage_monthly"
            ? "monthly"
            : null,
    interest_start_date: loanDateStr,
    loan_date: loanDateStr,
    due_date: dueDateStr,
    notes: input.loanNotes.trim() || null,
    status: "active",
    server_version: null,
  });

  if (savedLoan.due_date) {
    // Non-blocking: if user hasn't been prompted for reminder permission yet, ask politely once
    void (async () => {
      try {
        const [prefs, perm] = await Promise.all([
          getNotificationPreferences(db),
          getNotificationPermissionStatus(),
        ]);
        if (prefs.enabled && perm.status === "undetermined" && perm.canAskAgain) {
          const res = await requestNotificationPermissions();
          if (res.granted) {
            scheduleNotificationReconcile(db, 100);
          }
        }
      } catch {
        // Non-fatal: loan is already safely persisted in SQLite
      }
    })();
  }

  return { ok: true, loan: savedLoan };
}
