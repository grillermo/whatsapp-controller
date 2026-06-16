class DispatchDueMessagesJob < ApplicationJob
  queue_as :default

  def perform
    ScheduledMessage.due.find_each do |msg|
      next unless msg.update(status: :queued)
      SendMessageJob.perform_later(msg.id)
    end
  end
end
