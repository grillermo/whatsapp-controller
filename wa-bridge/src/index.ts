import { initDb } from "./db.js";
import { startSocket } from "./socket.js";
import { buildServer } from "./server.js";
import { PORT, BIND_HOST } from "./config.js";

async function main() {
  initDb();
  await startSocket();
  buildServer().listen(PORT, BIND_HOST, () => {
    console.log(`wa-bridge listening on http://${BIND_HOST}:${PORT}`);
  });
}

main().catch((e) => {
  console.error("Fatal:", e);
  process.exit(1);
});
