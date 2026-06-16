require "rails_helper"

RSpec.describe SendMessageJob, type: :job do
  let(:msg) do
    ScheduledMessage.create!(phone: "15551234567", message: "hi", send_at: 1.minute.ago, status: :queued)
  end
  let(:bridge) { instance_double(BridgeClient) }

  before do
    allow(BridgeClient).to receive(:new).and_return(bridge)
    allow_any_instance_of(described_class).to receive(:jitter_sleep)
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

  it "jitter_seconds is between 15 and 300" do
    job = described_class.new
    100.times { expect(job.send(:jitter_seconds)).to be_between(15, 300) }
  end
end
