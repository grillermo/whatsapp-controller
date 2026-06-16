class FixSolidCacheValueToBinary < ActiveRecord::Migration[8.1]
  def up
    execute "ALTER TABLE solid_cache_entries ALTER COLUMN value TYPE bytea USING value::bytea"
  end

  def down
    execute "ALTER TABLE solid_cache_entries ALTER COLUMN value TYPE text USING value::text"
  end
end
