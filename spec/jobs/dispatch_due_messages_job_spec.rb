require "rails_helper"

RSpec.describe DispatchDueMessagesJob, type: :job do
  include ActiveJob::TestHelper

  it "enqueues SendMessageJob per due message and marks queued" do
    due = ScheduledMessage.create!(phone: "1", message: "x", send_at: 1.minute.ago)
    ScheduledMessage.create!(phone: "1", message: "future", send_at: 1.hour.from_now)

    expect { described_class.perform_now }
      .to have_enqueued_job(SendMessageJob).with(due.id).exactly(:once)

    expect(due.reload).to be_queued
  end

  it "does not enqueue already-queued or sent messages" do
    ScheduledMessage.create!(phone: "1", message: "q", send_at: 1.minute.ago, status: :queued)
    ScheduledMessage.create!(phone: "1", message: "s", send_at: 1.minute.ago, status: :sent)

    expect { described_class.perform_now }.not_to have_enqueued_job(SendMessageJob)
  end
end
