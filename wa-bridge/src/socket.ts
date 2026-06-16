import {
  makeWASocket,
  DisconnectReason,
  fetchLatestBaileysVersion,
  type WASocket,
} from "@whiskeysockets/baileys";
import { Boom } from "@hapi/boom";
import qrcode from "qrcode-terminal";
import pino from "pino";
import { db } from "./db.js";
import { makeSQLiteAuthState } from "./auth.js";
import { upsertContacts, type WAContact } from "./contacts.js";

let sock: WASocket | null = null;

export function getSock(): WASocket {
  if (!sock) throw new Error("WhatsApp socket not ready yet");
  return sock;
}

export async function startSocket(): Promise<void> {
  const { state, saveCreds } = makeSQLiteAuthState(db);
  const { version } = await fetchLatestBaileysVersion();

  sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: "warn" }),
    printQRInTerminal: false,
  });

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      console.log("Scan this QR code with WhatsApp (Settings → Linked Devices → Link a Device):");
      qrcode.generate(qr, { small: true });
    }

    if (connection === "open") {
      console.log("✅  WhatsApp connected");
    }

    if (connection === "close") {
      const statusCode = (lastDisconnect?.error as Boom | undefined)?.output?.statusCode;
      const loggedOut  = statusCode === DisconnectReason.loggedOut;

      if (loggedOut) {
        console.log("❌  Logged out — delete wa.db auth_keys rows and restart to re-scan.");
      } else {
        console.log(`⟳  Connection closed (${statusCode}), reconnecting…`);
        startSocket().catch(console.error);
      }
    }
  });

  sock.ev.on("messaging-history.set", ({ contacts }) => {
    if (contacts?.length) upsertContacts(db, contacts as WAContact[]);
  });

  sock.ev.on("contacts.upsert", (contacts) => {
    upsertContacts(db, contacts as WAContact[]);
  });

  sock.ev.on("contacts.update", (contacts) => {
    upsertContacts(db, contacts as WAContact[]);
  });
}
