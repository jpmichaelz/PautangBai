import { Borrower, Loan, LocalNotificationType, Payment } from '@/types/database';
import { calculateLoanBalance } from '@/services/balance/calculateBalance';
import { formatPHP } from '@/services/interest/calculateInterest';
import {
  addDays,
  buildLocalDateAtTime,
  diffCalendarDays,
  getLocalDateString,
  isValidDateString,
} from '@/services/date/dateUtils';

export const NOTIFICATION_CHANNEL_GROUP_ID = 'pautangbai-payments';
export const CHANNEL_UPCOMING = 'pautangbai-upcoming';
export const CHANNEL_OVERDUE = 'pautangbai-overdue';

/**
 * Shared threadIdentifier / Android group key.
 * On Android (Expo SDK 58), notifications sharing a threadIdentifier automatically
 * collapse into a single expandable PautangBai bundle with native InboxStyle summary.
 */
export const NOTIFICATION_GROUP_KEY = 'pautangbai-reminders';

export const NOTIFICATION_ID_PREFIX = 'pb:';
export const MAX_OS_SCHEDULED_NOTIFICATIONS = 50;

export const NOTIFICATION_PREF_KEYS = {
  enabled: 'pref_notifications_enabled',
  hour: 'pref_notification_hour',
  notifyUpcoming: 'pref_notify_upcoming',
  notifyOverdue: 'pref_notify_overdue',
} as const;

export interface NotificationPreferences {
  enabled: boolean;
  hour: number;
  notifyUpcoming: boolean;
  notifyOverdue: boolean;
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPreferences = {
  enabled: true,
  hour: 9,
  notifyUpcoming: true,
  notifyOverdue: true,
};

export interface NotificationTapPayload {
  loanId?: string;
  borrowerId?: string;
  notificationType?: LocalNotificationType | 'test';
  targetScreen?: 'borrowers';
  [key: string]: unknown;
}

export interface PlannedNotification {
  expoId: string;
  loanId: string;
  borrowerId: string;
  type: LocalNotificationType;
  channelId: string;
  groupKey: string;
  title: string;
  body: string;
  color: string;
  scheduledFor: Date;
  scheduledForIso: string;
  contentHash: string;
}

const COLOR_UPCOMING = '#287A63';
const COLOR_OVERDUE = '#B83D3D';

export function buildNotificationIdentifier(
  loanId: string,
  type: LocalNotificationType,
): string {
  return `${NOTIFICATION_ID_PREFIX}${loanId}:${type}`;
}

export function buildNotificationContentHash(parts: {
  channelId: string;
  groupKey: string;
  title: string;
  body: string;
  color: string;
  scheduledForIso: string;
}): string {
  return [
    parts.channelId,
    parts.groupKey,
    parts.title,
    parts.body,
    parts.color,
    parts.scheduledForIso,
  ].join('|');
}

function buildPlannedItem(params: {
  loanId: string;
  borrowerId: string;
  borrowerName: string;
  dueDateStr: string;
  remainingBalanceMinor: number;
  type: LocalNotificationType;
  triggerDateStr: string;
  triggerDate: Date;
}): PlannedNotification {
  const {
    loanId,
    borrowerId,
    borrowerName,
    dueDateStr,
    remainingBalanceMinor,
    type,
    triggerDateStr,
    triggerDate,
  } = params;

  const amount = formatPHP(remainingBalanceMinor);
  const isOverdue =
    type === 'overdue_1d' ||
    type === 'overdue_3d' ||
    type === 'overdue_7d' ||
    type === 'overdue_followup';

  // Android renders `title` in semibold/bold; keep it strictly to the borrower's name
  // and place the concise status + balance in `body` right underneath.
  const title = borrowerName;
  let body: string;

  if (type === 'upcoming_3d') {
    body = `Due in 3 days · ${amount}`;
  } else if (type === 'upcoming_1d') {
    body = `Due tomorrow · ${amount}`;
  } else if (type === 'due_today') {
    body = `Due today · ${amount}`;
  } else {
    const overdueDays = Math.max(1, diffCalendarDays(dueDateStr, triggerDateStr));
    body = `Overdue by ${overdueDays} ${overdueDays === 1 ? 'day' : 'days'} · ${amount}`;
  }

  const channelId = isOverdue ? CHANNEL_OVERDUE : CHANNEL_UPCOMING;
  const color = isOverdue ? COLOR_OVERDUE : COLOR_UPCOMING;
  const scheduledForIso = triggerDate.toISOString();
  const expoId = buildNotificationIdentifier(loanId, type);

  return {
    expoId,
    loanId,
    borrowerId,
    type,
    channelId,
    groupKey: NOTIFICATION_GROUP_KEY,
    title,
    body,
    color,
    scheduledFor: triggerDate,
    scheduledForIso,
    contentHash: buildNotificationContentHash({
      channelId,
      groupKey: NOTIFICATION_GROUP_KEY,
      title,
      body,
      color,
      scheduledForIso,
    }),
  };
}

/**
 * Pure planner that computes the exact set of future local notifications for all
 * eligible active loans, sorted chronologically and capped to MAX_OS_SCHEDULED_NOTIFICATIONS.
 */
export function planLoanNotifications(input: {
  loans: Loan[];
  borrowers: Borrower[];
  payments: Payment[];
  prefs: NotificationPreferences;
  now?: Date;
}): PlannedNotification[] {
  const { loans, borrowers, payments, prefs } = input;
  const now = input.now ?? new Date();

  if (!prefs.enabled || (!prefs.notifyUpcoming && !prefs.notifyOverdue)) {
    return [];
  }

  const hour = Number.isInteger(prefs.hour) && prefs.hour >= 0 && prefs.hour <= 23
    ? prefs.hour
    : DEFAULT_NOTIFICATION_PREFS.hour;

  const todayStr = getLocalDateString(now);
  const minTriggerMs = now.getTime() + 5_000;

  // Exclude soft-deleted or archived borrowers
  const activeBorrowerMap = new Map<string, Borrower>();
  for (const borrower of borrowers) {
    if (!borrower.deleted_at && borrower.status !== 'archived') {
      activeBorrowerMap.set(borrower.id, borrower);
    }
  }

  // Group non-deleted payments by loan_id
  const paymentsByLoanId = new Map<string, Payment[]>();
  for (const payment of payments) {
    if (payment.deleted_at) continue;
    const list = paymentsByLoanId.get(payment.loan_id);
    if (list) {
      list.push(payment);
    } else {
      paymentsByLoanId.set(payment.loan_id, [payment]);
    }
  }

  const planned: PlannedNotification[] = [];

  for (const loan of loans) {
    if (loan.deleted_at) continue;
    if (loan.status === 'paid' || loan.status === 'cancelled') continue;
    if (!loan.due_date || !isValidDateString(loan.due_date)) continue;

    const borrower = activeBorrowerMap.get(loan.borrower_id);
    if (!borrower) continue;

    const loanPayments = paymentsByLoanId.get(loan.id) ?? [];
    const balance = calculateLoanBalance(loan, loanPayments);
    if (balance.remainingBalanceMinor <= 0) continue;

    const candidates: { type: LocalNotificationType; dateStr: string }[] = [];

    if (prefs.notifyUpcoming) {
      candidates.push(
        { type: 'upcoming_3d', dateStr: addDays(loan.due_date, -3) },
        { type: 'upcoming_1d', dateStr: addDays(loan.due_date, -1) },
        { type: 'due_today', dateStr: loan.due_date },
      );
    }

    let scheduledOverdueCount = 0;
    if (prefs.notifyOverdue) {
      const overdueCandidates: { type: LocalNotificationType; dateStr: string }[] = [
        { type: 'overdue_1d', dateStr: addDays(loan.due_date, 1) },
        { type: 'overdue_3d', dateStr: addDays(loan.due_date, 3) },
        { type: 'overdue_7d', dateStr: addDays(loan.due_date, 7) },
      ];
      for (const c of overdueCandidates) {
        const dt = buildLocalDateAtTime(c.dateStr, hour, 0);
        if (dt && dt.getTime() > minTriggerMs) {
          candidates.push(c);
          scheduledOverdueCount++;
        }
      }

      // If loan is already past all fixed overdue milestones (+7d), schedule one
      // deterministic follow-up reminder at the next reminder slot.
      if (loan.due_date < todayStr && scheduledOverdueCount === 0) {
        const todaySlot = buildLocalDateAtTime(todayStr, hour, 0);
        const followupDateStr =
          todaySlot && todaySlot.getTime() > minTriggerMs
            ? todayStr
            : addDays(todayStr, 1);
        candidates.push({ type: 'overdue_followup', dateStr: followupDateStr });
      }
    }

    for (const candidate of candidates) {
      const triggerDate = buildLocalDateAtTime(candidate.dateStr, hour, 0);
      if (!triggerDate || triggerDate.getTime() <= minTriggerMs) continue;

      planned.push(
        buildPlannedItem({
          loanId: loan.id,
          borrowerId: borrower.id,
          borrowerName: borrower.name,
          dueDateStr: loan.due_date,
          remainingBalanceMinor: balance.remainingBalanceMinor,
          type: candidate.type,
          triggerDateStr: candidate.dateStr,
          triggerDate,
        }),
      );
    }
  }

  planned.sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime());

  // ponytail: OS pending cap (50 of iOS's 64 limit); app-open reconcile rolls later loans in
  return planned.slice(0, MAX_OS_SCHEDULED_NOTIFICATIONS);
}
