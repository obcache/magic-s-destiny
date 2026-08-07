-- One-time repair for production databases that reached schema_version=3
-- before matchmaking_matches received the live PvP state and abandonment columns.
--
-- Run only if DESCRIBE matchmaking_matches does not show:
-- state_json, status, current_player_id, winner_player_id, ended_reason,
-- turn_deadline_ms, last_seen_json, action_count, updated_at.

ALTER TABLE matchmaking_matches
  ADD COLUMN state_json JSON NULL AFTER players_json,
  ADD COLUMN status VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'reserved' AFTER state_json,
  ADD COLUMN current_player_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER status,
  ADD COLUMN winner_player_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER current_player_id,
  ADD COLUMN ended_reason VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL AFTER winner_player_id,
  ADD COLUMN turn_deadline_ms BIGINT UNSIGNED NULL AFTER ended_reason,
  ADD COLUMN last_seen_json JSON NULL AFTER turn_deadline_ms,
  ADD COLUMN action_count INT UNSIGNED NOT NULL DEFAULT 0 AFTER last_seen_json,
  ADD COLUMN updated_at VARCHAR(32) NOT NULL DEFAULT '' AFTER created_at;

UPDATE matchmaking_matches
SET updated_at = created_at
WHERE updated_at = '';

UPDATE matchmaking_matches
SET status = 'reserved'
WHERE state_json IS NULL;

CREATE TABLE IF NOT EXISTS match_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  match_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  player_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  event_type VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  payload_json JSON NULL,
  created_at VARCHAR(32) NOT NULL,
  created_at_ms BIGINT UNSIGNED NOT NULL,
  KEY match_events_match_idx (match_id, created_at_ms),
  CONSTRAINT match_events_match_fk FOREIGN KEY (match_id) REFERENCES matchmaking_matches(match_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Optional deck-index repair for databases that still have the older
-- one-custom-deck-per-class index. Skip statements that report duplicate
-- index names because that means the migration already applied them.

ALTER TABLE decks
  ADD UNIQUE KEY decks_user_class_name_unique (user_id, class_id, name);

ALTER TABLE decks
  ADD KEY decks_user_class_idx (user_id, class_id);

ALTER TABLE decks
  DROP INDEX decks_user_class_unique;

ALTER TABLE user_progress
  ADD COLUMN pve_mmr INT UNSIGNED NOT NULL DEFAULT 1000,
  ADD COLUMN pve_matches INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN pve_wins INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN pve_losses INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN pvp_mmr INT UNSIGNED NOT NULL DEFAULT 1000,
  ADD COLUMN pvp_matches INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN pvp_wins INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN pvp_losses INT UNSIGNED NOT NULL DEFAULT 0;

ALTER TABLE user_class_progress
  ADD COLUMN pve_mmr INT UNSIGNED NOT NULL DEFAULT 1000,
  ADD COLUMN pve_matches INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN pve_wins INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN pve_losses INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN pvp_mmr INT UNSIGNED NOT NULL DEFAULT 1000,
  ADD COLUMN pvp_matches INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN pvp_wins INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN pvp_losses INT UNSIGNED NOT NULL DEFAULT 0;

ALTER TABLE leaderboard_entries
  ADD COLUMN pve_mmr INT UNSIGNED NOT NULL DEFAULT 1000,
  ADD COLUMN pve_matches INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN pve_wins INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN pve_losses INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN pvp_mmr INT UNSIGNED NOT NULL DEFAULT 1000,
  ADD COLUMN pvp_matches INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN pvp_wins INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN pvp_losses INT UNSIGNED NOT NULL DEFAULT 0;

UPDATE user_progress SET pve_mmr = LEAST(3000, 1000 + FLOOR(rank_points / 5)) WHERE pve_matches = 0;
UPDATE user_progress SET pvp_mmr = LEAST(3000, 1000 + FLOOR(rank_points / 5)) WHERE pvp_matches = 0;
UPDATE user_class_progress SET pve_mmr = LEAST(3000, 1000 + FLOOR(rank_points / 5)) WHERE pve_matches = 0;
UPDATE user_class_progress SET pvp_mmr = LEAST(3000, 1000 + FLOOR(rank_points / 5)) WHERE pvp_matches = 0;

INSERT INTO schema_meta (meta_key, meta_value)
VALUES ('schema_version', '5')
ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value);
