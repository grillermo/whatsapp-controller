class SchedulesController < ApplicationController
  def new
    @saved_contacts = SavedContact.order(:name)
  end

  def search
    contacts = BridgeClient.new.search_contacts(query: params[:query].to_s).map do |c|
      phone = c["jid"].to_s.split("@").first
      full_name = c["name"].presence || c["notify"].presence || phone
      { jid: c["jid"], name: full_name, phone:, label: "#{full_name} - #{phone}" }
    end
    render json: contacts
  rescue BridgeClient::Error => e
    render json: { error: e.message }, status: :bad_gateway
  end

  def create
    msg = ScheduledMessage.new(
      phone:   params[:phone],
      message: params[:message],
      send_at: params[:send_at].presence || Time.current
    )
    if msg.save
      SavedContact.remember(jid: params[:jid], name: params[:name], phone: params[:phone]) if params[:jid].present?
      render json: { status: "scheduled", id: msg.id }
    else
      render json: { error: msg.errors.full_messages.to_sentence }, status: :unprocessable_content
    end
  end
end
