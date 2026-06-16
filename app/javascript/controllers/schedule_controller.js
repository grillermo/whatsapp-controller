import { Controller } from "@hotwired/stimulus"

export default class extends Controller {
  static targets = [
    "saved", "query", "results", "searchError",
    "message", "sendAt", "submit", "success", "error"
  ]
  static values = { searchUrl: String, createUrl: String, csrf: String }

  connect() {
    this.selected = null
  }

  pickSaved(e) {
    if (!e.target.value) { this.selected = null; return }
    this.selected = JSON.parse(e.target.value)
    if (this.hasResultsTarget) this.resultsTarget.value = ""
  }

  async search() {
    this.hide(this.searchErrorTarget)
    const query = this.queryTarget.value.trim().replace(/[\u200B-\u200F\u202A-\u202E\u2028\u2029\uFEFF]/g, "")
    if (!query) return
    try {
      const res = await fetch(`${this.searchUrlValue}?query=${encodeURIComponent(query)}`, {
        headers: { "Accept": "application/json" }
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Search failed")
      this.fillResults(data)
    } catch (err) {
      this.show(this.searchErrorTarget, err.message)
    }
  }

  fillResults(contacts) {
    const sel = this.resultsTarget
    sel.innerHTML = '<option value="">— select a contact —</option>'
    if (contacts.length === 0) {
      this.show(this.searchErrorTarget, "No contacts found")
      sel.hidden = true
      return
    }
    for (const c of contacts) {
      const opt = document.createElement("option")
      opt.value = JSON.stringify({ jid: c.jid, name: c.name, phone: c.phone })
      opt.textContent = c.label
      sel.appendChild(opt)
    }
    sel.hidden = false
  }

  pickResult(e) {
    if (!e.target.value) { this.selected = null; return }
    this.selected = JSON.parse(e.target.value)
    if (this.hasSavedTarget) this.savedTarget.value = ""
  }

  async submit() {
    this.hide(this.successTarget)
    this.hide(this.errorTarget)
    if (!this.selected) return this.show(this.errorTarget, "Pick a contact first")
    if (!this.messageTarget.value.trim()) return this.show(this.errorTarget, "Enter a message")

    this.submitTarget.disabled = true
    try {
      const res = await fetch(this.createUrlValue, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/json",
          "X-CSRF-Token": this.csrfValue
        },
        body: JSON.stringify({
          jid: this.selected.jid,
          name: this.selected.name,
          phone: this.selected.phone,
          message: this.messageTarget.value,
          send_at: this.sendAtTarget.value
        })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Could not schedule")
      this.show(this.successTarget, `Scheduled! (Message #${data.id})`)
      this.messageTarget.value = ""
      this.sendAtTarget.value = ""
      this.selected = null
      if (this.hasSavedTarget) this.savedTarget.value = ""
      if (this.hasResultsTarget) this.resultsTarget.value = ""
    } catch (err) {
      this.show(this.errorTarget, err.message)
    } finally {
      this.submitTarget.disabled = false
    }
  }

  show(el, msg) { el.textContent = msg; el.hidden = false }
  hide(el) { el.hidden = true }
}
