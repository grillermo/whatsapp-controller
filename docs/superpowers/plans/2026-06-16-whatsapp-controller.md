# WhatsApp Controller Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a scheduled WhatsApp messaging system for a personal server — a Rails 8 app owns scheduling/jobs/data and talks over local HTTP to a Node.js Baileys bridge that holds the WhatsApp session.

**Architecture:** Two processes on one machine. Rails (PostgreSQL, Solid Queue, Solid Cache) stores `ScheduledMessage` rows; a recurring Solid Queue task scans the DB every minute and enqueues a `SendMessageJob` for each due message. That job sleeps a random 15s–5min (jitter), then POSTs to the Node bridge. The Node bridge (Express + TypeScript + better-sqlite3) keeps the Baileys session alive with a custom SQLite auth store, mirrors contacts into SQLite from socket events, sends messages with a typing-presence delay, and serves contact search / avatar lookups. Rails authenticates to the bridge with a shared `X-Bridge-Token`; the bridge listens on `127.0.0.1` only.

**Tech Stack:** Ruby 3.4.7, Rails 8.1, PostgreSQL, Solid Queue, Solid Cache, RSpec, `http` gem · Node 25, TypeScript, Express, `@whiskeysockets/baileys`, `better-sqlite3`, `qrcode-terminal`, `vitest` · tmux for orchestration.

---

## Design Decisions (confirmed)

- **Full-stack Rails (NOT API mode).** App is generated without `--api` so it ships Hotwire (Turbo + Stimulus via importmap) for the `/schedule` UI.
- **Strictly one-off sends.** `ScheduledMessage#send_at` is the only trigger. No `cron_schedule` column, no message-level recurrence — every row sends exactly once.
- **DB-driven dispatcher.** `config/recurring.yml` schedules `DispatchDueMessagesJob` every minute. This recurring *poller* is the only recurring piece in the system; it is infrastructure, not a repeating message. What it sends is fully DB-driven, so schedules change without redeploy.
- **Unified schema.** Single PostgreSQL database per environment. Solid Queue + Solid Cache tables live in the primary schema via normal migrations in `db/migrate` (no separate `queue`/`cache` databases).
- **Bridge auth.** Shared secret in `BRIDGE_TOKEN`; Rails sends `X-Bridge-Token`, bridge middleware rejects mismatches with 401. Bridge binds `127.0.0.1`.
- **Jitter blocks a worker thread.** Acceptable for a single-user personal server (low volume). Documented in README.

---

## File Structure

### Rails (`/`)
- `.ruby-version` — `3.4.7`
- `Gemfile` — pins `ruby "3.4.7"`; adds `http`, `rspec-rails`, `dotenv-rails`; keeps Rails-8-default `solid_queue`, `solid_cache`.
- `.gitignore` — Rails defaults + `.DS_Store`, `.env*`, `tmp/`, `log/`, `wa-bridge/node_modules`, `wa-bridge/wa.db*`.
- `.env.example` — `BRIDGE_URL`, `BRIDGE_TOKEN`, `RAILS_PORT`, DB vars.
- `config/database.yml` — single DB per env, names `whatsapp-controller_{development,test,production}`.
- `config/environments/*.rb` — `config.cache_store = :solid_cache_store`; `config.active_job.queue_adapter = :solid_queue`.
- `config/recurring.yml` — recurring `DispatchDueMessagesJob` every minute.
- `app/models/scheduled_message.rb` — schema (phone, message, send_at, status) + validations + scopes + status enum.
- `app/jobs/dispatch_due_messages_job.rb` — finds due pending rows, enqueues sends.
- `app/jobs/send_message_job.rb` — jitter + bridge call + status update.
- `app/services/bridge_client.rb` — `http`-gem wrapper: `send_message`, `search_contacts`, `avatar`.
- `app/controllers/health_controller.rb` — DB + queue + cache liveness → 200/503.
- `app/models/saved_contact.rb` — persisted contacts the user has scheduled to before (jid/name/phone).
- `app/controllers/schedules_controller.rb` — `new` (form), `search` (JSON proxy to BridgeClient), `create` (make ScheduledMessage + remember contact).
- `app/views/schedules/new.html.erb` — the `/schedule` form (saved-contacts dropdown, search, message, result panes).
- `app/javascript/controllers/schedule_controller.js` — Stimulus: live search, populate dropdown, submit via fetch, show success/error.
- `config/routes.rb` — `get "/health"`, schedule routes.
- `db/migrate/*` — `scheduled_messages`, `saved_contacts`, Solid Queue tables, Solid Cache table.
- RSpec specs under `spec/`.

### Node bridge (`/wa-bridge`)
- `package.json` — deps + `start`/`build`/`test` scripts.
- `tsconfig.json`
- `.env.example` — `BRIDGE_TOKEN`, `PORT`, `BIND_HOST`.
- `src/config.ts` — env loading.
- `src/db.ts` — better-sqlite3 init + `auth_keys`/`contacts` table creation.
- `src/auth.ts` — `useSQLiteAuthState` (Baileys `AuthenticationState`).
- `src/contacts.ts` — upsert + search helpers (pure SQL, unit-testable).
- `src/socket.ts` — Baileys connection, QR print, event listeners, `getSock()`.
- `src/server.ts` — Express app, token middleware, routes.
- `src/index.ts` — entry: init db → start socket → start server.
- `src/*.test.ts` — vitest unit tests for `contacts` + `auth` round-trip.

---

## Chunk 1: Rails scaffold, DB, services, RSpec

### Task 1: Generate Rails app in place

**Files:** whole skeleton.

- [ ] **Step 1:** Confirm Ruby. Run: `ruby -v` → expect `ruby 3.4.7`.
- [ ] **Step 2:** Generate into current dir (repo already exists), PostgreSQL, skip Minitest, skip CI/devcontainer noise. The directory contains only `.git`, `docs/`, `wa-bridge/` later — `rails new .` is safe.

```bash
rails new . --database=postgresql --skip-test --skip-ci --skip-kamal --force --skip-git
```

`--force` lets it write alongside existing files; `--skip-git` keeps our repo. Solid Queue/Cache/Cable ship in the Rails 8 default Gemfile.

- [ ] **Step 3:** Write `.ruby-version`:

```
3.4.7
```

- [ ] **Step 4:** In `Gemfile`, pin Ruby and add gems. Ensure top has `ruby "3.4.7"`. Add to a new group:

```ruby
gem "http"

group :development, :test do
  gem "dotenv-rails"
  gem "rspec-rails"
end
```

- [ ] **Step 5:** `bundle install`. Expect success.
- [ ] **Step 6:** Commit.

```bash
git add -A && git commit -m "chore: scaffold Rails 8 app (postgres, ruby 3.4.7)"
```

### Task 2: .gitignore, .env, database.yml (unified DB)

**Files:** Modify `.gitignore`, create `.env.example`, modify `config/database.yml`.

- [ ] **Step 1:** Append to `.gitignore`:

```
# macOS
.DS_Store

# Env
.env
.env.*
!.env.example

# Node bridge
wa-bridge/node_modules/
wa-bridge/dist/
wa-bridge/wa.db
wa-bridge/wa.db-*
```

(Rails default `.gitignore` already ignores `log/` and `tmp/`; verify and add if missing.)

- [ ] **Step 2:** Create `.env.example`:

```
RAILS_PORT=3000
BRIDGE_URL=http://127.0.0.1:8088
BRIDGE_TOKEN=change-me-to-a-long-random-string
DATABASE_HOST=localhost
DATABASE_USERNAME=
DATABASE_PASSWORD=
```

- [ ] **Step 3:** Rewrite `config/database.yml` to a **single** database per env (no separate cache/queue/cable DBs), names `whatsapp-controller_{env}`:

```yaml
default: &default
  adapter: postgresql
  encoding: unicode
  pool: <%= ENV.fetch("RAILS_MAX_THREADS") { 5 } %>
  host: <%= ENV.fetch("DATABASE_HOST", "localhost") %>
  username: <%= ENV["DATABASE_USERNAME"] %>
  password: <%= ENV["DATABASE_PASSWORD"] %>

development:
  <<: *default
  database: whatsapp-controller_development

test:
  <<: *default
  database: whatsapp-controller_test

production:
  <<: *default
  database: whatsapp-controller_production
  username: whatsapp_controller
  password: <%= ENV["WHATSAPP_CONTROLLER_DATABASE_PASSWORD"] %>
```

- [ ] **Step 4:** Commit: `git add -A && git commit -m "chore: unified single-db config, gitignore, env example"`.

### Task 3: RSpec install

- [ ] **Step 1:** `bin/rails generate rspec:install`. Creates `spec/spec_helper.rb`, `spec/rails_helper.rb`, `.rspec`.
- [ ] **Step 2:** Add `--format documentation` to `.rspec`.
- [ ] **Step 3:** `bundle exec rspec` → expect "0 examples, 0 failures".
- [ ] **Step 4:** Commit: `git add -A && git commit -m "test: add RSpec"`.

### Task 4: Solid Queue + Solid Cache in primary schema

**Files:** migrations in `db/migrate`, `config/environments/{development,production}.rb`, `config/queue.yml`, `config/cache.yml`, `config/recurring.yml`.

> Default Rails generators emit `db/queue_schema.rb` / `db/cache_schema.rb` for *separate* databases. We want a unified schema, so we copy those table definitions into normal migrations and let Solid Queue/Cache use the primary connection.

- [ ] **Step 1:** Generate the install files to harvest schema, then point configs at primary:

```bash
bin/rails generate solid_queue:install
bin/rails generate solid_cache:install
```

- [ ] **Step 2:** Create `db/migrate/<ts>_create_solid_queue_tables.rb` containing the table definitions from the generated `db/queue_schema.rb` (jobs, scheduled_executions, ready_executions, claimed_executions, blocked_executions, failed_executions, pauses, processes, semaphores, recurring_executions, recurring_tasks). Then delete `db/queue_schema.rb`.
- [ ] **Step 3:** Create `db/migrate/<ts>_create_solid_cache_tables.rb` from `db/cache_schema.rb` (`solid_cache_entries`). Delete `db/cache_schema.rb`.
- [ ] **Step 4:** Ensure Solid Queue/Cache use the **primary** connection (no `connects_to` to a separate db). In `config/cache.yml` remove any `database:`/`connects_to`. In `config/queue.yml` ensure no separate database. Set in `config/environments/development.rb` and `production.rb`:

```ruby
config.cache_store = :solid_cache_store
config.active_job.queue_adapter = :solid_queue
config.solid_queue.connects_to = nil
```

- [ ] **Step 5:** Write `config/recurring.yml`:

```yaml
production: &default
  dispatch_due_messages:
    class: DispatchDueMessagesJob
    schedule: every minute
development:
  <<: *default
```

- [ ] **Step 6:** `bin/rails db:create db:migrate`. Expect three DBs creatable and migration success. Verify queue + cache tables exist in the single DB:

```bash
bin/rails runner 'puts ActiveRecord::Base.connection.tables.grep(/solid_/).sort'
```
Expected: lists `solid_cache_entries`, `solid_queue_jobs`, etc.

- [ ] **Step 7:** Commit: `git add -A && git commit -m "feat: solid_queue + solid_cache in unified primary schema"`.

### Task 5: ScheduledMessage model (TDD)

**Files:** Create `db/migrate/<ts>_create_scheduled_messages.rb`, `app/models/scheduled_message.rb`, `spec/models/scheduled_message_spec.rb`.

- [ ] **Step 1: Write the failing spec** `spec/models/scheduled_message_spec.rb`:

```ruby
require "rails_helper"

RSpec.describe ScheduledMessage, type: :model do
  it "is invalid without phone, message, send_at" do
    expect(ScheduledMessage.new).not_to be_valid
  end

  it "defaults to pending status" do
    msg = ScheduledMessage.new
    expect(msg.status).to eq("pending")
  end

  it ".due returns pending rows whose send_at has passed" do
    past = ScheduledMessage.create!(phone: "15551234567", message: "hi", send_at: 1.minute.ago)
    ScheduledMessage.create!(phone: "15551234567", message: "later", send_at: 1.hour.from_now)
    ScheduledMessage.create!(phone: "15551234567", message: "done", send_at: 1.minute.ago, status: :sent)
    expect(ScheduledMessage.due).to contain_exactly(past)
  end
end
```

- [ ] **Step 2:** Run `bundle exec rspec spec/models/scheduled_message_spec.rb` → FAIL (uninitialized constant).
- [ ] **Step 3:** Migration:

```ruby
class CreateScheduledMessages < ActiveRecord::Migration[8.1]
  def change
    create_table :scheduled_messages do |t|
      t.string  :phone, null: false
      t.text    :message, null: false
      t.datetime :send_at, null: false
      t.string  :status, null: false, default: "pending"
      t.datetime :sent_at
      t.text    :last_error
      t.timestamps
    end
    add_index :scheduled_messages, [:status, :send_at]
  end
end
```

- [ ] **Step 4:** Model:

```ruby
class ScheduledMessage < ApplicationRecord
  enum :status, { pending: "pending", queued: "queued", sending: "sending", sent: "sent", failed: "failed" }

  validates :phone, presence: true
  validates :message, presence: true
  validates :send_at, presence: true

  scope :due, -> { pending.where(send_at: ..Time.current) }
end
```

- [ ] **Step 5:** `bin/rails db:migrate` then run the spec → PASS.
- [ ] **Step 6:** Commit: `git add -A && git commit -m "feat: ScheduledMessage model"`.

### Task 6: BridgeClient service (TDD with WebMock)

**Files:** Create `app/services/bridge_client.rb`, `spec/services/bridge_client_spec.rb`. Add `webmock` to test group.

- [ ] **Step 1:** Add `gem "webmock"` to test group; `bundle install`; in `spec/rails_helper.rb` add `require "webmock/rspec"`.
- [ ] **Step 2: Failing spec** `spec/services/bridge_client_spec.rb`:

```ruby
require "rails_helper"

RSpec.describe BridgeClient do
  let(:base) { "http://127.0.0.1:8088" }
  subject(:client) { described_class.new(base_url: base, token: "secret") }

  it "POSTs phone+message with auth header to /send" do
    stub = stub_request(:post, "#{base}/send")
      .with(headers: { "X-Bridge-Token" => "secret" },
            body: { phone: "15551234567", message: "hi" })
      .to_return(status: 200, body: { status: "ok" }.to_json, headers: { "Content-Type" => "application/json" })
    client.send_message(phone: "15551234567", message: "hi")
    expect(stub).to have_been_requested
  end

  it "searches contacts" do
    stub_request(:get, "#{base}/contacts/search").with(query: { name: "mom" })
      .to_return(status: 200, body: [{ jid: "1@s.whatsapp.net", name: "Mom" }].to_json,
                 headers: { "Content-Type" => "application/json" })
    expect(client.search_contacts(name: "mom").first["name"]).to eq("Mom")
  end

  it "returns nil avatar on 404" do
    stub_request(:get, "#{base}/contacts/avatar").with(query: { jid: "1@s.whatsapp.net" })
      .to_return(status: 404)
    expect(client.avatar(jid: "1@s.whatsapp.net")).to be_nil
  end
end
```

- [ ] **Step 3:** Run → FAIL.
- [ ] **Step 4:** Implement:

```ruby
require "http"

class BridgeClient
  class Error < StandardError; end

  def initialize(base_url: ENV.fetch("BRIDGE_URL", "http://127.0.0.1:8088"),
                 token: ENV["BRIDGE_TOKEN"])
    @base_url = base_url.chomp("/")
    @token = token
  end

  def send_message(phone:, message:)
    res = http.post("#{@base_url}/send", json: { phone:, message: })
    raise Error, "bridge /send -> #{res.status}" unless res.status.success?
    parse(res)
  end

  def search_contacts(name:)
    res = http.get("#{@base_url}/contacts/search", params: { name: })
    raise Error, "bridge /contacts/search -> #{res.status}" unless res.status.success?
    parse(res)
  end

  def avatar(jid:)
    res = http.get("#{@base_url}/contacts/avatar", params: { jid: })
    return nil if res.status == 404
    raise Error, "bridge /contacts/avatar -> #{res.status}" unless res.status.success?
    parse(res)["url"]
  end

  private

  def http
    HTTP.timeout(connect: 5, read: 30).headers("X-Bridge-Token" => @token)
  end

  def parse(res) = JSON.parse(res.body.to_s)
end
```

- [ ] **Step 5:** Run → PASS.
- [ ] **Step 6:** Commit: `git add -A && git commit -m "feat: BridgeClient http wrapper"`.

### Task 7: SendMessageJob with jitter (TDD)

**Files:** Create `app/jobs/send_message_job.rb`, `spec/jobs/send_message_job_spec.rb`.

- [ ] **Step 1: Failing spec** (stub jitter sleep + BridgeClient):

```ruby
require "rails_helper"

RSpec.describe SendMessageJob, type: :job do
  let(:msg) { ScheduledMessage.create!(phone: "15551234567", message: "hi", send_at: 1.minute.ago, status: :queued) }
  let(:bridge) { instance_double(BridgeClient) }

  before do
    allow(BridgeClient).to receive(:new).and_return(bridge)
    allow_any_instance_of(SendMessageJob).to receive(:jitter_sleep) # skip real delay
  end

  it "sends via bridge and marks sent" do
    expect(bridge).to receive(:send_message).with(phone: "15551234567", message: "hi")
    described_class.perform_now(msg.id)
    expect(msg.reload).to be_sent
    expect(msg.sent_at).to be_present
  end

  it "marks failed and records error on bridge failure" do
    allow(bridge).to receive(:send_message).and_raise(BridgeClient::Error, "boom")
    expect { described_class.perform_now(msg.id) }.to raise_error(BridgeClient::Error)
    expect(msg.reload).to be_failed
    expect(msg.last_error).to include("boom")
  end

  it "jitter is within 15..300 seconds" do
    job = described_class.new
    100.times { expect(job.send(:jitter_seconds)).to be_between(15, 300) }
  end
end
```

- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement:

```ruby
class SendMessageJob < ApplicationJob
  queue_as :default

  JITTER_RANGE = (15..300) # seconds: 15s .. 5min

  def perform(scheduled_message_id)
    msg = ScheduledMessage.find(scheduled_message_id)
    msg.update!(status: :sending)
    jitter_sleep
    BridgeClient.new.send_message(phone: msg.phone, message: msg.message)
    msg.update!(status: :sent, sent_at: Time.current, last_error: nil)
  rescue => e
    msg&.update(status: :failed, last_error: e.message)
    raise
  end

  private

  def jitter_seconds = rand(JITTER_RANGE)
  def jitter_sleep = sleep(jitter_seconds)
end
```

- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit: `git add -A && git commit -m "feat: SendMessageJob with anti-ban jitter"`.

### Task 8: DispatchDueMessagesJob (TDD)

**Files:** Create `app/jobs/dispatch_due_messages_job.rb`, `spec/jobs/dispatch_due_messages_job_spec.rb`.

- [ ] **Step 1: Failing spec:**

```ruby
require "rails_helper"

RSpec.describe DispatchDueMessagesJob, type: :job do
  include ActiveJob::TestHelper

  it "enqueues SendMessageJob per due message and marks queued" do
    due = ScheduledMessage.create!(phone: "1", message: "x", send_at: 1.minute.ago)
    ScheduledMessage.create!(phone: "1", message: "y", send_at: 1.hour.from_now)
    expect { described_class.perform_now }
      .to have_enqueued_job(SendMessageJob).with(due.id).exactly(:once)
    expect(due.reload).to be_queued
  end
end
```

- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement:

```ruby
class DispatchDueMessagesJob < ApplicationJob
  queue_as :default

  def perform
    ScheduledMessage.due.find_each do |msg|
      next unless msg.update(status: :queued) # guard against double-dispatch
      SendMessageJob.perform_later(msg.id)
    end
  end
end
```

- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit: `git add -A && git commit -m "feat: DB-driven DispatchDueMessagesJob"`.

### Task 9: Health endpoint (TDD)

**Files:** Create `app/controllers/health_controller.rb`, modify `config/routes.rb`, create `spec/requests/health_spec.rb`.

- [ ] **Step 1: Failing request spec:**

```ruby
require "rails_helper"

RSpec.describe "Health", type: :request do
  it "returns 200 and ok when DB is up" do
    get "/health"
    expect(response).to have_http_status(:ok)
    expect(JSON.parse(response.body)["status"]).to eq("ok")
  end

  it "returns 503 when DB check fails" do
    allow(ActiveRecord::Base.connection).to receive(:active?).and_raise(StandardError)
    get "/health"
    expect(response).to have_http_status(:service_unavailable)
  end
end
```

- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Route: add `get "/health", to: "health#show"`.
- [ ] **Step 4:** Controller:

```ruby
class HealthController < ApplicationController
  def show
    checks = {
      database: db_ok?,
      cache: cache_ok?,
      queue: queue_ok?
    }
    ok = checks.values.all?
    render json: { status: ok ? "ok" : "degraded", checks:, time: Time.current.iso8601 },
           status: ok ? :ok : :service_unavailable
  end

  private

  def db_ok?
    ActiveRecord::Base.connection.active? &&
      ActiveRecord::Base.connection.execute("SELECT 1") && true
  rescue StandardError
    false
  end

  def cache_ok?
    Rails.cache.write("health:ping", "1", expires_in: 5.seconds)
    Rails.cache.read("health:ping") == "1"
  rescue StandardError
    false
  end

  def queue_ok?
    SolidQueue::Process # constant loads; table reachable
    SolidQueue::Job.connection.active?
  rescue StandardError
    false
  end
end
```

- [ ] **Step 5:** Run → PASS.
- [ ] **Step 6:** Full suite `bundle exec rspec` → all PASS. Commit: `git add -A && git commit -m "feat: /health endpoint"`.

---

## Chunk 1B: `/schedule` UI (full-stack Hotwire)

> Reference skills during execution: @superpowers-ruby:hwc-stimulus-fundamentals (Stimulus controller structure), @superpowers-ruby:hwc-forms-validation (form/error UX).
>
> **Flow:** Visit `/schedule` → (a) pick from previously-saved contacts in a dropdown, OR (b) type a name → search hits the Rails proxy → results render as `full name - phone` in a dropdown → pick one → type a message → submit → 200 shows success, non-200 shows the error. Picking + scheduling a contact persists it to `saved_contacts` for next time.
>
> **Endpoints (all server-rendered JSON for the Stimulus controller):**
> - `GET /schedule` → form (`schedules#new`), server-renders saved contacts.
> - `GET /schedule/search?name=` → `schedules#search` → JSON `[{ jid, name, phone, label }]`.
> - `POST /schedule` → `schedules#create` → 200 `{ status: "scheduled", id }` or 422 `{ error }`.

### Task 9B-1: SavedContact model (TDD)

**Files:** Create `db/migrate/<ts>_create_saved_contacts.rb`, `app/models/saved_contact.rb`, `spec/models/saved_contact_spec.rb`.

- [ ] **Step 1: Failing spec:**

```ruby
require "rails_helper"

RSpec.describe SavedContact, type: :model do
  it "requires jid and phone" do
    expect(SavedContact.new).not_to be_valid
  end

  it "enforces unique jid via remember" do
    SavedContact.remember(jid: "1@s.whatsapp.net", name: "Mom", phone: "1")
    SavedContact.remember(jid: "1@s.whatsapp.net", name: "Mommy", phone: "1")
    expect(SavedContact.count).to eq(1)
    expect(SavedContact.first.name).to eq("Mommy")
  end
end
```

- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Migration:

```ruby
class CreateSavedContacts < ActiveRecord::Migration[8.1]
  def change
    create_table :saved_contacts do |t|
      t.string :jid, null: false
      t.string :name
      t.string :phone, null: false
      t.timestamps
    end
    add_index :saved_contacts, :jid, unique: true
  end
end
```

- [ ] **Step 4:** Model:

```ruby
class SavedContact < ApplicationRecord
  validates :jid, presence: true, uniqueness: true
  validates :phone, presence: true

  def self.remember(jid:, name:, phone:)
    find_or_initialize_by(jid:).update!(name:, phone:)
  end

  def label = "#{name.presence || phone} - #{phone}"
end
```

- [ ] **Step 5:** `bin/rails db:migrate`; run spec → PASS.
- [ ] **Step 6:** Commit: `git add -A && git commit -m "feat: SavedContact model"`.

### Task 9B-2: SchedulesController#search proxy (TDD)

**Files:** Create `app/controllers/schedules_controller.rb`, modify `config/routes.rb`, create `spec/requests/schedules_spec.rb`.

- [ ] **Step 1: Failing request spec** (stub BridgeClient so no network):

```ruby
require "rails_helper"

RSpec.describe "Schedules", type: :request do
  let(:bridge) { instance_double(BridgeClient) }
  before { allow(BridgeClient).to receive(:new).and_return(bridge) }

  describe "GET /schedule/search" do
    it "returns contacts formatted as 'full name - phone'" do
      allow(bridge).to receive(:search_contacts).with(name: "mom")
        .and_return([{ "jid" => "15551234567@s.whatsapp.net", "name" => "Mom", "notify" => "Mommy" }])
      get "/schedule/search", params: { name: "mom" }
      expect(response).to have_http_status(:ok)
      body = JSON.parse(response.body)
      expect(body.first).to include(
        "jid" => "15551234567@s.whatsapp.net",
        "phone" => "15551234567",
        "label" => "Mom - 15551234567"
      )
    end

    it "falls back to notify when name missing" do
      allow(bridge).to receive(:search_contacts).with(name: "bob")
        .and_return([{ "jid" => "2@s.whatsapp.net", "name" => nil, "notify" => "Bob" }])
      get "/schedule/search", params: { name: "bob" }
      expect(JSON.parse(response.body).first["label"]).to eq("Bob - 2")
    end

    it "returns 502 with error when bridge fails" do
      allow(bridge).to receive(:search_contacts).and_raise(BridgeClient::Error, "down")
      get "/schedule/search", params: { name: "x" }
      expect(response).to have_http_status(:bad_gateway)
      expect(JSON.parse(response.body)["error"]).to include("down")
    end
  end
end
```

- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Routes (`config/routes.rb`):

```ruby
get  "/schedule",        to: "schedules#new"
get  "/schedule/search", to: "schedules#search"
post "/schedule",        to: "schedules#create"
```

- [ ] **Step 4:** Controller (search + new; create added next task):

```ruby
class SchedulesController < ApplicationController
  def new
    @saved_contacts = SavedContact.order(:name)
  end

  def search
    contacts = BridgeClient.new.search_contacts(name: params[:name].to_s).map do |c|
      phone = c["jid"].to_s.split("@").first
      full_name = c["name"].presence || c["notify"].presence || phone
      { jid: c["jid"], name: full_name, phone:, label: "#{full_name} - #{phone}" }
    end
    render json: contacts
  rescue BridgeClient::Error => e
    render json: { error: e.message }, status: :bad_gateway
  end
end
```

- [ ] **Step 5:** Run → PASS.
- [ ] **Step 6:** Commit: `git add -A && git commit -m "feat: /schedule/search proxy"`.

### Task 9B-3: SchedulesController#create (TDD)

**Files:** Modify `app/controllers/schedules_controller.rb`, extend `spec/requests/schedules_spec.rb`.

- [ ] **Step 1: Failing specs** (append):

```ruby
  describe "POST /schedule" do
    let(:params) { { jid: "15551234567@s.whatsapp.net", name: "Mom", phone: "15551234567", message: "hi" } }

    it "creates a ScheduledMessage and remembers the contact" do
      expect {
        post "/schedule", params: params
      }.to change(ScheduledMessage, :count).by(1).and change(SavedContact, :count).by(1)
      expect(response).to have_http_status(:ok)
      expect(JSON.parse(response.body)["status"]).to eq("scheduled")
      expect(ScheduledMessage.last.phone).to eq("15551234567")
    end

    it "defaults send_at to now when blank" do
      post "/schedule", params: params
      expect(ScheduledMessage.last.send_at).to be_within(5.seconds).of(Time.current)
    end

    it "returns 422 with errors when message blank" do
      post "/schedule", params: params.merge(message: "")
      expect(response).to have_http_status(:unprocessable_content)
      expect(JSON.parse(response.body)["error"]).to be_present
      expect(SavedContact.count).to eq(0)
    end
  end
```

- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Add `create`:

```ruby
  def create
    msg = ScheduledMessage.new(
      phone: params[:phone],
      message: params[:message],
      send_at: params[:send_at].presence || Time.current
    )
    if msg.save
      SavedContact.remember(jid: params[:jid], name: params[:name], phone: params[:phone]) if params[:jid].present?
      render json: { status: "scheduled", id: msg.id }
    else
      render json: { error: msg.errors.full_messages.to_sentence }, status: :unprocessable_content
    end
  end
```

- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit: `git add -A && git commit -m "feat: /schedule create + remember contact"`.

### Task 9B-4: View + Stimulus controller

**Files:** Create `app/views/schedules/new.html.erb`, `app/javascript/controllers/schedule_controller.js`.

> Importmap auto-registers Stimulus controllers in `app/javascript/controllers/` via `stimulus-loading`. No manual registration needed beyond the default `eagerLoadControllersFrom`.

- [ ] **Step 1:** `app/views/schedules/new.html.erb`:

```erb
<div class="schedule" data-controller="schedule"
     data-schedule-search-url-value="<%= schedule_search_path %>"
     data-schedule-create-url-value="<%= schedule_path %>"
     data-schedule-csrf-value="<%= form_authenticity_token %>">

  <h1>Schedule a WhatsApp message</h1>

  <% if @saved_contacts.any? %>
    <section>
      <label>Saved contacts</label>
      <select data-schedule-target="saved" data-action="change->schedule#pickSaved">
        <option value="">— choose a saved contact —</option>
        <% @saved_contacts.each do |c| %>
          <option value='<%= { jid: c.jid, name: c.name, phone: c.phone }.to_json %>'><%= c.label %></option>
        <% end %>
      </select>
      <p>…or search for a new one below.</p>
    </section>
  <% end %>

  <section>
    <label>Search by name</label>
    <input type="text" data-schedule-target="query" placeholder="e.g. Mom">
    <button type="button" data-action="schedule#search">Search</button>
    <select data-schedule-target="results" data-action="change->schedule#pickResult" hidden>
      <option value="">— choose a contact —</option>
    </select>
    <p data-schedule-target="searchError" class="error" hidden></p>
  </section>

  <section>
    <label>Message</label>
    <textarea data-schedule-target="message" rows="3"></textarea>
    <label>Send at (optional — blank = as soon as possible)</label>
    <input type="datetime-local" data-schedule-target="sendAt">
  </section>

  <button type="button" data-action="schedule#submit" data-schedule-target="submit">Schedule message</button>

  <p data-schedule-target="success" class="success" hidden></p>
  <p data-schedule-target="error" class="error" hidden></p>
</div>
```

- [ ] **Step 2:** `app/javascript/controllers/schedule_controller.js`:

```js
import { Controller } from "@hotwired/stimulus"

export default class extends Controller {
  static targets = ["saved", "query", "results", "searchError", "message", "sendAt", "submit", "success", "error"]
  static values = { searchUrl: String, createUrl: String, csrf: String }

  connect() { this.selected = null }

  pickSaved(e) {
    if (!e.target.value) { this.selected = null; return }
    this.selected = JSON.parse(e.target.value)
    if (this.hasResultsTarget) this.resultsTarget.value = ""
  }

  async search() {
    this.hide(this.searchErrorTarget)
    const name = this.queryTarget.value.trim()
    if (!name) return
    try {
      const res = await fetch(`${this.searchUrlValue}?name=${encodeURIComponent(name)}`, {
        headers: { "Accept": "application/json" }
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Search failed")
      this.fillResults(data)
    } catch (err) {
      this.show(this.searchErrorTarget, err.message)
    }
  }

  fillResults(contacts) {
    const sel = this.resultsTarget
    sel.innerHTML = '<option value="">— choose a contact —</option>'
    if (contacts.length === 0) { this.show(this.searchErrorTarget, "No contacts found"); sel.hidden = true; return }
    for (const c of contacts) {
      const opt = document.createElement("option")
      opt.value = JSON.stringify({ jid: c.jid, name: c.name, phone: c.phone })
      opt.textContent = c.label
      sel.appendChild(opt)
    }
    sel.hidden = false
  }

  pickResult(e) {
    if (!e.target.value) { this.selected = null; return }
    this.selected = JSON.parse(e.target.value)
    if (this.hasSavedTarget) this.savedTarget.value = ""
  }

  async submit() {
    this.hide(this.successTarget); this.hide(this.errorTarget)
    if (!this.selected) return this.show(this.errorTarget, "Pick a contact first")
    if (!this.messageTarget.value.trim()) return this.show(this.errorTarget, "Enter a message")

    this.submitTarget.disabled = true
    try {
      const res = await fetch(this.createUrlValue, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json", "X-CSRF-Token": this.csrfValue },
        body: JSON.stringify({
          jid: this.selected.jid, name: this.selected.name, phone: this.selected.phone,
          message: this.messageTarget.value, send_at: this.sendAtTarget.value
        })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Could not schedule")
      this.show(this.successTarget, `Scheduled! (#${data.id})`)
      this.messageTarget.value = ""
    } catch (err) {
      this.show(this.errorTarget, err.message)
    } finally {
      this.submitTarget.disabled = false
    }
  }

  show(el, msg) { el.textContent = msg; el.hidden = false }
  hide(el) { el.hidden = true }
}
```

- [ ] **Step 3:** Minimal styling: add `.error{color:#b00}` `.success{color:#0a0}` to `app/assets/stylesheets/application.css` (or scope under `.schedule`). Keep light.
- [ ] **Step 4:** Boot the app, visit `/schedule`, confirm the page renders, the saved-contacts section is hidden when empty, and no JS console errors (Stimulus controller connects). Bridge-dependent search/submit verified in Task 18.
- [ ] **Step 5:** Commit: `git add -A && git commit -m "feat: /schedule UI (search, pick, schedule)"`.

---

## Chunk 2: Node Baileys bridge

### Task 10: Bridge project init

**Files:** `wa-bridge/package.json`, `wa-bridge/tsconfig.json`, `wa-bridge/.env.example`.

- [ ] **Step 1:** `package.json`:

```json
{
  "name": "wa-bridge",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "start": "tsx src/index.ts",
    "build": "tsc -p tsconfig.json",
    "test": "vitest run"
  },
  "dependencies": {
    "@whiskeysockets/baileys": "^6.7.0",
    "better-sqlite3": "^11.0.0",
    "dotenv": "^16.4.5",
    "express": "^4.19.2",
    "pino": "^9.0.0",
    "qrcode-terminal": "^0.12.0"
  },
  "devDependencies": {
    "@types/better-sqlite3": "^7.6.11",
    "@types/express": "^4.17.21",
    "@types/node": "^22.0.0",
    "@types/qrcode-terminal": "^0.12.2",
    "tsx": "^4.16.0",
    "typescript": "^5.5.0",
    "vitest": "^2.0.0"
  }
}
```

> During execution, pin to the latest stable versions actually resolved by `npm install`; check Baileys' current export names via Context7/its README before finalizing `auth.ts`.

- [ ] **Step 2:** `tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "esModuleInterop": true,
    "strict": true,
    "skipLibCheck": true,
    "outDir": "dist",
    "resolveJsonModule": true
  },
  "include": ["src"]
}
```

- [ ] **Step 3:** `.env.example`:

```
PORT=8088
BIND_HOST=127.0.0.1
BRIDGE_TOKEN=change-me-to-a-long-random-string
```

- [ ] **Step 4:** `cd wa-bridge && npm install`. Expect success (better-sqlite3 builds native bindings).
- [ ] **Step 5:** Commit: `git add -A && git commit -m "chore: init wa-bridge node project"`.

### Task 11: SQLite DB + table creation

**Files:** `wa-bridge/src/config.ts`, `wa-bridge/src/db.ts`.

- [ ] **Step 1:** `config.ts` loads dotenv and exports `{ PORT, BIND_HOST, BRIDGE_TOKEN }`.
- [ ] **Step 2:** `db.ts`:

```ts
import Database from "better-sqlite3";

export const db = new Database("wa.db");

export function initDb() {
  db.pragma("journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS auth_keys (
      name TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS contacts (
      jid    TEXT PRIMARY KEY,
      name   TEXT,
      notify TEXT
    );
  `);
}
```

> `auth_keys` uses `(name, value)` where `name` is `creds` or `${type}-${id}` — this is the natural key/value shape for Baileys' auth state.

- [ ] **Step 3:** Commit: `git add -A && git commit -m "feat: sqlite db init + tables"`.

### Task 12: useSQLiteAuthState (test the round-trip)

**Files:** `wa-bridge/src/auth.ts`, `wa-bridge/src/auth.test.ts`.

- [ ] **Step 1: Failing vitest** `auth.test.ts` (in-memory DB, no network):

```ts
import { describe, it, expect, beforeEach } from "vitest";
import Database from "better-sqlite3";
import { makeSQLiteAuthState } from "./auth.js";

let db: Database.Database;
beforeEach(() => {
  db = new Database(":memory:");
  db.exec("CREATE TABLE auth_keys (name TEXT PRIMARY KEY, value TEXT NOT NULL)");
});

describe("useSQLiteAuthState", () => {
  it("persists and reloads creds", async () => {
    const a = makeSQLiteAuthState(db);
    a.state.creds.testField = 42 as any;
    await a.saveCreds();
    const b = makeSQLiteAuthState(db);
    expect((b.state.creds as any).testField).toBe(42);
  });

  it("stores and retrieves signal keys, deletes on null", async () => {
    const a = makeSQLiteAuthState(db);
    await a.state.keys.set({ "pre-key": { "1": { a: 1 } as any } });
    const got = await a.state.keys.get("pre-key", ["1"]);
    expect(got["1"]).toEqual({ a: 1 });
    await a.state.keys.set({ "pre-key": { "1": null as any } });
    const gone = await a.state.keys.get("pre-key", ["1"]);
    expect(gone["1"]).toBeUndefined();
  });
});
```

- [ ] **Step 2:** Run `npm test` → FAIL.
- [ ] **Step 3:** Implement `auth.ts` (verify Baileys exports first):

```ts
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
  const read = db.prepare("SELECT value FROM auth_keys WHERE name = ?");
  const write = db.prepare(
    "INSERT INTO auth_keys (name, value) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value"
  );
  const del = db.prepare("DELETE FROM auth_keys WHERE name = ?");

  const get = (name: string) => {
    const row = read.get(name) as { value: string } | undefined;
    return row ? JSON.parse(row.value, BufferJSON.reviver) : undefined;
  };
  const set = (name: string, data: unknown) => {
    if (data === null || data === undefined) del.run(name);
    else write.run(name, JSON.stringify(data, BufferJSON.replacer));
  };

  const creds: AuthenticationCreds = get("creds") || initAuthCreds();

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const result: { [id: string]: SignalDataTypeMap[typeof type] } = {};
          for (const id of ids) {
            let value = get(`${type}-${id}`);
            if (type === "app-state-sync-key" && value) {
              value = proto.Message.AppStateSyncKeyData.fromObject(value);
            }
            if (value) result[id] = value;
          }
          return result;
        },
        set: async (data) => {
          for (const type in data) {
            const map = (data as any)[type];
            for (const id in map) set(`${type}-${id}`, map[id]);
          }
        },
      },
    },
    saveCreds: async () => set("creds", creds),
  };
}
```

- [ ] **Step 4:** Run `npm test` → PASS.
- [ ] **Step 5:** Commit: `git add -A && git commit -m "feat: custom SQLite Baileys auth state"`.

### Task 13: Contacts upsert + search (TDD)

**Files:** `wa-bridge/src/contacts.ts`, `wa-bridge/src/contacts.test.ts`.

- [ ] **Step 1: Failing vitest:**

```ts
import { describe, it, expect, beforeEach } from "vitest";
import Database from "better-sqlite3";
import { upsertContacts, searchContacts } from "./contacts.js";

let db: Database.Database;
beforeEach(() => {
  db = new Database(":memory:");
  db.exec("CREATE TABLE contacts (jid TEXT PRIMARY KEY, name TEXT, notify TEXT)");
});

describe("contacts", () => {
  it("upserts and searches case-insensitively on name or notify", () => {
    upsertContacts(db, [
      { id: "1@s.whatsapp.net", name: "Mom", notify: "Mommy" },
      { id: "2@s.whatsapp.net", notify: "Bob" },
    ]);
    expect(searchContacts(db, "mom").length).toBe(1);
    expect(searchContacts(db, "BOB")[0].jid).toBe("2@s.whatsapp.net");
  });

  it("updates existing on re-upsert without losing prior fields", () => {
    upsertContacts(db, [{ id: "1@s.whatsapp.net", notify: "B" }]);
    upsertContacts(db, [{ id: "1@s.whatsapp.net", name: "Bob" }]);
    const r = searchContacts(db, "bob")[0];
    expect(r.name).toBe("Bob");
    expect(r.notify).toBe("B");
  });
});
```

- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement `contacts.ts` (COALESCE keeps existing non-null fields when an event omits them):

```ts
import type Database from "better-sqlite3";

export interface WAContact { id: string; name?: string | null; notify?: string | null; }
export interface ContactRow { jid: string; name: string | null; notify: string | null; }

export function upsertContacts(db: Database.Database, contacts: WAContact[]) {
  const stmt = db.prepare(`
    INSERT INTO contacts (jid, name, notify) VALUES (@jid, @name, @notify)
    ON CONFLICT(jid) DO UPDATE SET
      name   = COALESCE(excluded.name, contacts.name),
      notify = COALESCE(excluded.notify, contacts.notify)
  `);
  const tx = db.transaction((rows: WAContact[]) => {
    for (const c of rows) {
      if (!c.id) continue;
      stmt.run({ jid: c.id, name: c.name ?? null, notify: c.notify ?? null });
    }
  });
  tx(contacts);
}

export function searchContacts(db: Database.Database, name: string): ContactRow[] {
  const like = `%${name.toLowerCase()}%`;
  return db.prepare(
    "SELECT jid, name, notify FROM contacts WHERE LOWER(name) LIKE ? OR LOWER(notify) LIKE ?"
  ).all(like, like) as ContactRow[];
}
```

- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit: `git add -A && git commit -m "feat: sqlite contacts upsert + search"`.

### Task 14: Baileys socket wiring

**Files:** `wa-bridge/src/socket.ts`.

> Network-dependent; not unit-tested. Verified by running and scanning the QR.

- [ ] **Step 1:** Implement `socket.ts`:
  - `makeWASocket` with `auth: state`, `printQRInTerminal: false` (we render manually), a pino logger at `level: "warn"`.
  - On `connection.update`: if `qr`, render with `qrcode-terminal`; on `close`, reconnect unless logged out (`DisconnectReason.loggedOut`).
  - On `creds.update` → `saveCreds()`.
  - On `messaging-history.set` (`{ contacts }`) → `upsertContacts(db, contacts)`.
  - On `contacts.upsert` and `contacts.update` → `upsertContacts(db, contacts)`.
  - Export `getSock()` returning the live socket (throw if not yet connected), used by the server.

```ts
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
} from "@whiskeysockets/baileys";
import type { WASocket } from "@whiskeysockets/baileys";
import { Boom } from "@hapi/boom";
import qrcode from "qrcode-terminal";
import pino from "pino";
import { db } from "./db.js";
import { makeSQLiteAuthState } from "./auth.js";
import { upsertContacts } from "./contacts.js";

let sock: WASocket | null = null;
export function getSock(): WASocket {
  if (!sock) throw new Error("WhatsApp socket not ready");
  return sock;
}

export async function startSocket() {
  const { state, saveCreds } = makeSQLiteAuthState(db);
  const { version } = await fetchLatestBaileysVersion();
  sock = makeWASocket({ version, auth: state, logger: pino({ level: "warn" }) });

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", (u) => {
    const { connection, lastDisconnect, qr } = u;
    if (qr) { console.log("Scan this QR with WhatsApp:"); qrcode.generate(qr, { small: true }); }
    if (connection === "open") console.log("✅ WhatsApp connected");
    if (connection === "close") {
      const code = (lastDisconnect?.error as Boom)?.output?.statusCode;
      if (code !== DisconnectReason.loggedOut) { console.log("reconnecting…"); startSocket(); }
      else console.log("Logged out — delete auth_keys rows and re-scan.");
    }
  });

  sock.ev.on("messaging-history.set", ({ contacts }) => contacts?.length && upsertContacts(db, contacts as any));
  sock.ev.on("contacts.upsert", (c) => upsertContacts(db, c as any));
  sock.ev.on("contacts.update", (c) => upsertContacts(db, c as any));
}
```

> Add `@hapi/boom` to deps (Baileys ships it transitively; declare it explicitly).

- [ ] **Step 2:** `npm run build` (tsc) → expect no type errors. Commit: `git add -A && git commit -m "feat: baileys socket + contact event sync"`.

### Task 15: Express server + endpoints

**Files:** `wa-bridge/src/server.ts`, `wa-bridge/src/index.ts`.

- [ ] **Step 1:** `server.ts`:
  - `express.json()` body parser.
  - Token middleware: reject if `req.header("X-Bridge-Token") !== BRIDGE_TOKEN` → 401.
  - `GET /health` (no token needed) → `{ status: "ok", connected: <bool> }`.
  - `POST /send`: validate `phone`+`message`; `const jid = phone + "@s.whatsapp.net"`; presence: `await sock.presenceSubscribe(jid)`, `await sock.sendPresenceUpdate("composing", jid)`, sleep `3000–5000ms`, `await sock.sendPresenceUpdate("paused", jid)`, then `await sock.sendMessage(jid, { text: message })` → `{ status: "sent" }`.
  - `GET /contacts/search?name=`: 400 if missing; else `searchContacts(db, name)` → JSON array.
  - `GET /contacts/avatar?jid=`: `try { const url = await sock.profilePictureUrl(jid, "image"); res.json({ url }) } catch { res.status(404).json({ error: "no avatar" }) }`.

```ts
import express from "express";
import { BRIDGE_TOKEN } from "./config.js";
import { db } from "./db.js";
import { searchContacts } from "./contacts.js";
import { getSock } from "./socket.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function buildServer() {
  const app = express();
  app.use(express.json());

  app.get("/health", (_req, res) => {
    let connected = false;
    try { connected = !!getSock().user; } catch { connected = false; }
    res.json({ status: "ok", connected });
  });

  app.use((req, res, next) => {
    if (req.header("X-Bridge-Token") !== BRIDGE_TOKEN) return res.status(401).json({ error: "unauthorized" });
    next();
  });

  app.post("/send", async (req, res) => {
    const { phone, message } = req.body ?? {};
    if (!phone || !message) return res.status(400).json({ error: "phone and message required" });
    try {
      const sock = getSock();
      const jid = `${String(phone).replace(/\D/g, "")}@s.whatsapp.net`;
      await sock.presenceSubscribe(jid);
      await sock.sendPresenceUpdate("composing", jid);
      await sleep(3000 + Math.floor(Math.random() * 2000)); // 3–5s
      await sock.sendPresenceUpdate("paused", jid);
      await sock.sendMessage(jid, { text: String(message) });
      res.json({ status: "sent", jid });
    } catch (e: any) {
      res.status(502).json({ error: e.message });
    }
  });

  app.get("/contacts/search", (req, res) => {
    const name = req.query.name as string | undefined;
    if (!name) return res.status(400).json({ error: "name required" });
    res.json(searchContacts(db, name));
  });

  app.get("/contacts/avatar", async (req, res) => {
    const jid = req.query.jid as string | undefined;
    if (!jid) return res.status(400).json({ error: "jid required" });
    try {
      const url = await getSock().profilePictureUrl(jid, "image");
      if (!url) return res.status(404).json({ error: "no avatar" });
      res.json({ url });
    } catch {
      res.status(404).json({ error: "no avatar or unavailable" });
    }
  });

  return app;
}
```

- [ ] **Step 2:** `index.ts`:

```ts
import { initDb } from "./db.js";
import { startSocket } from "./socket.js";
import { buildServer } from "./server.js";
import { PORT, BIND_HOST } from "./config.js";

async function main() {
  initDb();
  await startSocket();
  buildServer().listen(PORT, BIND_HOST, () =>
    console.log(`wa-bridge listening on http://${BIND_HOST}:${PORT}`)
  );
}
main().catch((e) => { console.error(e); process.exit(1); });
```

- [ ] **Step 3:** `npm run build` → no type errors. `npm test` → all PASS.
- [ ] **Step 4:** Commit: `git add -A && git commit -m "feat: express bridge endpoints (send/search/avatar)"`.

---

## Chunk 3: Orchestration + docs + verification

### Task 16: serve-dev script

**Files:** Create `serve-dev` (root), `chmod +x`.

> The template in the prompt has smart/curly quotes (`“ ”`) that break bash — rewrite with straight quotes. Run `shellcheck serve-dev` before committing.

- [ ] **Step 1:** Write `serve-dev`:

```bash
#!/bin/bash
set -euo pipefail

# Load environment variables
set -a
[ -f .env ] && . .env
set +a

SESSION="whatsapp-controller"

# Kill existing session if any
tmux kill-session -t "$SESSION" 2>/dev/null || true

# Create session with 3 panes
tmux new-session -d -s "$SESSION" -n main
tmux split-window -v -t "$SESSION"
tmux split-window -h -t "$SESSION:main.1"

# Pane 0: Rails server
tmux send-keys -t "$SESSION:main.0" "bundle exec rails s -p \${RAILS_PORT:-3000} -b 0.0.0.0" C-m

# Pane 1: Solid Queue worker
tmux send-keys -t "$SESSION:main.1" "RAILS_LOG_TO_STDOUT=1 bundle exec rake solid_queue:start" C-m

# Pane 2: Node WhatsApp Bridge
tmux send-keys -t "$SESSION:main.2" "cd wa-bridge && npm start" C-m

tmux attach -t "$SESSION"
```

> Dropped `rails assets:precompile` — this is a JSON/API backend with no asset pipeline need at dev time; precompiling on every launch is needless friction. (If assets are later added, reinstate.)

- [ ] **Step 2:** `shellcheck serve-dev` → no errors. `chmod +x serve-dev`.
- [ ] **Step 3:** Commit: `git add -A && git commit -m "feat: serve-dev tmux orchestration"`.

### Task 17: README

**Files:** Create `README.md`.

- [ ] **Step 1:** Write README covering: purpose; architecture diagram (Rails ⇄ HTTP ⇄ Node/Baileys ⇄ WhatsApp); the anti-ban measures (jitter in Rails, typing presence in Node, on-demand-only avatars); prerequisites (rbenv Ruby 3.4.7, PostgreSQL, Node 25, tmux); install steps for both apps; `.env` setup (must share `BRIDGE_TOKEN`); first-run QR scan; the **`/schedule` web UI** (search a contact → pick → message → schedule; saved contacts persist for next time); how to create a `ScheduledMessage` via console as an alternative; how to run via `./serve-dev`; `/health` usage; legal/ToS caveat (unofficial WhatsApp automation carries ban risk).
- [ ] **Step 2:** Commit: `git add -A && git commit -m "docs: README"`.

### Task 18: Full-stack verification

- [ ] **Step 1:** Rails: `bundle exec rspec` → all green.
- [ ] **Step 2:** Node: `cd wa-bridge && npm test && npm run build` → all green.
- [ ] **Step 3:** Boot Rails alone, `curl localhost:3000/health` → 200 `{"status":"ok",...}` (queue/cache may need the worker; document expected output). Visit `/schedule` → form renders, Stimulus connects, no console errors.
- [ ] **Step 4:** Boot bridge alone (`npm start`) → QR prints; with no token `curl 127.0.0.1:8088/contacts/search?name=x` → 401; `curl 127.0.0.1:8088/health` → `{status:ok,connected:false}` before scanning.
- [ ] **Step 5:** End-to-end UI smoke (needs bridge connected): `/schedule` → search a real contact name → results show `name - phone` → pick → enter message → submit → success message; reload `/schedule` → that contact now appears in the saved dropdown.
- [ ] **Step 6:** Report what was verified vs. what needs a real WhatsApp scan (live send, real contact sync, avatar fetch, full UI flow) — those require the user's phone and can't be auto-verified here.

---

## Notes / Risks

- **Baileys API drift.** Export names (`makeWASocket` default vs named, `printQRInTerminal` deprecation, event payload shapes) change between minor versions. Before writing `auth.ts`/`socket.ts`, check the installed version's typings and README (Context7). The plan's code targets the 6.x line.
- **better-sqlite3 native build.** Needs a compiler toolchain; Node 25 is very new — if prebuilt binaries are unavailable it compiles from source. If `npm install` fails, fall back to a Node LTS via `nvm` for the bridge only.
- **Jitter holds a worker thread** up to 5 min. Fine at personal volume; if scaled, switch to `SendMessageJob.set(wait: jitter).perform_later` enqueued by the dispatcher instead of sleeping.
- **Double-dispatch guard.** `update(status: :queued)` only flips `pending` rows; the `.due` scope already filters to `pending`, so a row can't be enqueued twice across dispatcher ticks.
- **WhatsApp ToS.** Unofficial automation can get the number banned. README states this plainly.
```