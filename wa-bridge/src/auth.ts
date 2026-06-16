import type Database from "better-sqlite3";
import {
  initAuthCreds,
  BufferJSON,
  proto,
  type AuthenticationCreds,
  type AuthenticationState,
  type SignalDataTypeMap,
} from "@whiskeysockets/baileys";

export function makeSQLiteAuthState(db: Database.Database): {
  state: AuthenticationState;
  saveCreds: () => Promise<void>;
} {
  const stmtRead  = db.prepare<[string], { value: string }>("SELECT value FROM auth_keys WHERE name = ?");
  const stmtWrite = db.prepare("INSERT INTO auth_keys (name, value) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value");
  const stmtDel   = db.prepare("DELETE FROM auth_keys WHERE name = ?");

  const get = (name: string): unknown => {
    const row = stmtRead.get(name);
    return row ? JSON.parse(row.value, BufferJSON.reviver) : undefined;
  };

  const set = (name: string, data: unknown): void => {
    if (data === null || data === undefined) stmtDel.run(name);
    else stmtWrite.run(name, JSON.stringify(data, BufferJSON.replacer));
  };

  const creds: AuthenticationCreds = (get("creds") as AuthenticationCreds | undefined) ?? initAuthCreds();

  return {
    state: {
      creds,
      keys: {
        get: async <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
          const result: { [id: string]: SignalDataTypeMap[T] } = {};
          for (const id of ids) {
            let value = get(`${type}-${id}`) as SignalDataTypeMap[T] | undefined;
            if (type === "app-state-sync-key" && value) {
              value = proto.Message.AppStateSyncKeyData.fromObject(value) as unknown as SignalDataTypeMap[T];
            }
            if (value !== undefined) result[id] = value;
          }
          return result;
        },
        set: async (data) => {
          for (const type in data) {
            const map = (data as Record<string, Record<string, unknown>>)[type];
            for (const id in map) set(`${type}-${id}`, map[id]);
          }
        },
      },
    },
    saveCreds: async () => set("creds", creds),
  };
}
