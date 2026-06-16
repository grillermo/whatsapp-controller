require "rails_helper"

RSpec.describe BridgeClient do
  let(:base) { "http://127.0.0.1:8088" }
  subject(:client) { described_class.new(base_url: base, token: "secret") }

  it "POSTs phone+message with auth header to /send" do
    stub = stub_request(:post, "#{base}/send")
      .with(
        headers: { "X-Bridge-Token" => "secret" },
        body: { phone: "15551234567", message: "hi" }
      )
      .to_return(status: 200, body: { status: "ok" }.to_json, headers: { "Content-Type" => "application/json" })
    client.send_message(phone: "15551234567", message: "hi")
    expect(stub).to have_been_requested
  end

  it "raises BridgeClient::Error on non-200 from /send" do
    stub_request(:post, "#{base}/send").to_return(status: 502, body: "{}")
    expect { client.send_message(phone: "15551234567", message: "hi") }.to raise_error(BridgeClient::Error)
  end

  it "searches contacts and returns parsed JSON" do
    stub_request(:get, "#{base}/contacts/search")
      .with(query: { name: "mom" })
      .to_return(
        status: 200,
        body: [ { jid: "1@s.whatsapp.net", name: "Mom" } ].to_json,
        headers: { "Content-Type" => "application/json" }
      )
    result = client.search_contacts(name: "mom")
    expect(result.first["name"]).to eq("Mom")
  end

  it "returns nil avatar on 404" do
    stub_request(:get, "#{base}/contacts/avatar")
      .with(query: { jid: "1@s.whatsapp.net" })
      .to_return(status: 404)
    expect(client.avatar(jid: "1@s.whatsapp.net")).to be_nil
  end

  it "returns url string on successful avatar lookup" do
    stub_request(:get, "#{base}/contacts/avatar")
      .with(query: { jid: "1@s.whatsapp.net" })
      .to_return(
        status: 200,
        body: { url: "https://example.com/pic.jpg" }.to_json,
        headers: { "Content-Type" => "application/json" }
      )
    expect(client.avatar(jid: "1@s.whatsapp.net")).to eq("https://example.com/pic.jpg")
  end
end
