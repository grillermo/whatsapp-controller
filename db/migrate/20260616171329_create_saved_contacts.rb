class CreateSavedContacts < ActiveRecord::Migration[8.1]
  def change
    create_table :saved_contacts do |t|
      t.string :jid,   null: false
      t.string :name
      t.string :phone, null: false
      t.timestamps
    end

    add_index :saved_contacts, :jid, unique: true
  end
end
