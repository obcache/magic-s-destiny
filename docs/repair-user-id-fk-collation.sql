-- Repair for older Vector Parallax databases where users.id is VARCHAR(30).
--
-- Symptom when applying api/schema.sql:
--   Referencing column 'user_id' and referenced column 'id' in foreign key constraint
--   are incompatible.
--
-- Cause:
--   Current schema expects UUID-style IDs as:
--     CHAR(36) CHARACTER SET ascii COLLATE ascii_bin
--   Older production databases may have:
--     users.id VARCHAR(30)
--
-- Usage:
--   1. Back up production first.
--   2. Run this script.
--   3. Re-run api/schema.sql.
--
-- This script is defensive. It skips tables/constraints that do not exist yet, so it
-- can be run before or after a partially failed schema import.
--
-- If your database has non-Vector-Parallax tables referencing users(id), this script
-- drops those foreign keys before changing users.id. It cannot safely infer whether
-- to recreate unrelated application constraints afterward, so recreate those manually
-- after matching their child columns to CHAR(36) ascii/ascii_bin.

SET NAMES utf8mb4;
SET time_zone = '+00:00';

DELIMITER //

DROP PROCEDURE IF EXISTS vp_drop_fk_if_exists//
CREATE PROCEDURE vp_drop_fk_if_exists(IN tableName VARCHAR(64), IN constraintName VARCHAR(64))
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.TABLE_CONSTRAINTS
    WHERE CONSTRAINT_SCHEMA = DATABASE()
      AND TABLE_NAME = tableName
      AND CONSTRAINT_NAME = constraintName
      AND CONSTRAINT_TYPE = 'FOREIGN KEY'
  ) THEN
    SET @sql = CONCAT('ALTER TABLE `', tableName, '` DROP FOREIGN KEY `', constraintName, '`');
    PREPARE stmt FROM @sql;
    EXECUTE stmt;
    DEALLOCATE PREPARE stmt;
  END IF;
END//

DROP PROCEDURE IF EXISTS vp_drop_all_fks_referencing_users_id//
CREATE PROCEDURE vp_drop_all_fks_referencing_users_id()
BEGIN
  DECLARE done INT DEFAULT 0;
  DECLARE childTable VARCHAR(64);
  DECLARE childConstraint VARCHAR(64);
  DECLARE fk_cursor CURSOR FOR
    SELECT TABLE_NAME, CONSTRAINT_NAME
    FROM information_schema.KEY_COLUMN_USAGE
    WHERE CONSTRAINT_SCHEMA = DATABASE()
      AND REFERENCED_TABLE_NAME = 'users'
      AND REFERENCED_COLUMN_NAME = 'id';
  DECLARE CONTINUE HANDLER FOR NOT FOUND SET done = 1;

  OPEN fk_cursor;
  read_loop: LOOP
    FETCH fk_cursor INTO childTable, childConstraint;
    IF done = 1 THEN
      LEAVE read_loop;
    END IF;
    SET @sql = CONCAT('ALTER TABLE `', childTable, '` DROP FOREIGN KEY `', childConstraint, '`');
    PREPARE stmt FROM @sql;
    EXECUTE stmt;
    DEALLOCATE PREPARE stmt;
  END LOOP;
  CLOSE fk_cursor;
END//

DROP PROCEDURE IF EXISTS vp_modify_user_id_if_table_exists//
CREATE PROCEDURE vp_modify_user_id_if_table_exists(IN tableName VARCHAR(64))
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = tableName
      AND COLUMN_NAME = 'user_id'
  ) THEN
    SET @sql = CONCAT('ALTER TABLE `', tableName, '` MODIFY `user_id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL');
    PREPARE stmt FROM @sql;
    EXECUTE stmt;
    DEALLOCATE PREPARE stmt;
  END IF;
END//

DROP PROCEDURE IF EXISTS vp_add_fk_if_table_exists//
CREATE PROCEDURE vp_add_fk_if_table_exists(IN tableName VARCHAR(64), IN constraintName VARCHAR(64))
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = tableName
      AND COLUMN_NAME = 'user_id'
  )
  AND NOT EXISTS (
    SELECT 1
    FROM information_schema.TABLE_CONSTRAINTS
    WHERE CONSTRAINT_SCHEMA = DATABASE()
      AND TABLE_NAME = tableName
      AND CONSTRAINT_NAME = constraintName
      AND CONSTRAINT_TYPE = 'FOREIGN KEY'
  ) THEN
    SET @sql = CONCAT(
      'ALTER TABLE `', tableName, '` ADD CONSTRAINT `', constraintName,
      '` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE'
    );
    PREPARE stmt FROM @sql;
    EXECUTE stmt;
    DEALLOCATE PREPARE stmt;
  END IF;
END//

DELIMITER ;

CALL vp_drop_all_fks_referencing_users_id();
CALL vp_drop_fk_if_exists('sessions', 'sessions_user_fk');
CALL vp_drop_fk_if_exists('oauth_accounts', 'oauth_accounts_user_fk');
CALL vp_drop_fk_if_exists('user_progress', 'user_progress_user_fk');
CALL vp_drop_fk_if_exists('user_settings', 'user_settings_user_fk');
CALL vp_drop_fk_if_exists('user_class_progress', 'user_class_progress_user_fk');
CALL vp_drop_fk_if_exists('leaderboard_entries', 'leaderboard_entries_user_fk');
CALL vp_drop_fk_if_exists('inventory', 'inventory_user_fk');
CALL vp_drop_fk_if_exists('decks', 'decks_user_fk');
CALL vp_drop_fk_if_exists('user_class_quests', 'user_class_quests_user_fk');
CALL vp_drop_fk_if_exists('match_rewards', 'match_rewards_user_fk');

ALTER TABLE `users`
  MODIFY `id` CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL;

CALL vp_modify_user_id_if_table_exists('sessions');
CALL vp_modify_user_id_if_table_exists('oauth_accounts');
CALL vp_modify_user_id_if_table_exists('user_progress');
CALL vp_modify_user_id_if_table_exists('user_settings');
CALL vp_modify_user_id_if_table_exists('user_class_progress');
CALL vp_modify_user_id_if_table_exists('leaderboard_entries');
CALL vp_modify_user_id_if_table_exists('inventory');
CALL vp_modify_user_id_if_table_exists('decks');
CALL vp_modify_user_id_if_table_exists('user_class_quests');
CALL vp_modify_user_id_if_table_exists('match_rewards');

CALL vp_add_fk_if_table_exists('sessions', 'sessions_user_fk');
CALL vp_add_fk_if_table_exists('oauth_accounts', 'oauth_accounts_user_fk');
CALL vp_add_fk_if_table_exists('user_progress', 'user_progress_user_fk');
CALL vp_add_fk_if_table_exists('user_settings', 'user_settings_user_fk');
CALL vp_add_fk_if_table_exists('user_class_progress', 'user_class_progress_user_fk');
CALL vp_add_fk_if_table_exists('leaderboard_entries', 'leaderboard_entries_user_fk');
CALL vp_add_fk_if_table_exists('inventory', 'inventory_user_fk');
CALL vp_add_fk_if_table_exists('decks', 'decks_user_fk');
CALL vp_add_fk_if_table_exists('user_class_quests', 'user_class_quests_user_fk');
CALL vp_add_fk_if_table_exists('match_rewards', 'match_rewards_user_fk');

DROP PROCEDURE IF EXISTS vp_drop_fk_if_exists;
DROP PROCEDURE IF EXISTS vp_drop_all_fks_referencing_users_id;
DROP PROCEDURE IF EXISTS vp_modify_user_id_if_table_exists;
DROP PROCEDURE IF EXISTS vp_add_fk_if_table_exists;
