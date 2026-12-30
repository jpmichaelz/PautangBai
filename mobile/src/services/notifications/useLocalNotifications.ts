import { useCallback, useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import * as Notifications from 'expo-notifications';
import { useRootNavigationState, useRouter } from 'expo-router';
import { type SQLiteDatabase } from 'expo-sqlite';
import { outboxHelper } from '@/services/sync/outbox';
import {
  ensureNotificationChannels,
  ensureNotificationHandlerConfigured,
  isNotificationsSupported,
  markNotificationTapped,
  reconcileNotifications,
  scheduleNotificationReconcile,
  type NotificationTapPayload,
} from './notificationService';

/**
 * Mounts offline local notification lifecycle & tap deep-linking once AppTabs is active:
 * 1. Configures foreground presentation and Android channels.
 * 2. Reconciles SQLite schedules on launch, foreground resume, and any DB mutation.
 * 3. Routes both cold-start and warm notification taps to the relevant loan or borrower.
 */
export function useLocalNotifications(db: SQLiteDatabase): void {
  const router = useRouter();
  const rootNavState = useRootNavigationState();
  const isNavReady = Boolean(rootNavState?.key);
  const handledResponseIdsRef = useRef<Set<string>>(new Set());

  const handleNotificationResponse = useCallback(
    (response: Notifications.NotificationResponse | null | undefined) => {
      if (!response || !isNavReady) return;
      if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) {
        return;
      }

      const requestId = response.notification.request.identifier;
      const dedupeKey = `${requestId}:${response.notification.date}`;
      if (handledResponseIdsRef.current.has(dedupeKey)) {
        return;
      }
      handledResponseIdsRef.current.add(dedupeKey);

      const rawData = response.notification.request.content.data as
        | NotificationTapPayload
        | undefined;
      const loanId =
        typeof rawData?.loanId === 'string' && rawData.loanId.length > 0
          ? rawData.loanId
          : undefined;
      const borrowerId =
        typeof rawData?.borrowerId === 'string' && rawData.borrowerId.length > 0
          ? rawData.borrowerId
          : undefined;

      void markNotificationTapped(db, requestId);

      router.navigate({
        pathname: '/borrowers',
        params: {
          ...(loanId ? { openLoanId: loanId } : {}),
          ...(borrowerId ? { openBorrowerId: borrowerId } : {}),
          t: String(Date.now()),
        },
      });

      try {
        Notifications.clearLastNotificationResponse();
      } catch {
        // Ignore on unsupported platforms
      }
    },
    [db, isNavReady, router],
  );

  // Lifecycle: channels, mutation hook, initial reconcile, and foreground resume
  useEffect(() => {
    if (!isNotificationsSupported()) return;

    ensureNotificationHandlerConfigured();

    let cancelled = false;
    void (async () => {
      try {
        await ensureNotificationChannels();
        if (!cancelled) {
          await reconcileNotifications(db);
        }
      } catch (err) {
        console.warn('Local notification setup error:', err);
      }
    })();

    const removeMutationListener = outboxHelper.addMutationListener(
      (database) => {
        scheduleNotificationReconcile(database, 350);
      },
    );

    const handleAppStateChange = (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        scheduleNotificationReconcile(db, 400);
      }
    };

    const appStateSub = AppState.addEventListener(
      'change',
      handleAppStateChange,
    );

    return () => {
      cancelled = true;
      removeMutationListener();
      appStateSub.remove();
    };
  }, [db]);

  // Tap routing: cold-start check + live listener once navigation tree is ready
  useEffect(() => {
    if (!isNotificationsSupported() || !isNavReady) return;

    // Cold-start tap check (SDK 58 synchronous API)
    try {
      const lastResponse = Notifications.getLastNotificationResponse();
      if (lastResponse) {
        handleNotificationResponse(lastResponse);
      }
    } catch {
      // Ignore on unsupported runtimes
    }

    const sub = Notifications.addNotificationResponseReceivedListener(
      (response) => {
        handleNotificationResponse(response);
      },
    );

    return () => {
      sub.remove();
    };
  }, [handleNotificationResponse, isNavReady]);
}
