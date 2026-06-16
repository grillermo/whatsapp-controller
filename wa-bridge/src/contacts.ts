import type Database from "better-sqlite3";

export interface WAContact {
  id: string;
  name?: string | null;
  notify?: string | null;
}

export interface ContactRow {
  jid: string;
  name: string | null;
  notify: string | null;
}

const upsertStmt = (db: Database.Database) => db.prepare(`
  INSERT INTO contacts (jid, name, notify)
  VALUES (@jid, @name, @notify)
  ON CONFLICT(jid) DO UPDATE SET
    name   = COALESCE(excluded.name,   contacts.name),
    notify = COALESCE(excluded.notify, contacts.notify)
`);

export function upsertContacts(db: Database.Database, contacts: WAContact[]): void {
  const stmt = upsertStmt(db);
  const tx = db.transaction((rows: WAContact[]) => {
    for (const c of rows) {
      if (!c.id) continue;
      stmt.run({ jid: c.id, name: c.name ?? null, notify: c.notify ?? null });
    }
  });
  tx(contacts);
}

export function searchContacts(db: Database.Database, query: string): ContactRow[] {
  const like = `%${query.toLowerCase()}%`;
  return db.prepare(
    "SELECT jid, name, notify FROM contacts WHERE LOWER(name) LIKE ? OR LOWER(notify) LIKE ? OR LOWER(jid) LIKE ?"
  ).all(like, like, like) as ContactRow[];
}
