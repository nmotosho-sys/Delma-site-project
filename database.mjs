import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';

export function openDatabase() {
  const db = new DatabaseSync(process.env.DELMA_DB_PATH || 'delma.sqlite');
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL');
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const [table, migration] of [['orders', 'drizzle/0000_delma.sql'], ['staff', 'migrations/0001_staff.sql'], ['catalog', 'drizzle/0001_catalog.sql']]) {
      if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)) {
        db.exec(readFileSync(new URL(migration, import.meta.url), 'utf8'));
      }
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return db;
}
