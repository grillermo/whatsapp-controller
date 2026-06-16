class SendMessageJob < ApplicationJob
  queue_as :default

  JITTER_RANGE = (15..300)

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
  def jitter_sleep   = sleep(jitter_seconds)
end
