class SavedContact < ApplicationRecord
  validates :jid,   presence: true, uniqueness: true
  validates :phone, presence: true

  def self.remember(jid:, name:, phone:)
    find_or_initialize_by(jid:).update!(name:, phone:)
  end

  def label = "#{name.presence || phone} - #{phone}"
end
