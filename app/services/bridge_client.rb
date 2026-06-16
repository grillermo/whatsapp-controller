require "http"

class BridgeClient
  class Error < StandardError; end

  def initialize(base_url: ENV.fetch("BRIDGE_URL", "http://127.0.0.1:8088"),
                 token: ENV["BRIDGE_TOKEN"])
    @base_url = base_url.chomp("/")
    @token = token
  end

  def send_message(phone:, message:)
    res = http.post("#{@base_url}/send", json: { phone:, message: })
    raise Error, "bridge /send returned #{res.status}" unless res.status.success?
    parse(res)
  end

  def search_contacts(query:)
    res = http.get("#{@base_url}/contacts/search", params: { query: })
    raise Error, "bridge /contacts/search returned #{res.status}" unless res.status.success?
    parse(res)
  end

  def avatar(jid:)
    res = http.get("#{@base_url}/contacts/avatar", params: { jid: })
    return nil if res.status == 404
    raise Error, "bridge /contacts/avatar returned #{res.status}" unless res.status.success?
    parse(res)["url"]
  end

  private

  def http
    HTTP.timeout(connect: 5, read: 30).headers("X-Bridge-Token" => @token)
  end

  def parse(res) = JSON.parse(res.body.to_s)
end
