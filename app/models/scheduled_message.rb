class ScheduledMessage < ApplicationRecord
  enum :status, { pending: "pending", queued: "queued", sending: "sending", sent: "sent", failed: "failed" }

  validates :phone,   presence: true
  validates :message, presence: true
  validates :send_at, presence: true

  scope :due, -> { pending.where(send_at: ..Time.current) }
end
