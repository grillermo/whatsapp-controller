require "rails_helper"

RSpec.describe "Schedules", type: :request do
  let(:bridge) { instance_double(BridgeClient) }
  before { allow(BridgeClient).to receive(:new).and_return(bridge) }

  # ── GET /schedule ─────────────────────────────────────────────
  describe "GET /schedule" do
    it "renders successfully" do
      get "/schedule"
      expect(response).to have_http_status(:ok)
    end
  end

  # ── GET /schedule/search ──────────────────────────────────────
  describe "GET /schedule/search" do
    it "returns contacts formatted as 'full name - phone'" do
      allow(bridge).to receive(:search_contacts).with(name: "mom")
        .and_return([ { "jid" => "15551234567@s.whatsapp.net", "name" => "Mom", "notify" => "Mommy" } ])
      get "/schedule/search", params: { name: "mom" }
      expect(response).to have_http_status(:ok)
      body = JSON.parse(response.body)
      expect(body.first).to include(
        "jid" => "15551234567@s.whatsapp.net",
        "phone" => "15551234567",
        "label" => "Mom - 15551234567"
      )
    end

    it "falls back to notify when name is nil" do
      allow(bridge).to receive(:search_contacts).with(name: "bob")
        .and_return([ { "jid" => "2@s.whatsapp.net", "name" => nil, "notify" => "Bob" } ])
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

  # ── POST /schedule ────────────────────────────────────────────
  describe "POST /schedule" do
    let(:params) do
      { jid: "15551234567@s.whatsapp.net", name: "Mom", phone: "15551234567", message: "hi" }
    end

    it "creates a ScheduledMessage and remembers the contact" do
      expect { post "/schedule", params: }
        .to change(ScheduledMessage, :count).by(1)
        .and change(SavedContact, :count).by(1)
      expect(response).to have_http_status(:ok)
      expect(JSON.parse(response.body)["status"]).to eq("scheduled")
      expect(ScheduledMessage.last.phone).to eq("15551234567")
    end

    it "defaults send_at to now when blank" do
      post "/schedule", params: params
      expect(ScheduledMessage.last.send_at).to be_within(5.seconds).of(Time.current)
    end

    it "returns 422 with error when message blank" do
      post "/schedule", params: params.merge(message: "")
      expect(response).to have_http_status(:unprocessable_content)
      expect(JSON.parse(response.body)["error"]).to be_present
      expect(SavedContact.count).to eq(0)
    end
  end
end
