class CreateScheduledMessages < ActiveRecord::Migration[8.1]
  def change
    create_table :scheduled_messages do |t|
      t.string   :phone,   null: false
      t.text     :message, null: false
      t.datetime :send_at, null: false
      t.string   :status,  null: false, default: "pending"
      t.datetime :sent_at
      t.text     :last_error
      t.timestamps
    end

    add_index :scheduled_messages, [ :status, :send_at ]
  end
end
