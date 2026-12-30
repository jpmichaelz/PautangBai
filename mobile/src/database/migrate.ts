import { type SQLiteDatabase } from 'expo-sqlite';
import { V1_MIGRATION_SQL } from './migrations/v1';
import { V2_MIGRATION_SQL } from './migrations/v2';

export const DATABASE_NAME = 'pautangbai.db';
export const CURRENT_DATABASE_VERSION = 2;

export async function migrateDbIfNeeded(db: SQLiteDatabase): Promise<void> {
  // Enforce foreign keys on every connection (SQLite resets this pragma per connection)
  await db.execAsync('PRAGMA foreign_keys = ON;');

  const result = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const currentDbVersion = result?.user_version ?? 0;

  if (currentDbVersion >= CURRENT_DATABASE_VERSION) {
    return;
  }

  if (currentDbVersion < 1) {
    await db.execAsync(V1_MIGRATION_SQL);
  }

  if (currentDbVersion < 2) {
    await db.execAsync(V2_MIGRATION_SQL);
  }

  await db.execAsync(`PRAGMA user_version = ${CURRENT_DATABASE_VERSION}`);
}
