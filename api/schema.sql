SET NAMES utf8mb4;
SET time_zone = '+00:00';

CREATE TABLE IF NOT EXISTS roles (
  id VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  name VARCHAR(40) NOT NULL,
  can_admin TINYINT(1) NOT NULL DEFAULT 0,
  created_at VARCHAR(32) NOT NULL,
  updated_at VARCHAR(32) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO roles (id, name, can_admin, created_at, updated_at)
VALUES
  ('player', 'Player', 0, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3)),
  ('admin', 'Administrator', 1, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3))
ON DUPLICATE KEY UPDATE name = VALUES(name), can_admin = VALUES(can_admin), updated_at = VALUES(updated_at);

CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  username VARCHAR(24) NOT NULL,
  email VARCHAR(254) NOT NULL,
  display_name VARCHAR(32) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  password_enabled TINYINT(1) NOT NULL DEFAULT 1,
  role VARCHAR(24) NOT NULL DEFAULT 'player',
  status VARCHAR(24) NOT NULL DEFAULT 'active',
  avatar_mime VARCHAR(32) NULL,
  avatar_data MEDIUMBLOB NULL,
  avatar_updated_at VARCHAR(32) NULL,
  last_class_id VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_at VARCHAR(32) NOT NULL,
  updated_at VARCHAR(32) NOT NULL,
  UNIQUE KEY users_username_unique (username),
  UNIQUE KEY users_email_unique (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

UPDATE users SET role = 'player' WHERE role IS NULL OR role = '' OR role NOT IN (SELECT id FROM roles);
UPDATE users SET role = 'admin', status = 'active', updated_at = UTC_TIMESTAMP(3)
WHERE LOWER(username) = 'echoteric' OR LOWER(display_name) = 'echoteric';

CREATE TABLE IF NOT EXISTS sessions (
  token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  expires_at BIGINT UNSIGNED NOT NULL,
  created_at VARCHAR(32) NOT NULL,
  KEY sessions_user_id_idx (user_id),
  KEY sessions_expires_at_idx (expires_at),
  CONSTRAINT sessions_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS oauth_accounts (
  provider VARCHAR(32) NOT NULL,
  provider_subject VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  provider_email VARCHAR(254) NOT NULL,
  created_at VARCHAR(32) NOT NULL,
  updated_at VARCHAR(32) NOT NULL,
  PRIMARY KEY (provider, provider_subject),
  UNIQUE KEY oauth_user_provider_unique (user_id, provider),
  CONSTRAINT oauth_accounts_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS oauth_nonces (
  nonce_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  expires_at BIGINT UNSIGNED NOT NULL,
  created_at VARCHAR(32) NOT NULL,
  KEY oauth_nonces_expires_idx (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS auth_rate_limits (
  ip_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  attempt_count SMALLINT UNSIGNED NOT NULL,
  window_started_at BIGINT UNSIGNED NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_progress (
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  rank_points INT UNSIGNED NOT NULL DEFAULT 0,
  matches_played INT UNSIGNED NOT NULL DEFAULT 0,
  wins INT UNSIGNED NOT NULL DEFAULT 0,
  losses INT UNSIGNED NOT NULL DEFAULT 0,
  pve_mmr INT UNSIGNED NOT NULL DEFAULT 1000,
  pve_matches INT UNSIGNED NOT NULL DEFAULT 0,
  pve_wins INT UNSIGNED NOT NULL DEFAULT 0,
  pve_losses INT UNSIGNED NOT NULL DEFAULT 0,
  pvp_mmr INT UNSIGNED NOT NULL DEFAULT 1000,
  pvp_matches INT UNSIGNED NOT NULL DEFAULT 0,
  pvp_wins INT UNSIGNED NOT NULL DEFAULT 0,
  pvp_losses INT UNSIGNED NOT NULL DEFAULT 0,
  CONSTRAINT user_progress_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_settings (
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  help_mode TINYINT(1) NOT NULL DEFAULT 0,
  auto_end_turn TINYINT(1) NOT NULL DEFAULT 0,
  opponent_play_speed DECIMAL(4,2) NOT NULL DEFAULT 1.00,
  updated_at VARCHAR(32) NOT NULL,
  CONSTRAINT user_settings_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_class_progress (
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  class_id VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  rank_points INT UNSIGNED NOT NULL DEFAULT 0,
  matches_played INT UNSIGNED NOT NULL DEFAULT 0,
  wins INT UNSIGNED NOT NULL DEFAULT 0,
  losses INT UNSIGNED NOT NULL DEFAULT 0,
  pve_mmr INT UNSIGNED NOT NULL DEFAULT 1000,
  pve_matches INT UNSIGNED NOT NULL DEFAULT 0,
  pve_wins INT UNSIGNED NOT NULL DEFAULT 0,
  pve_losses INT UNSIGNED NOT NULL DEFAULT 0,
  pvp_mmr INT UNSIGNED NOT NULL DEFAULT 1000,
  pvp_matches INT UNSIGNED NOT NULL DEFAULT 0,
  pvp_wins INT UNSIGNED NOT NULL DEFAULT 0,
  pvp_losses INT UNSIGNED NOT NULL DEFAULT 0,
  updated_at VARCHAR(32) NOT NULL,
  PRIMARY KEY (user_id, class_id),
  KEY user_class_progress_rank_idx (class_id, rank_points DESC, wins DESC),
  KEY user_class_progress_pve_idx (class_id, pve_mmr DESC, pve_wins DESC),
  KEY user_class_progress_pvp_idx (class_id, pvp_mmr DESC, pvp_wins DESC),
  CONSTRAINT user_class_progress_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS leaderboard_entries (
  scope VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  class_id VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'global',
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  display_name VARCHAR(32) NOT NULL,
  rank_points INT UNSIGNED NOT NULL DEFAULT 0,
  matches_played INT UNSIGNED NOT NULL DEFAULT 0,
  wins INT UNSIGNED NOT NULL DEFAULT 0,
  losses INT UNSIGNED NOT NULL DEFAULT 0,
  pve_mmr INT UNSIGNED NOT NULL DEFAULT 1000,
  pve_matches INT UNSIGNED NOT NULL DEFAULT 0,
  pve_wins INT UNSIGNED NOT NULL DEFAULT 0,
  pve_losses INT UNSIGNED NOT NULL DEFAULT 0,
  pvp_mmr INT UNSIGNED NOT NULL DEFAULT 1000,
  pvp_matches INT UNSIGNED NOT NULL DEFAULT 0,
  pvp_wins INT UNSIGNED NOT NULL DEFAULT 0,
  pvp_losses INT UNSIGNED NOT NULL DEFAULT 0,
  updated_at VARCHAR(32) NOT NULL,
  PRIMARY KEY (scope, user_id, class_id),
  KEY leaderboard_rank_idx (scope, class_id, rank_points DESC, wins DESC, matches_played ASC),
  KEY leaderboard_pve_idx (scope, class_id, pve_mmr DESC, pve_wins DESC, pve_matches ASC),
  KEY leaderboard_pvp_idx (scope, class_id, pvp_mmr DESC, pvp_wins DESC, pvp_matches ASC),
  CONSTRAINT leaderboard_entries_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS inventory (
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  card_id VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  quantity INT UNSIGNED NOT NULL DEFAULT 0,
  source VARCHAR(160) NOT NULL,
  acquired_at VARCHAR(32) NOT NULL,
  PRIMARY KEY (user_id, card_id),
  CONSTRAINT inventory_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS decks (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  class_id VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name VARCHAR(32) NOT NULL,
  card_ids_json JSON NOT NULL,
  modifier_ids_json JSON NULL,
  is_equipped TINYINT(1) NOT NULL DEFAULT 0,
  created_at VARCHAR(32) NOT NULL,
  updated_at VARCHAR(32) NOT NULL,
  UNIQUE KEY decks_user_class_name_unique (user_id, class_id, name),
  KEY decks_user_class_idx (user_id, class_id),
  CONSTRAINT decks_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS quests (
  id VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  description VARCHAR(255) NOT NULL,
  metric VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  goal INT UNSIGNED NOT NULL,
  sort_order INT UNSIGNED NOT NULL DEFAULT 0,
  reward_rank_points INT UNSIGNED NOT NULL,
  difficulty VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  reward_config_json JSON NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_class_quests (
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  quest_id VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  class_id VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  progress INT UNSIGNED NOT NULL DEFAULT 0,
  claimed TINYINT(1) NOT NULL DEFAULT 0,
  updated_at VARCHAR(32) NOT NULL,
  PRIMARY KEY (user_id, quest_id, class_id),
  CONSTRAINT user_class_quests_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT user_class_quests_quest_fk FOREIGN KEY (quest_id) REFERENCES quests(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS match_rewards (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  match_id VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  class_id VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  won TINYINT(1) NOT NULL,
  rounds TINYINT UNSIGNED NOT NULL,
  drop_awarded TINYINT(1) NOT NULL DEFAULT 1,
  drop_reason VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'awarded',
  drop_roll SMALLINT UNSIGNED NULL,
  reward_card_id VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NULL,
  reward_quantity INT UNSIGNED NOT NULL DEFAULT 0,
  rank_points INT UNSIGNED NOT NULL,
  created_at VARCHAR(32) NOT NULL,
  UNIQUE KEY match_rewards_user_match_unique (user_id, match_id),
  CONSTRAINT match_rewards_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS acquirable_assets (
  asset_id VARCHAR(96) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  asset_type VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  slug VARCHAR(96) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name VARCHAR(120) NOT NULL,
  class_id VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NULL,
  source_ref VARCHAR(160) CHARACTER SET ascii COLLATE ascii_bin NULL,
  metadata_json JSON NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at VARCHAR(32) NOT NULL,
  updated_at VARCHAR(32) NOT NULL,
  UNIQUE KEY acquirable_assets_type_slug_unique (asset_type, slug),
  KEY acquirable_assets_type_idx (asset_type, is_active),
  KEY acquirable_assets_class_idx (class_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_entitlements (
  user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  asset_id VARCHAR(96) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  source VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'system',
  granted_at VARCHAR(32) NOT NULL,
  expires_at VARCHAR(32) NULL,
  metadata_json JSON NULL,
  PRIMARY KEY (user_id, asset_id),
  KEY user_entitlements_asset_idx (asset_id),
  KEY user_entitlements_expires_idx (expires_at),
  CONSTRAINT user_entitlements_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT user_entitlements_asset_fk FOREIGN KEY (asset_id) REFERENCES acquirable_assets(asset_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS matchmaking_queue (
  player_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  player_name VARCHAR(32) NOT NULL,
  class_id VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  joined_at VARCHAR(32) NOT NULL,
  joined_at_ms BIGINT UNSIGNED NOT NULL,
  KEY matchmaking_queue_joined_idx (joined_at_ms)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS matchmaking_matches (
  match_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  players_json JSON NOT NULL,
  state_json JSON NULL,
  status VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'reserved',
  current_player_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  winner_player_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ended_reason VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL,
  turn_deadline_ms BIGINT UNSIGNED NULL,
  last_seen_json JSON NULL,
  action_count INT UNSIGNED NOT NULL DEFAULT 0,
  created_at VARCHAR(32) NOT NULL,
  updated_at VARCHAR(32) NOT NULL,
  created_at_ms BIGINT UNSIGNED NOT NULL,
  KEY matchmaking_matches_created_idx (created_at_ms)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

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

CREATE TABLE IF NOT EXISTS schema_meta (
  meta_key VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  meta_value VARCHAR(255) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO schema_meta (meta_key, meta_value)
VALUES ('schema_version', '9')
ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value);
