import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import {
  AndroidImportance,
  IosAuthorizationStatus,
} from 'expo-notifications';
import { type SQLiteDatabase } from 'expo-sqlite';
import { borrowerHelper } from '@/db-helpers/borrowers';
import { loanHelper } from '@/db-helpers/loans';
import { paymentHelper } from '@/db-helpers/payments';
import { notificationDbHelper } from '@/db-helpers/notifications';
import { syncStateHelper } from '@/services/sync/syncService';
import { calculateLoanBalance } from '@/services/balance/calculateBalance';
import { formatPHP } from '@/services/interest/calculateInterest';
import {
  diffCalendarDays,
  getLocalDateString,
  isValidDateString,
} from '@/services/date/dateUtils';
import { enforceImmersiveSystemBars } from '@/utils/system-bars';
import {
  CHANNEL_OVERDUE,
  CHANNEL_UPCOMING,
  DEFAULT_NOTIFICATION_PREFS,
  NOTIFICATION_CHANNEL_GROUP_ID,
  NOTIFICATION_GROUP_KEY,
  NOTIFICATION_ID_PREFIX,
  NOTIFICATION_PREF_KEYS,
  type NotificationPreferences,
  type NotificationTapPayload,
  planLoanNotifications,
} from './notificationPlanner';

export {
  CHANNEL_OVERDUE,
  CHANNEL_UPCOMING,
  DEFAULT_NOTIFICATION_PREFS,
  NOTIFICATION_CHANNEL_GROUP_ID,
  NOTIFICATION_GROUP_KEY,
  NOTIFICATION_PREF_KEYS,
  type NotificationPreferences,
  type NotificationTapPayload,
};

let handlerConfigured = false;
let channelsConfigured = false;
let activeReconcilePromise: Promise<number> | null = null;
let needsRerun = false;
let reconcileTimer: ReturnType<typeof setTimeout> | null = null;
let pendingDb: SQLiteDatabase | null = null;

export function isNotificationsSupported(): boolean {
  return Platform.OS === 'android' || Platform.OS === 'ios';
}

/**
 * Configure foreground notification presentation once on native platforms.
 * On Android, shouldPlaySound: true is required for heads-up drop-down banners.
 */
export function ensureNotificationHandlerConfigured(): void {
  if (!isNotificationsSupported() || handlerConfigured) return;
  handlerConfigured = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

/**
 * Create Android notification channel group and upcoming/overdue channels.
 * Must be called BEFORE requesting permissions on Android 13+ (API 33+).
 */
export async function ensureNotificationChannels(): Promise<void> {
  if (Platform.OS !== 'android' || channelsConfigured) return;

  await Notifications.setNotificationChannelGroupAsync(
    NOTIFICATION_CHANNEL_GROUP_ID,
    {
      name: 'Payment Reminders',
    },
  );

  await Promise.all([
    Notifications.setNotificationChannelAsync(CHANNEL_UPCOMING, {
      name: 'Upcoming Due Dates',
      description: 'Reminders for loans due soon or due today',
      groupId: NOTIFICATION_CHANNEL_GROUP_ID,
      importance: AndroidImportance.HIGH,
      sound: 'default',
      enableVibrate: true,
      vibrationPattern: [0, 200, 120, 200],
      lightColor: '#287A63',
      showBadge: true,
    }),
    Notifications.setNotificationChannelAsync(CHANNEL_OVERDUE, {
      name: 'Overdue Payments',
      description: 'Follow-up reminders for past-due balances',
      groupId: NOTIFICATION_CHANNEL_GROUP_ID,
      importance: AndroidImportance.HIGH,
      sound: 'default',
      enableVibrate: true,
      vibrationPattern: [0, 250, 150, 250],
      lightColor: '#B83D3D',
      showBadge: true,
    }),
  ]);

  channelsConfigured = true;
}

export interface PermissionSummary {
  granted: boolean;
  canAskAgain: boolean;
  status: Notifications.PermissionStatus | 'unsupported';
}

export async function getNotificationPermissionStatus(): Promise<PermissionSummary> {
  if (!isNotificationsSupported()) {
    return { granted: false, canAskAgain: false, status: 'unsupported' };
  }
  const settings = await Notifications.getPermissionsAsync();
  const granted =
    settings.granted ||
    settings.ios?.status === IosAuthorizationStatus.PROVISIONAL;
  return {
    granted,
    canAskAgain: settings.canAskAgain,
    status: settings.status,
  };
}

export async function requestNotificationPermissions(): Promise<PermissionSummary> {
  if (!isNotificationsSupported()) {
    return { granted: false, canAskAgain: false, status: 'unsupported' };
  }

  // Channels must exist before Android 13+ permission prompt
  await ensureNotificationChannels();

  const current = await getNotificationPermissionStatus();
  if (current.granted) {
    return current;
  }

  const requested = await Notifications.requestPermissionsAsync({
    ios: {
      allowAlert: true,
      allowBadge: true,
      allowSound: true,
    },
  });

  // Android 13 permission dialog can briefly reveal system bars
  enforceImmersiveSystemBars();

  const granted =
    requested.granted ||
    requested.ios?.status === IosAuthorizationStatus.PROVISIONAL;

  return {
    granted,
    canAskAgain: requested.canAskAgain,
    status: requested.status,
  };
}

export async function getNotificationPreferences(
  db: SQLiteDatabase,
): Promise<NotificationPreferences> {
  const [enabledRaw, hourRaw, upcomingRaw, overdueRaw] = await Promise.all([
    syncStateHelper.get(db, NOTIFICATION_PREF_KEYS.enabled),
    syncStateHelper.get(db, NOTIFICATION_PREF_KEYS.hour),
    syncStateHelper.get(db, NOTIFICATION_PREF_KEYS.notifyUpcoming),
    syncStateHelper.get(db, NOTIFICATION_PREF_KEYS.notifyOverdue),
  ]);

  const parsedHour = hourRaw !== null ? parseInt(hourRaw, 10) : NaN;

  return {
    enabled:
      enabledRaw === null
        ? DEFAULT_NOTIFICATION_PREFS.enabled
        : enabledRaw === 'true',
    hour:
      Number.isInteger(parsedHour) && parsedHour >= 0 && parsedHour <= 23
        ? parsedHour
        : DEFAULT_NOTIFICATION_PREFS.hour,
    notifyUpcoming:
      upcomingRaw === null
        ? DEFAULT_NOTIFICATION_PREFS.notifyUpcoming
        : upcomingRaw === 'true',
    notifyOverdue:
      overdueRaw === null
        ? DEFAULT_NOTIFICATION_PREFS.notifyOverdue
        : overdueRaw === 'true',
  };
}

export async function updateNotificationPreferences(
  db: SQLiteDatabase,
  updates: Partial<NotificationPreferences>,
  options?: { skipDebounce?: boolean },
): Promise<NotificationPreferences> {
  const ops: Promise<void>[] = [];
  if (updates.enabled !== undefined) {
    ops.push(
      syncStateHelper.set(
        db,
        NOTIFICATION_PREF_KEYS.enabled,
        String(updates.enabled),
      ),
    );
  }
  if (updates.hour !== undefined) {
    ops.push(
      syncStateHelper.set(
        db,
        NOTIFICATION_PREF_KEYS.hour,
        String(updates.hour),
      ),
    );
  }
  if (updates.notifyUpcoming !== undefined) {
    ops.push(
      syncStateHelper.set(
        db,
        NOTIFICATION_PREF_KEYS.notifyUpcoming,
        String(updates.notifyUpcoming),
      ),
    );
  }
  if (updates.notifyOverdue !== undefined) {
    ops.push(
      syncStateHelper.set(
        db,
        NOTIFICATION_PREF_KEYS.notifyOverdue,
        String(updates.notifyOverdue),
      ),
    );
  }
  await Promise.all(ops);
  const next = await getNotificationPreferences(db);
  if (!options?.skipDebounce) {
    scheduleNotificationReconcile(db, 100);
  }
  return next;
}

/**
 * Cancel all scheduled OS notifications owned by PautangBai and clear SQLite schedule rows.
 * Waits for any in-flight reconcile pass and cancels pending timers first so no ghost alarms survive.
 */
export async function cancelAllAppNotifications(
  db: SQLiteDatabase,
): Promise<void> {
  if (reconcileTimer) {
    clearTimeout(reconcileTimer);
    reconcileTimer = null;
  }
  needsRerun = false;
  pendingDb = null;

  if (activeReconcilePromise) {
    await activeReconcilePromise.catch(() => {});
  }

  if (isNotificationsSupported()) {
    try {
      await Notifications.cancelAllScheduledNotificationsAsync();
      await Notifications.dismissAllNotificationsAsync();
    } catch (err) {
      console.warn('Failed to cancel OS notifications:', err);
    }
  }

  try {
    await notificationDbHelper.deleteAll(db);
  } catch (err) {
    console.warn('Failed to clear local_notifications rows:', err);
  }
}

export async function markNotificationTapped(
  db: SQLiteDatabase,
  expoNotificationId: string,
): Promise<void> {
  if (!expoNotificationId.startsWith(NOTIFICATION_ID_PREFIX)) return;
  try {
    await notificationDbHelper.markStatusByExpoId(
      db,
      expoNotificationId,
      'tapped',
    );
  } catch (err) {
    console.warn('Failed to mark notification tapped:', err);
  }
}

async function runReconcilePass(db: SQLiteDatabase): Promise<number> {
  if (!isNotificationsSupported()) return 0;

  ensureNotificationHandlerConfigured();
  await ensureNotificationChannels();

  const [prefs, permission] = await Promise.all([
    getNotificationPreferences(db),
    getNotificationPermissionStatus(),
  ]);

  const [existingDbRows, osScheduled] = await Promise.all([
    notificationDbHelper.getScheduled(db),
    Notifications.getAllScheduledNotificationsAsync(),
  ]);

  const osAppIds = new Set(
    osScheduled
      .map((req) => req.identifier)
      .filter((id) => id.startsWith(NOTIFICATION_ID_PREFIX)),
  );

  // If reminders are disabled or OS permission is not granted, cancel all pending PautangBai reminders
  if (!prefs.enabled || !permission.granted) {
    for (const id of osAppIds) {
      await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
    }
    for (const row of existingDbRows) {
      await notificationDbHelper.markStatusByExpoId(
        db,
        row.expo_notification_id,
        'cancelled',
      );
    }
    return 0;
  }

  const [borrowers, loans, payments] = await Promise.all([
    borrowerHelper.getAll(db),
    loanHelper.getAll(db),
    paymentHelper.getAll(db),
  ]);

  const desiredList = planLoanNotifications({
    loans,
    borrowers,
    payments,
    prefs,
  });

  const desiredMap = new Map(desiredList.map((item) => [item.expoId, item]));
  const dbMap = new Map(
    existingDbRows.map((row) => [row.expo_notification_id, row]),
  );

  // 1. Cancel OS notifications that are no longer desired or whose content/time changed
  const idsToCancel = new Set<string>();
  for (const id of osAppIds) {
    const desired = desiredMap.get(id);
    const dbRow = dbMap.get(id);
    if (!desired || !dbRow || dbRow.content_hash !== desired.contentHash) {
      idsToCancel.add(id);
    }
  }
  for (const row of existingDbRows) {
    const desired = desiredMap.get(row.expo_notification_id);
    if (!desired) {
      idsToCancel.add(row.expo_notification_id);
    }
  }

  for (const id of idsToCancel) {
    await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
    if (!desiredMap.has(id)) {
      await notificationDbHelper.markStatusByExpoId(db, id, 'cancelled');
    }
  }

  // 2. Schedule missing or changed notifications and persist to SQLite
  for (const item of desiredList) {
    const existingRow = dbMap.get(item.expoId);
    const alreadySyncedInOs =
      osAppIds.has(item.expoId) &&
      existingRow &&
      existingRow.content_hash === item.contentHash;

    if (alreadySyncedInOs) continue;

    const payload: NotificationTapPayload = {
      loanId: item.loanId,
      borrowerId: item.borrowerId,
      notificationType: item.type,
      targetScreen: 'borrowers',
    };

    await Notifications.scheduleNotificationAsync({
      identifier: item.expoId,
      content: {
        title: item.title,
        body: item.body,
        color: item.color,
        sound: 'default',
        autoDismiss: true,
        threadIdentifier: item.groupKey,
        data: payload,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: item.scheduledFor,
        channelId: item.channelId,
      },
    });

    await notificationDbHelper.upsertScheduled(db, {
      loan_id: item.loanId,
      notification_type: item.type,
      channel_id: item.channelId,
      group_key: item.groupKey,
      expo_notification_id: item.expoId,
      title: item.title,
      body: item.body,
      content_hash: item.contentHash,
      scheduled_for: item.scheduledForIso,
    });
  }

  // 3. Keep local_notifications compact (prune cancelled/tapped older than 30 days)
  const pruneCutoff = new Date(
    Date.now() - 30 * 24 * 60 * 60 * 1000,
  ).toISOString();
  await notificationDbHelper.pruneNonScheduledOlderThan(db, pruneCutoff);

  return desiredList.length;
}

/**
 * Serialized reconcile with dirty-rerun flag so overlapping mutations never race
 * and never silently drop the latest DB state.
 */
export async function reconcileNotifications(
  db: SQLiteDatabase,
): Promise<number> {
  if (!isNotificationsSupported()) return 0;

  if (reconcileTimer) {
    clearTimeout(reconcileTimer);
    reconcileTimer = null;
  }

  if (activeReconcilePromise) {
    needsRerun = true;
    pendingDb = db;
    return activeReconcilePromise;
  }

  activeReconcilePromise = (async () => {
    let scheduledCount = 0;
    try {
      let targetDb: SQLiteDatabase | null = db;
      while (targetDb) {
        needsRerun = false;
        scheduledCount = await runReconcilePass(targetDb);
        if (needsRerun && pendingDb) {
          targetDb = pendingDb;
          pendingDb = null;
        } else {
          targetDb = null;
        }
      }
    } catch (err) {
      console.warn('Notification reconcile error:', err);
    } finally {
      activeReconcilePromise = null;
    }
    return scheduledCount;
  })();

  return activeReconcilePromise;
}

/**
 * Debounced non-blocking reconcile trigger for DB mutations and lifecycle events.
 */
export function scheduleNotificationReconcile(
  db: SQLiteDatabase,
  delayMs: number = 350,
): void {
  if (!isNotificationsSupported()) return;
  pendingDb = db;
  if (reconcileTimer) clearTimeout(reconcileTimer);
  reconcileTimer = setTimeout(() => {
    reconcileTimer = null;
    const target = pendingDb;
    pendingDb = null;
    if (target) {
      void reconcileNotifications(target);
    }
  }, delayMs);
}

/**
 * Trigger a pair of immediate grouped notifications (Upcoming + Overdue)
 * using real SQLite loans when available so Android grouping & tap routing
 * can be verified offline right away.
 */
export async function sendGroupedTestNotifications(
  db: SQLiteDatabase,
): Promise<{ ok: boolean; reason?: string }> {
  if (!isNotificationsSupported()) {
    return {
      ok: false,
      reason: 'Local notifications are only available on Android and iOS devices.',
    };
  }

  ensureNotificationHandlerConfigured();
  const permission = await requestNotificationPermissions();
  if (!permission.granted) {
    return {
      ok: false,
      reason: permission.canAskAgain
        ? 'Notification permission was denied.'
        : 'Notifications are disabled in system settings.',
    };
  }

  const [borrowers, loans, payments] = await Promise.all([
    borrowerHelper.getAll(db),
    loanHelper.getAll(db),
    paymentHelper.getAll(db),
  ]);

  const borrowerMap = new Map(
    borrowers
      .filter((b) => !b.deleted_at && b.status !== 'archived')
      .map((b) => [b.id, b]),
  );
  const activeLoans = loans
    .filter((l) => !l.deleted_at && l.status !== 'cancelled')
    .map((loan) => {
      const loanPayments = payments.filter(
        (p) => p.loan_id === loan.id && !p.deleted_at,
      );
      return {
        loan,
        borrower: borrowerMap.get(loan.borrower_id),
        balance: calculateLoanBalance(loan, loanPayments),
      };
    })
    .filter((item) => item.borrower && item.balance.remainingBalanceMinor > 0);

  const overdueSample =
    activeLoans.find((item) => item.balance.isOverdue) ?? activeLoans[0];
  const upcomingSample =
    activeLoans.find(
      (item) => !item.balance.isOverdue && item.loan.id !== overdueSample?.loan.id,
    ) ??
    activeLoans[1] ??
    overdueSample;

  const stamp = Date.now();

  const firstPayload: NotificationTapPayload = {
    loanId: overdueSample?.loan.id,
    borrowerId: overdueSample?.borrower?.id,
    notificationType: 'test',
    targetScreen: 'borrowers',
  };

  const secondPayload: NotificationTapPayload = {
    loanId: upcomingSample?.loan.id,
    borrowerId: upcomingSample?.borrower?.id,
    notificationType: 'test',
    targetScreen: 'borrowers',
  };

  const todayStr = getLocalDateString(new Date());
  const overdueDays =
    overdueSample?.balance.isOverdue &&
    overdueSample.loan.due_date &&
    isValidDateString(overdueSample.loan.due_date)
      ? Math.max(1, diffCalendarDays(overdueSample.loan.due_date, todayStr))
      : null;
  const overdueAmount = formatPHP(
    overdueSample?.balance.remainingBalanceMinor ?? 330000,
  );
  const upcomingAmount = formatPHP(
    upcomingSample?.balance.remainingBalanceMinor ?? 325000,
  );

  // Explicit ChannelAwareTriggerInput ({ channelId }) so Android respects channel importance
  await Notifications.scheduleNotificationAsync({
    identifier: `pb-test:${stamp}:1`,
    content: {
      title: overdueSample?.borrower?.name ?? 'Juan dela Cruz',
      body: overdueDays
        ? `Overdue by ${overdueDays} ${overdueDays === 1 ? 'day' : 'days'} · ${overdueAmount}`
        : `Overdue · ${overdueAmount}`,
      color: '#B83D3D',
      sound: 'default',
      autoDismiss: true,
      threadIdentifier: NOTIFICATION_GROUP_KEY,
      data: firstPayload,
    },
    trigger:
      Platform.OS === 'android' ? { channelId: CHANNEL_OVERDUE } : null,
  });

  await Notifications.scheduleNotificationAsync({
    identifier: `pb-test:${stamp}:2`,
    content: {
      title: upcomingSample?.borrower?.name ?? 'Maria Santos',
      body: `Due tomorrow · ${upcomingAmount}`,
      color: '#287A63',
      sound: 'default',
      autoDismiss: true,
      threadIdentifier: NOTIFICATION_GROUP_KEY,
      data: secondPayload,
    },
    trigger:
      Platform.OS === 'android' ? { channelId: CHANNEL_UPCOMING } : null,
  });

  return { ok: true };
}
