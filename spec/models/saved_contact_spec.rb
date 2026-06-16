require "rails_helper"

RSpec.describe SavedContact, type: :model do
  it "requires jid and phone" do
    expect(SavedContact.new).not_to be_valid
  end

  it "enforces unique jid via remember — upserts on repeat" do
    SavedContact.remember(jid: "1@s.whatsapp.net", name: "Mom", phone: "15551234567")
    SavedContact.remember(jid: "1@s.whatsapp.net", name: "Mommy", phone: "15551234567")
    expect(SavedContact.count).to eq(1)
    expect(SavedContact.first.name).to eq("Mommy")
  end

  it "#label formats as 'name - phone'" do
    c = SavedContact.new(jid: "1@s.whatsapp.net", name: "Mom", phone: "15551234567")
    expect(c.label).to eq("Mom - 15551234567")
  end

  it "#label falls back to phone when name blank" do
    c = SavedContact.new(jid: "1@s.whatsapp.net", phone: "15551234567")
    expect(c.label).to eq("15551234567 - 15551234567")
  end
end
