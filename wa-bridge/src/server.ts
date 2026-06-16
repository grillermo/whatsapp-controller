import express, { type Request, type Response, type NextFunction } from "express";
import { BRIDGE_TOKEN } from "./config.js";
import { db } from "./db.js";
import { searchContacts } from "./contacts.js";
import { getSock } from "./socket.js";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function tokenMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (req.header("X-Bridge-Token") !== BRIDGE_TOKEN) {
    res.status(401).json({ error: "unauthorized" });
    return;
  }
  next();
}

export function buildServer() {
  const app = express();
  app.use(express.json());

  // Public — no token required
  app.get("/health", (_req, res) => {
    let connected = false;
    try { connected = !!getSock().user; } catch { /* not ready */ }
    res.json({ status: "ok", connected });
  });

  // All routes below require the shared secret
  app.use(tokenMiddleware);

  app.post("/send", async (req: Request, res: Response) => {
    const { phone, message } = req.body as { phone?: unknown; message?: unknown };
    if (!phone || !message) {
      res.status(400).json({ error: "phone and message are required" });
      return;
    }
    try {
      const sock = getSock();
      const digits = String(phone).replace(/\D/g, "");
      const jid    = `${digits}@s.whatsapp.net`;

      await sock.presenceSubscribe(jid);
      await sock.sendPresenceUpdate("composing", jid);

      const typingMs = 3000 + Math.floor(Math.random() * 2000); // 3–5 seconds
      await sleep(typingMs);

      await sock.sendPresenceUpdate("paused", jid);
      await sock.sendMessage(jid, { text: String(message) });

      res.json({ status: "sent", jid });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "unknown error";
      res.status(502).json({ error: msg });
    }
  });

  app.get("/contacts/search", (req: Request, res: Response) => {
    const name = req.query.name as string | undefined;
    if (!name) {
      res.status(400).json({ error: "name query parameter is required" });
      return;
    }
    res.json(searchContacts(db, name));
  });

  app.get("/contacts/avatar", async (req: Request, res: Response) => {
    const jid = req.query.jid as string | undefined;
    if (!jid) {
      res.status(400).json({ error: "jid query parameter is required" });
      return;
    }
    try {
      const url = await getSock().profilePictureUrl(jid, "image");
      if (!url) { res.status(404).json({ error: "no avatar" }); return; }
      res.json({ url });
    } catch {
      res.status(404).json({ error: "avatar unavailable or privacy restricted" });
    }
  });

  return app;
}
