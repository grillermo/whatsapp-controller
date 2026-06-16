import Database from "better-sqlite3";

export const db = new Database("wa.db");

export function initDb(): void {
  db.pragma("journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS auth_keys (
      name  TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS contacts (
      jid    TEXT PRIMARY KEY,
      name   TEXT,
      notify TEXT
    );
  `);
}
