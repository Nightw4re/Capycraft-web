import type { DatabaseSync } from 'node:sqlite';

const linksSchema = `CREATE TABLE IF NOT EXISTS minecraft_account_links (
  clerk_user_id TEXT NOT NULL REFERENCES capycraft_accounts(clerk_user_id),
  server TEXT NOT NULL, uuid TEXT NOT NULL, name TEXT NOT NULL, attempt_id TEXT NOT NULL,
  PRIMARY KEY (clerk_user_id, server, uuid), UNIQUE (server, uuid)
) STRICT`;

export function migrateAccountLinks(db: DatabaseSync) {
  db.exec(linksSchema);
  if (db.prepare('PRAGMA table_info(minecraft_account_links)').all().find(column => column.name === 'uuid')?.pk) return;
  const privacySchema = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'minecraft_player_privacy'").get()?.sql;
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(`
      DROP VIEW IF EXISTS minecraft_public_identity_links;
      CREATE TEMP TABLE old_account_links AS SELECT * FROM minecraft_account_links;
    `);
    if (typeof privacySchema === 'string') db.exec(`
      CREATE TEMP TABLE old_player_privacy AS SELECT * FROM minecraft_player_privacy;
      DROP TABLE minecraft_player_privacy;
    `);
    db.exec(`
      DROP TABLE minecraft_account_links;
      ${linksSchema};
      INSERT INTO minecraft_account_links SELECT * FROM old_account_links;
      DROP TABLE old_account_links;
    `);
    if (typeof privacySchema === 'string') db.exec(`
      ${privacySchema};
      INSERT INTO minecraft_player_privacy SELECT * FROM old_player_privacy;
      DROP TABLE old_player_privacy;
    `);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
