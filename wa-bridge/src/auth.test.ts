import { describe, it, expect, beforeEach } from "vitest";
import Database from "better-sqlite3";
import { makeSQLiteAuthState } from "./auth.js";

let db: Database.Database;

beforeEach(() => {
  db = new Database(":memory:");
  db.exec("CREATE TABLE auth_keys (name TEXT PRIMARY KEY, value TEXT NOT NULL)");
});

describe("makeSQLiteAuthState", () => {
  it("persists and reloads creds across instances", async () => {
    const a = makeSQLiteAuthState(db);
    (a.state.creds as any).testField = 42;
    await a.saveCreds();

    const b = makeSQLiteAuthState(db);
    expect((b.state.creds as any).testField).toBe(42);
  });

  it("stores signal keys and retrieves them", async () => {
    const a = makeSQLiteAuthState(db);
    await a.state.keys.set({ "pre-key": { "1": { a: 1 } as any } });
    const got = await a.state.keys.get("pre-key", ["1"]);
    expect(got["1"]).toEqual({ a: 1 });
  });

  it("deletes signal keys when set to null", async () => {
    const a = makeSQLiteAuthState(db);
    await a.state.keys.set({ "pre-key": { "1": { a: 1 } as any } });
    await a.state.keys.set({ "pre-key": { "1": null as any } });
    const gone = await a.state.keys.get("pre-key", ["1"]);
    expect(gone["1"]).toBeUndefined();
  });

  it("returns empty object for unknown key ids", async () => {
    const a = makeSQLiteAuthState(db);
    const result = await a.state.keys.get("pre-key", ["nonexistent"]);
    expect(result["nonexistent"]).toBeUndefined();
  });
});
