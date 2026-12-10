import type { DatabaseSync } from 'node:sqlite';
import { privacyFields, type PrivacyField } from '../src/auth/playerPrivacy.mts';

export function createPlayerPrivacy(database: DatabaseSync) {
  database.exec(`CREATE TABLE IF NOT EXISTS minecraft_player_privacy (
    server TEXT NOT NULL, uuid TEXT NOT NULL, hidden TEXT NOT NULL,
    PRIMARY KEY (server, uuid),
    FOREIGN KEY (server, uuid) REFERENCES minecraft_account_links(server, uuid) ON DELETE CASCADE
  ) STRICT`);
  database.exec(`CREATE TABLE IF NOT EXISTS capycraft_account_preferences (
    clerk_user_id TEXT PRIMARY KEY REFERENCES capycraft_accounts(clerk_user_id),
    profile TEXT NOT NULL DEFAULT 'clerk' CHECK (profile IN ('clerk', 'minecraft')),
    global_enabled INTEGER NOT NULL DEFAULT 0 CHECK (global_enabled IN (0, 1)),
    global_hidden TEXT
  ) STRICT`);
  database.exec(`
    CREATE TABLE IF NOT EXISTS minecraft_instance_preferences (
      clerk_user_id TEXT NOT NULL REFERENCES capycraft_accounts(clerk_user_id),
      uuid TEXT NOT NULL, server TEXT NOT NULL, hidden TEXT NOT NULL,
      PRIMARY KEY (clerk_user_id, uuid, server)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS minecraft_identity_choices (
      clerk_user_id TEXT PRIMARY KEY REFERENCES capycraft_accounts(clerk_user_id),
      profile_uuid TEXT, showcase_uuid TEXT
    ) STRICT;
  `);
  const instanceSettings = database.prepare(`
    SELECT uuid, hidden FROM minecraft_instance_preferences WHERE clerk_user_id = ?
    UNION ALL
    SELECT l.uuid, p.hidden FROM minecraft_account_links l
    JOIN minecraft_player_privacy p USING (server, uuid)
    WHERE l.clerk_user_id = ? AND NOT EXISTS (
      SELECT 1 FROM minecraft_instance_preferences i
      WHERE i.clerk_user_id = l.clerk_user_id AND i.uuid = l.uuid AND i.server = l.server
    )`);
  const tableExists = (name: string) => database.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
  if (!tableExists('capycraft_global_privacy')) {
    database.exec('BEGIN IMMEDIATE');
    try {
      if (!tableExists('capycraft_global_privacy')) {
        database.exec(`CREATE TABLE capycraft_global_privacy (
          clerk_user_id TEXT PRIMARY KEY REFERENCES capycraft_accounts(clerk_user_id),
          enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)), hidden TEXT
        ) STRICT`);
        database.exec(`INSERT INTO capycraft_global_privacy
          SELECT clerk_user_id, global_enabled, global_hidden FROM capycraft_account_preferences
          WHERE global_enabled = 1 OR global_hidden IS NOT NULL`);
        if (tableExists('minecraft_identity_privacy')) {
          const users = database.prepare('SELECT DISTINCT clerk_user_id FROM minecraft_identity_privacy').all();
          const identities = database.prepare(`SELECT DISTINCT l.uuid, COALESCE(g.enabled, p.global_enabled, 0) AS enabled,
            CASE WHEN g.enabled IS NULL THEN p.global_hidden ELSE g.hidden END AS hidden
            FROM minecraft_account_links l LEFT JOIN minecraft_identity_privacy g USING (clerk_user_id, uuid)
            LEFT JOIN capycraft_account_preferences p USING (clerk_user_id) WHERE l.clerk_user_id = ?`);
          const migrate = database.prepare(`INSERT INTO capycraft_global_privacy VALUES (?, ?, ?)
            ON CONFLICT(clerk_user_id) DO UPDATE SET enabled = excluded.enabled, hidden = excluded.hidden`);
          for (const { clerk_user_id } of users) {
            const rows = identities.all(clerk_user_id);
            if (!rows.length) continue;
            const enabled = rows.some(row => row.enabled === 1);
            const active = new Set(rows.filter(row => row.enabled === 1).map(row => row.uuid));
            const saved = enabled
              ? [...rows.filter(row => active.has(row.uuid)),
                ...instanceSettings.all(clerk_user_id, clerk_user_id).filter(row => !active.has(row.uuid))]
              : rows;
            const hidden = new Set(saved.flatMap(row => typeof row.hidden === 'string' ? JSON.parse(row.hidden) : []));
            migrate.run(clerk_user_id, Number(enabled), enabled || saved.some(row => typeof row.hidden === 'string')
              ? JSON.stringify(privacyFields.filter(field => hidden.has(field))) : null);
          }
        }
      }
      database.exec('COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  }
  const explicitInstance = database.prepare('SELECT hidden FROM minecraft_instance_preferences WHERE clerk_user_id = ? AND uuid = ? AND server = ?');
  const saveInstance = database.prepare(`INSERT INTO minecraft_instance_preferences VALUES (?, ?, ?, ?)
    ON CONFLICT(clerk_user_id, uuid, server) DO UPDATE SET hidden = excluded.hidden`);
  const getProfile = database.prepare('SELECT profile FROM capycraft_account_preferences WHERE clerk_user_id = ?');
  const getGlobal = database.prepare('SELECT enabled, hidden FROM capycraft_global_privacy WHERE clerk_user_id = ?');
  const saveGlobal = database.prepare(`INSERT INTO capycraft_global_privacy VALUES (?, ?, ?)
    ON CONFLICT(clerk_user_id) DO UPDATE SET enabled = excluded.enabled, hidden = excluded.hidden`);
  const saveProfile = database.prepare(`INSERT INTO capycraft_account_preferences (clerk_user_id, profile)
    VALUES (?, ?) ON CONFLICT(clerk_user_id) DO UPDATE SET profile = excluded.profile`);
  const get = database.prepare(`SELECT COALESCE(i.hidden, p.hidden) AS hidden
    FROM minecraft_account_links l
    LEFT JOIN minecraft_instance_preferences i ON i.clerk_user_id = l.clerk_user_id AND i.uuid = l.uuid AND i.server = l.server
    LEFT JOIN minecraft_player_privacy p ON p.server = l.server AND p.uuid = l.uuid
    WHERE l.server = ? AND l.uuid = ?`);
  const save = database.prepare(`INSERT INTO minecraft_player_privacy VALUES (?, ?, ?)
    ON CONFLICT(server, uuid) DO UPDATE SET hidden = excluded.hidden`);
  const remove = database.prepare('DELETE FROM minecraft_player_privacy WHERE server = ? AND uuid = ?');
  let names: ReturnType<DatabaseSync['prepare']> | undefined;

  function getHidden(server: string, uuid: string): PrivacyField[] {
    const stored = get.get(server, uuid);
    return typeof stored?.hidden === 'string' ? JSON.parse(stored.hidden) : [];
  }

  function hasHidden(server: string, name: string, field?: PrivacyField) {
    // Public player responses are keyed by username. Match all known names of the linked UUID.
    names ??= database.prepare(`WITH target(server, name) AS (SELECT ?, ?)
      SELECT CASE WHEN g.enabled = 1 THEN g.hidden
        ELSE COALESCE(i.hidden, p.hidden) END AS hidden FROM target t
      JOIN minecraft_account_links l ON l.server = t.server
      LEFT JOIN minecraft_player_privacy p ON p.server = l.server AND p.uuid = l.uuid
      LEFT JOIN capycraft_global_privacy g ON g.clerk_user_id = l.clerk_user_id
      LEFT JOIN minecraft_instance_preferences i ON i.clerk_user_id = l.clerk_user_id AND i.uuid = l.uuid AND i.server = l.server
      WHERE (g.enabled = 1 OR COALESCE(i.hidden, p.hidden) IS NOT NULL) AND (
        l.name = t.name COLLATE NOCASE
        OR EXISTS(SELECT 1 FROM webcraft_roster r WHERE r.server = l.server AND r.uuid = l.uuid AND r.name = t.name COLLATE NOCASE)
        OR EXISTS(SELECT 1 FROM server_players r WHERE r.server = l.server AND r.uuid = l.uuid AND r.name = t.name COLLATE NOCASE)
        OR EXISTS(SELECT 1 FROM player_stats r WHERE r.server = l.server AND r.uuid = l.uuid AND r.name = t.name COLLATE NOCASE)
        OR EXISTS(SELECT 1 FROM players r WHERE r.uuid = l.uuid AND r.name = t.name COLLATE NOCASE))`);
    const matches = names.all(server, name);
    return matches.some(row => {
      if (typeof row.hidden !== 'string') return false;
      const hidden = JSON.parse(row.hidden) as PrivacyField[];
      return field ? hidden.includes(field) : hidden.length > 0;
    });
  }

  return {
    getHidden, hasHidden,
    instanceRestrictions(userId: string): PrivacyField[] {
      const saved = new Set(instanceSettings.all(userId, userId).flatMap(row => JSON.parse(String(row.hidden))));
      return privacyFields.filter(field => saved.has(field));
    },
    forInstance(userId: string, uuid: string, server: string, recognized: boolean): PrivacyField[] {
      const saved = explicitInstance.get(userId, uuid, server)?.hidden;
      return typeof saved === 'string' ? JSON.parse(saved) : recognized ? getHidden(server, uuid) : [];
    },
    setInstance(userId: string, uuid: string, server: string, hidden: readonly PrivacyField[]) {
      saveInstance.run(userId, uuid, server, JSON.stringify(hidden));
    },
    hasGlobalSettings(userId: string) {
      return typeof getGlobal.get(userId)?.hidden === 'string';
    },
    preferences(userId: string) {
      const global = getGlobal.get(userId);
      return {
        profile: getProfile.get(userId)?.profile === 'minecraft' ? 'minecraft' as const : 'clerk' as const,
        globalPrivacy: { enabled: global?.enabled === 1,
          hidden: JSON.parse(String(global?.hidden ?? '[]')) as PrivacyField[] },
      };
    },
    setGlobal(userId: string, enabled: boolean, hidden: readonly PrivacyField[]) {
      saveGlobal.run(userId, Number(enabled), JSON.stringify(hidden));
    },
    setProfile(userId: string, profile: 'clerk' | 'minecraft') {
      saveProfile.run(userId, profile);
    },
    setHidden(server: string, uuid: string, hidden: readonly PrivacyField[]) {
      if (hidden.length) save.run(server, uuid, JSON.stringify(hidden));
      else remove.run(server, uuid);
    },
  };
}
