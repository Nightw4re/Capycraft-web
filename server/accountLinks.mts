import type { DatabaseSync } from 'node:sqlite';
import { playerNamePattern } from './playerRoster.mts';

export function createAccountLinks(database: DatabaseSync, trustedServers: Iterable<string>) {
  const trusted = JSON.stringify([...trustedServers]);
  // The account API can also be used independently of the roster worker.
  database.exec(`CREATE TABLE IF NOT EXISTS webcraft_roster (
    server TEXT NOT NULL, uuid TEXT NOT NULL, name TEXT NOT NULL, observed_at INTEGER NOT NULL,
    PRIMARY KEY (server, uuid)
  ) STRICT`);
  database.exec('CREATE INDEX IF NOT EXISTS minecraft_account_links_uuid ON minecraft_account_links (uuid)');
  database.exec(`
    CREATE INDEX IF NOT EXISTS webcraft_roster_server_name ON webcraft_roster (server, name COLLATE NOCASE);
    DROP VIEW IF EXISTS minecraft_public_identity_links;
    CREATE VIEW minecraft_public_identity_links AS
    SELECT link.clerk_user_id, link.server, link.uuid, link.name, link.attempt_id
    FROM minecraft_account_links link
    WHERE NOT EXISTS (
      SELECT 1 FROM webcraft_roster rival
      WHERE rival.server = link.server AND rival.name = link.name COLLATE NOCASE AND rival.uuid <> link.uuid
    )
    AND NOT EXISTS (
      SELECT 1 FROM minecraft_account_links rival
      WHERE rival.uuid = link.uuid AND rival.clerk_user_id <> link.clerk_user_id
    )
    AND NOT EXISTS (
      SELECT 1 FROM minecraft_account_links rival
      WHERE rival.server = link.server AND rival.name = link.name COLLATE NOCASE AND rival.uuid <> link.uuid
    );
  `);
  const canonical = database.prepare('SELECT name FROM webcraft_roster WHERE server = ? AND uuid = ?');
  const refresh = database.prepare(`
    UPDATE minecraft_account_links AS link
    SET name = (SELECT name FROM webcraft_roster WHERE server = link.server AND uuid = link.uuid)
    WHERE link.server IN (SELECT value FROM json_each(?))
      AND EXISTS (SELECT 1 FROM webcraft_roster
        WHERE server = link.server AND uuid = link.uuid AND name <> link.name)
    RETURNING server
  `);
  const associate = database.prepare(`
    WITH trusted(server) AS (SELECT value FROM json_each(?))
    INSERT INTO minecraft_account_links (clerk_user_id, server, uuid, name, attempt_id)
    SELECT DISTINCT link.clerk_user_id, target.server, target.uuid, target.name, ''
    FROM minecraft_account_links link
    JOIN webcraft_roster target ON target.name = link.name COLLATE NOCASE AND target.uuid = link.uuid
    WHERE link.server <> target.server AND link.attempt_id <> ''
      AND link.server IN (SELECT server FROM trusted)
      AND target.server IN (SELECT server FROM trusted)
      AND NOT EXISTS (SELECT 1 FROM webcraft_roster rival
        WHERE rival.server = target.server AND rival.name = target.name COLLATE NOCASE AND rival.uuid <> target.uuid)
      AND NOT EXISTS (SELECT 1 FROM minecraft_account_links rival
        WHERE rival.uuid = link.uuid AND rival.clerk_user_id <> link.clerk_user_id)
    ORDER BY target.server, target.name
    ON CONFLICT DO NOTHING RETURNING server
  `);

  return {
    canonicalName(server: string, uuid: string, receiptName: string) {
      if (playerNamePattern.test(receiptName)) return receiptName;
      // Older WebCraft versions returned the display name. Repair it only with a roster record
      // for the verified UUID, never by extracting a plausible username from the display text.
      const saved = canonical.get(server, uuid)?.name;
      return typeof saved === 'string' && playerNamePattern.test(saved) ? saved : undefined;
    },
    sync() {
      // Only a game-code link has an attempt ID and can act as an origin for new links.
      return [...refresh.all(trusted), ...associate.all(trusted)].map(row => String(row.server));
    },
  };
}
