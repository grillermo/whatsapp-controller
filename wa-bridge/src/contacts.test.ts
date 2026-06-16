import { describe, it, expect, beforeEach } from "vitest";
import Database from "better-sqlite3";
import { upsertContacts, searchContacts } from "./contacts.js";

let db: Database.Database;

beforeEach(() => {
  db = new Database(":memory:");
  db.exec("CREATE TABLE contacts (jid TEXT PRIMARY KEY, name TEXT, notify TEXT)");
});

describe("contacts", () => {
  it("upserts and searches case-insensitively on name", () => {
    upsertContacts(db, [{ id: "1@s.whatsapp.net", name: "Mom", notify: "Mommy" }]);
    expect(searchContacts(db, "mom").length).toBe(1);
    expect(searchContacts(db, "MOM")[0].jid).toBe("1@s.whatsapp.net");
  });

  it("finds by notify field", () => {
    upsertContacts(db, [{ id: "2@s.whatsapp.net", notify: "Bob" }]);
    expect(searchContacts(db, "BOB")[0].jid).toBe("2@s.whatsapp.net");
  });

  it("updates name without wiping existing notify (COALESCE)", () => {
    upsertContacts(db, [{ id: "1@s.whatsapp.net", notify: "B" }]);
    upsertContacts(db, [{ id: "1@s.whatsapp.net", name: "Bob" }]);
    const r = searchContacts(db, "bob")[0];
    expect(r.name).toBe("Bob");
    expect(r.notify).toBe("B");
  });

  it("returns empty array when no match", () => {
    upsertContacts(db, [{ id: "1@s.whatsapp.net", name: "Alice" }]);
    expect(searchContacts(db, "zzz")).toEqual([]);
  });

  it("skips contacts without an id", () => {
    upsertContacts(db, [{ id: "" }]);
    expect(searchContacts(db, "")).toEqual([]);
  });
});
