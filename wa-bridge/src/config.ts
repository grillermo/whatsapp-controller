import "dotenv/config";

export const PORT      = parseInt(process.env.PORT      ?? "8088", 10);
export const BIND_HOST = process.env.BIND_HOST           ?? "127.0.0.1";
export const BRIDGE_TOKEN = process.env.BRIDGE_TOKEN     ?? "";
