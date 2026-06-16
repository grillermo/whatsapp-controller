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
