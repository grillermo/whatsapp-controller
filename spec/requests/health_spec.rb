require "rails_helper"

RSpec.describe "Health", type: :request do
  it "returns 200 and ok when DB is up" do
    get "/health"
    expect(response).to have_http_status(:ok)
    body = JSON.parse(response.body)
    expect(body["status"]).to eq("ok")
    expect(body["checks"]).to include("database" => true)
  end

  it "returns 503 when DB check raises" do
    allow(ActiveRecord::Base.connection).to receive(:active?).and_raise(StandardError, "pg gone")
    get "/health"
    expect(response).to have_http_status(:service_unavailable)
    expect(JSON.parse(response.body)["status"]).to eq("degraded")
  end
end
