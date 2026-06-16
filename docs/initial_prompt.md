# Initial Prompt

> Verbatim record of the original request that kicked off this project.

You are an expert Full-Stack Developer specializing in Ruby on Rails and Node.js.

I need you to build `whatsapp-controller`, a scheduled WhatsApp messaging system designed to run on a personal server. The system will send pre-scheduled messages daily to specific contacts while minimizing the risk of a ban.

Because Ruby lacks a native, headless WhatsApp Multi-Device library, the architecture will consist of a primary Rails application and a lightweight Node.js microservice bridge.

## System Architecture
1. **Rails Backend (`/whatsapp-controller`)**: Manages the database, scheduling, and background job queue. It will use the `http` gem to send payloads to the Node bridge.
2. **Node Bridge (`/wa-bridge`)**: A local Express.js service running `@whiskeysockets/baileys` to maintain the WhatsApp session and execute messages.

## Part 1: Rails Application Setup

The Rails application must strictly adhere to the following blueprint:

* **Core:** Rails 8 using **Ruby 3.4.7** (managed via `rbenv`). Hardcode this in the `Gemfile` and `.ruby-version`.
* **Git:** Create a robust `.gitignore` including macOS defaults (`.DS_Store`), Rails `tmp/`, `log/`, and `.env` files.
* **Database Engine:** PostgreSQL. Initialize `whatsapp-controller_development`, `whatsapp-controller_test`, and `whatsapp-controller_production`. Use a unified schema.
* **Services:**
  * Cache: Configure Rails to use PostgreSQL as the cache store.
  * Active Job: Configure `solid_queue` as the queue adapter. Ensure all cache and queue tables are in the primary schema.
* **Testing:** Replace default Minitest with **RSpec**.
* **Health Check:** Implement a `/health` endpoint (dedicated controller) returning `200 OK` only if the database connection and attached services are operational.
* **HTTP Client:** Install and configure the `http` gem (https://github.com/httprb/http) to communicate with the Node bridge.

### Rails Business Logic Requirements
* **Scheduling:** Create a model (e.g., `ScheduledMessage`) to store the target phone number, payload, and cron schedule.
* **Job Execution:** Create a Solid Queue worker that processes these messages.
* **Anti-Ban (Jitter):** Inside the worker, before sending the HTTP request to the Node bridge, implement a randomized delay (jitter) of 15 seconds to 5 minutes.
* **Contact Lookup (Rails):** Create a method or service object that uses the `http` gem to query `GET /contacts/search?name=...` on the Node bridge.
* **Avatar Fetching (Rails):** Add a method to query `GET /contacts/avatar?jid=...` on the Node bridge to retrieve a temporary image URL on-demand. Do not scrape these URLs in bulk.

## Part 2: Node.js WhatsApp Bridge Setup

Create a lightweight Express service in a `/wa-bridge` directory at the root of the project.

* **Stack:** Node.js (TypeScript), Express, `@whiskeysockets/baileys`, and `better-sqlite3` for persistent, lightweight database storage.
* **Database Initialization:** Set up a local SQLite database (`wa.db`). Ensure two tables are created on startup: `auth_keys` (to store Baileys session keys/values) and `contacts` (columns: `jid` PRIMARY KEY, `name`, `notify`).
* **Authentication (SQLite):** Do not use Baileys' default `useMultiFileAuthState`. Instead, implement a custom `useSQLiteAuthState` function that adheres to Baileys' `AuthenticationState` interface. It must read, write, and delete signal keys from the `auth_keys` table so the session survives server restarts. Print the initial QR code to the terminal.
* **Message Sending Endpoint:** Expose a single internal `POST /send` endpoint that accepts a JSON payload: `{ "phone": "1234567890", "message": "Hello" }`.
  * Anti-Ban: When the endpoint receives a request, append `@s.whatsapp.net` to the number, trigger the "Typing..." presence update for 3-5 seconds, and then send the message.
* **Local Contact Storage (SQLite):**
  * Do not use `makeInMemoryStore`. Instead, listen to Baileys' socket events (`messaging-history.set`, `contacts.upsert`, and `contacts.update`). When contact data is pushed, upsert it directly into the `contacts` SQLite table.
  * Expose a `GET /contacts/search` endpoint that accepts a `name` query parameter. Perform a local SQL query (`SELECT * FROM contacts WHERE LOWER(name) LIKE ? OR LOWER(notify) LIKE ?`) to find matches. This ensures zero network requests are made to Meta's servers during a search.
* **On-Demand Profile Pictures:**
  * Expose a `GET /contacts/avatar` endpoint that accepts a `jid`.
  * Use `sock.profilePictureUrl(jid, 'image')` to fetch the temporary high-res WhatsApp CDN image URL. Wrap this in a `try/catch` to gracefully return a `404` or placeholder if the user has no avatar, if privacy settings block it, or if the request times out.

## Part 3: Orchestration (Helper Script)

Create a `./serve-dev` bash script in the root directory to run the full stack via `tmux` (Rails server, Solid Queue worker, Node bridge in three panes).

## Documentation

Add a README.md explaining the purpose, architecture, and how to install and run it. Add a `docs/` folder storing this prompt as `initial_prompt.md`.

---

## Clarifying Decisions (answered before planning)

| Topic | Decision |
|-------|----------|
| **Scheduler** | DB-driven dispatcher: one recurring Solid Queue task scans the DB each minute and enqueues due messages. |
| **Bridge auth** | Shared-secret `X-Bridge-Token` header; bridge binds to `127.0.0.1` only. |
| **Build scope** | Full build + run setup; verify everything that can run locally. |
| **Message cadence** | Strictly one-off sends driven by `send_at`. No `cron_schedule` column and no message-level recurrence. |
| **Rails mode** | Full-stack (NOT API mode) — Hotwire/Stimulus for the UI. |

### Added feature: `/schedule` web UI

A full-stack page at `/schedule` that lets the user: (1) choose from previously-saved contacts, or search by name; (2) see results as `full name - phone` in a dropdown; (3) pick one; (4) enter a message; (5) submit to schedule it; (6) see a success message on 200, or (7) the error on failure; (8) picked contacts are remembered and offered first on the next visit. Backed by a `SavedContact` model and `SchedulesController` (`new` / `search` proxy to the bridge / `create`).
