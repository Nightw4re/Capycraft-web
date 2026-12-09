import type { DatabaseSync } from 'node:sqlite';
import type { PrivacyField } from '../src/auth/playerPrivacy.mts';

export function createPlayerPrivacy(database: DatabaseSync) {
  database.exec(`CREATE TABLE IF NOT EXISTS minecraft_player_privacy (
    server TEXT NOT NULL, uuid TEXT NOT NULL, hidden TEXT NOT NULL,
    PRIMARY KEY (server, uuid),
    FOREIGN KEY (server, uuid) REFERENCES minecraft_account_links(server, uuid) ON DELETE CASCADE
  ) STRICT`);
  const get = database.prepare('SELECT hidden FROM minecraft_player_privacy WHERE server = ? AND uuid = ?');
  const save = database.prepare(`INSERT INTO minecraft_player_privacy VALUES (?, ?, ?)
    ON CONFLICT(server, uuid) DO UPDATE SET hidden = excluded.hidden`);
  const remove = database.prepare('DELETE FROM minecraft_player_privacy WHERE server = ? AND uuid = ?');
  let names: ReturnType<DatabaseSync['prepare']> | undefined;

  function getHidden(server: string, uuid: string): PrivacyField[] {
    const stored = get.get(server, uuid);
    return stored ? JSON.parse(String(stored.hidden)) : [];
  }

  function hasHidden(server: string, name: string, field?: PrivacyField) {
    // Public player responses are keyed by username. Match all known names of the linked UUID.
    names ??= database.prepare(`WITH target(server, name) AS (SELECT ?, ?)
      SELECT p.hidden FROM target t
      JOIN minecraft_player_privacy p ON p.server = t.server
      JOIN minecraft_account_links l ON l.server = p.server AND l.uuid = p.uuid
      WHERE l.name = t.name COLLATE NOCASE
        OR EXISTS(SELECT 1 FROM webcraft_roster r WHERE r.server = p.server AND r.uuid = p.uuid AND r.name = t.name COLLATE NOCASE)
        OR EXISTS(SELECT 1 FROM server_players r WHERE r.server = p.server AND r.uuid = p.uuid AND r.name = t.name COLLATE NOCASE)
        OR EXISTS(SELECT 1 FROM player_stats r WHERE r.server = p.server AND r.uuid = p.uuid AND r.name = t.name COLLATE NOCASE)
        OR EXISTS(SELECT 1 FROM players r WHERE r.uuid = p.uuid AND r.name = t.name COLLATE NOCASE)`);
    const matches = names.all(server, name);
    return field ? matches.some(row => (JSON.parse(String(row.hidden)) as PrivacyField[]).includes(field)) : matches.length > 0;
  }

  return {
    getHidden, hasHidden,
    setHidden(server: string, uuid: string, hidden: readonly PrivacyField[]) {
      if (hidden.length) save.run(server, uuid, JSON.stringify(hidden));
      else remove.run(server, uuid);
    },
  };
}
