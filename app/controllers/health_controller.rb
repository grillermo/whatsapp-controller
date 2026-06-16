class HealthController < ApplicationController
  def show
    checks = {
      database: db_ok?,
      cache: cache_ok?,
      queue: queue_ok?
    }
    ok = checks.values.all?
    render json: { status: ok ? "ok" : "degraded", checks:, time: Time.current.iso8601 },
           status: ok ? :ok : :service_unavailable
  end

  private

  def db_ok?
    ActiveRecord::Base.connection.active? &&
      ActiveRecord::Base.connection.execute("SELECT 1") && true
  rescue StandardError
    false
  end

  def cache_ok?
    Rails.cache.write("health:ping", "1", expires_in: 5.seconds)
    Rails.cache.read("health:ping") == "1"
  rescue StandardError
    false
  end

  def queue_ok?
    SolidQueue::Job.connection.active?
  rescue StandardError
    false
  end
end
