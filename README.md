# whatsapp-controller

A personal-server scheduled WhatsApp messaging system. Schedule one-off messages to contacts from a web UI; the system delivers them via an unofficial WhatsApp Multi-Device session while applying anti-ban mitigations.

> **⚠️ Legal / ToS notice:** This project uses an unofficial WhatsApp client library. Automated messaging violates WhatsApp's Terms of Service. Your account may be banned. Use at your own risk and only for personal, low-volume automation.

---

## Architecture

```
Browser
  │
  ▼
Rails 8 (port 3000)           PostgreSQL
  ├─ /schedule UI             ├─ whatsapp-controller_development
  ├─ /health                  ├─ solid_queue_* tables
  ├─ Solid Queue (recurring)  └─ solid_cache_entries
  │    └─ DispatchDueMessagesJob  (every minute)
  │         └─ SendMessageJob (jitter 15s–5min)
  │               │
  │         POST /send (X-Bridge-Token)
  │               ▼
  └─────► wa-bridge (127.0.0.1:8088)       SQLite (wa.db)
               Express + Baileys            ├─ auth_keys
               └─ WhatsApp session          └─ contacts
```

**Anti-ban measures:**
- Rails `SendMessageJob` sleeps a random 15 seconds to 5 minutes before calling the bridge (jitter).
- The bridge sends a "typing…" presence update for 3–5 seconds before every message.
- Profile pictures are fetched on-demand only (`/contacts/avatar`) — never bulk-scraped.
- Contact search is fully local (SQLite `LIKE` query) — zero extra network requests to Meta.

---

## Prerequisites

| Tool | Version |
|------|---------|
| rbenv + Ruby | 3.4.7 |
| Bundler | ≥ 2 |
| PostgreSQL | ≥ 14 (must be running) |
| Node.js | ≥ 20 (v25 tested) |
| npm | ≥ 10 |
| tmux | any recent |

---

## Installation

### 1. Clone and enter the repo

```bash
git clone <repo-url> whatsapp-controller
cd whatsapp-controller
```

### 2. Configure environment variables

```bash
cp .env.example .env
# Edit .env:
#   BRIDGE_TOKEN — generate a long random string (openssl rand -hex 32)
#   DATABASE_USERNAME / DATABASE_PASSWORD — your Postgres credentials (often blank locally)
```

```bash
cp wa-bridge/.env.example wa-bridge/.env
# Paste the same BRIDGE_TOKEN value you put in the root .env
```

### 3. Install Ruby dependencies

```bash
bundle install
```

### 4. Set up the database

```bash
bin/rails db:create db:migrate
```

### 5. Install Node bridge dependencies

```bash
cd wa-bridge && npm install && cd ..
```

---

## Running the app

```bash
./serve-dev
```

This opens a tmux session with three panes:

| Pane | Process |
|------|---------|
| Top | `rails server` (port 3000) |
| Bottom left | Solid Queue worker |
| Bottom right | Node WhatsApp bridge |

**First run:** The bottom-right pane will display a QR code. Open WhatsApp on your phone → Settings → Linked Devices → Link a Device, then scan it. The session is persisted in `wa-bridge/wa.db` and survives restarts.

---

## Using the `/schedule` UI

1. Visit `http://localhost:3000/schedule`.
2. **Search** — Type a contact name and click **Search**. Results appear as `Full Name - phone number` in a dropdown. Pick one.
3. **Or choose a saved contact** — Contacts you've scheduled to before appear in a dropdown at the top; selecting one skips the search step.
4. **Message** — Type the message text.
5. **Send at** — Optional. Leave blank to send as soon as possible (next dispatcher tick ≤ 1 minute, plus jitter).
6. Click **Schedule message**.
   - Green message = success.
   - Red message = validation error or bridge problem.
7. After a successful schedule, that contact is saved and will appear in the saved-contacts dropdown on your next visit.

---

## Scheduling from the Rails console

```ruby
# Send as soon as possible (next minute + jitter)
ScheduledMessage.create!(phone: "15551234567", message: "Hey!", send_at: Time.current)

# Send at a specific future time
ScheduledMessage.create!(
  phone: "15551234567",
  message: "Happy birthday!",
  send_at: Time.zone.parse("2026-12-25 09:00:00")
)
```

---

## Health check

```bash
curl http://localhost:3000/health
# {"status":"ok","checks":{"database":true,"cache":true,"queue":true},"time":"..."}
```

Returns `503` with `"status":"degraded"` if any check fails.

---

## Running the test suite

```bash
# Rails (RSpec)
bundle exec rspec

# Node bridge (vitest)
cd wa-bridge && npm test
```

---

## Project structure

```
whatsapp-controller/
├─ app/
│   ├─ controllers/
│   │   ├─ health_controller.rb     — /health liveness check
│   │   └─ schedules_controller.rb  — /schedule UI + search + create
│   ├─ jobs/
│   │   ├─ dispatch_due_messages_job.rb  — runs every minute, enqueues due sends
│   │   └─ send_message_job.rb          — jitter + bridge POST
│   ├─ models/
│   │   ├─ scheduled_message.rb     — phone, message, send_at, status
│   │   └─ saved_contact.rb         — remembered contacts (jid, name, phone)
│   ├─ services/
│   │   └─ bridge_client.rb         — http gem wrapper for the Node bridge
│   └─ javascript/controllers/
│       └─ schedule_controller.js   — Stimulus: search, pick, submit, success/error
├─ wa-bridge/
│   └─ src/
│       ├─ auth.ts       — custom SQLite Baileys auth state
│       ├─ contacts.ts   — upsert + search helpers
│       ├─ db.ts         — SQLite init (auth_keys, contacts tables)
│       ├─ server.ts     — Express endpoints (/send, /contacts/search, /contacts/avatar)
│       ├─ socket.ts     — Baileys connection + QR + event listeners
│       ├─ config.ts     — env loading
│       └─ index.ts      — entry point
├─ serve-dev             — tmux launcher
├─ .env.example
└─ docs/
    ├─ initial_prompt.md
    └─ superpowers/plans/2026-06-16-whatsapp-controller.md
```
