import { type SQLiteDatabase } from 'expo-sqlite';
import {
  LocalNotificationRecord,
  LocalNotificationStatus,
  LocalNotificationType,
} from '@/types/database';
import { generateUUID } from '@/services/uuid';

export interface UpsertNotificationInput {
  loan_id: string;
  notification_type: LocalNotificationType;
  channel_id: string;
  group_key: string;
  expo_notification_id: string;
  title: string;
  body: string;
  content_hash: string;
  scheduled_for: string;
}

export const notificationDbHelper = {
  async getScheduled(db: SQLiteDatabase): Promise<LocalNotificationRecord[]> {
    return db.getAllAsync<LocalNotificationRecord>(
      `SELECT * FROM local_notifications WHERE status = 'scheduled' ORDER BY scheduled_for ASC`,
    );
  },

  async getByLoanId(
    db: SQLiteDatabase,
    loanId: string,
  ): Promise<LocalNotificationRecord[]> {
    return db.getAllAsync<LocalNotificationRecord>(
      `SELECT * FROM local_notifications WHERE loan_id = ? ORDER BY scheduled_for ASC`,
      loanId,
    );
  },

  async upsertScheduled(
    db: SQLiteDatabase,
    input: UpsertNotificationInput,
  ): Promise<void> {
    const now = new Date().toISOString();
    const id = generateUUID();

    // Remove any stale row with the same deterministic expo_notification_id or active (loan_id, type)
    await db.runAsync(
      `DELETE FROM local_notifications
       WHERE expo_notification_id = ?
          OR (loan_id = ? AND notification_type = ? AND status = 'scheduled')`,
      input.expo_notification_id,
      input.loan_id,
      input.notification_type,
    );

    await db.runAsync(
      `INSERT INTO local_notifications (
        id, loan_id, notification_type, channel_id, group_key,
        expo_notification_id, title, body, content_hash, scheduled_for,
        status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?)`,
      id,
      input.loan_id,
      input.notification_type,
      input.channel_id,
      input.group_key,
      input.expo_notification_id,
      input.title,
      input.body,
      input.content_hash,
      input.scheduled_for,
      now,
      now,
    );
  },

  async markStatusByExpoId(
    db: SQLiteDatabase,
    expoNotificationId: string,
    status: LocalNotificationStatus,
  ): Promise<void> {
    const now = new Date().toISOString();
    await db.runAsync(
      `UPDATE local_notifications SET status = ?, updated_at = ? WHERE expo_notification_id = ?`,
      status,
      now,
      expoNotificationId,
    );
  },

  async deleteByExpoId(
    db: SQLiteDatabase,
    expoNotificationId: string,
  ): Promise<void> {
    await db.runAsync(
      `DELETE FROM local_notifications WHERE expo_notification_id = ?`,
      expoNotificationId,
    );
  },

  async deleteAll(db: SQLiteDatabase): Promise<void> {
    await db.runAsync(`DELETE FROM local_notifications`);
  },

  async pruneNonScheduledOlderThan(
    db: SQLiteDatabase,
    cutoffIso: string,
  ): Promise<void> {
    await db.runAsync(
      `DELETE FROM local_notifications WHERE status != 'scheduled' AND updated_at < ?`,
      cutoffIso,
    );
  },
};
