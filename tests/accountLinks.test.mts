import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createAccountApi } from '../server/accounts.mts';
import { createAccountLinks } from '../server/accountLinks.mts';

const original = 'bb019a8e-de4b-4674-a886-70188c2f4c3b';
const recycled = '1f79b823-0381-40a5-9db5-024789411eaf';

test('repairs legacy prefixed links and matches verified canonical names across trusted server rosters', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const { privacy } = createAccountApi(db, new Map());
  const links = createAccountLinks(db, ['atm10', 'evo2', 'future', 'recycled', 'ambiguous']);
  db.exec("INSERT INTO capycraft_accounts VALUES ('alice', 0), ('bob', 0)");
  db.prepare("INSERT INTO minecraft_account_links VALUES ('alice', 'atm10', ?, 'Unobtainium Capy Nightware6', 'verified')").run(original);
  const roster = db.prepare('INSERT INTO webcraft_roster VALUES (?, ?, ?, 0)');
  roster.run('atm10', original, 'Nightware6');
  roster.run('evo2', original, 'nightware6');
  roster.run('untrusted', original, 'nightware6');
  roster.run('recycled', recycled, 'nightware6');
  roster.run('ambiguous', recycled, 'nightware6');
  roster.run('ambiguous', original, 'nightware6');
  privacy.setHidden('atm10', original, ['quests']);
  privacy.setProfile('alice', 'minecraft');
  assert.equal(links.canonicalName('atm10', original, 'Rank Nightware6'), 'Nightware6');
  assert.equal(links.canonicalName('evo2', recycled, 'Rank Nightware6'), undefined);
  assert.deepEqual(links.sync(), ['atm10', 'evo2']);
  const owned = db.prepare("SELECT server, uuid, name, attempt_id FROM minecraft_account_links WHERE clerk_user_id = 'alice' ORDER BY server");
  assert.deepEqual(owned.all().map(row => ({ ...row })), [
    { server: 'atm10', uuid: original, name: 'Nightware6', attempt_id: 'verified' },
    { server: 'evo2', uuid: original, name: 'nightware6', attempt_id: '' },
  ]);
  assert.deepEqual(privacy.getHidden('atm10', original), ['quests']);
  assert.equal(privacy.preferences('alice').profile, 'minecraft');
  assert.deepEqual(links.sync(), []);

  roster.run('future', original, 'Nightware6');
  assert.deepEqual(links.sync(), ['future']);
  assert.equal(owned.all().at(-1)?.server, 'future');
});

test('blocks competing owners and recognizes multiple independently verified identities', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  createAccountApi(db, new Map());
  db.exec("INSERT INTO capycraft_accounts VALUES ('alice', 0), ('bob', 0)");
  const save = db.prepare('INSERT INTO minecraft_account_links VALUES (?, ?, ?, ?, ?)');
  save.run('alice', 'atm10', original, 'Example', 'first');
  save.run('bob', 'old', original, 'Example', 'second');
  const roster = db.prepare('INSERT INTO webcraft_roster VALUES (?, ?, ?, 0)');
  roster.run('evo2', original, 'EXAMPLE');
  const links = createAccountLinks(db, ['atm10', 'old', 'evo2']);
  assert.deepEqual(links.sync(), []);
  db.exec("DELETE FROM minecraft_account_links WHERE clerk_user_id = 'bob'");
  save.run('alice', 'old', recycled, 'Different', 'third');
  roster.run('evo2', recycled, 'Different');
  assert.deepEqual(links.sync(), ['evo2', 'evo2']);
  assert.equal(db.prepare("SELECT count(*) AS count FROM minecraft_account_links WHERE server = 'evo2'").get()?.count, 2);
});

test('migration preserves verified receipts, privacy and the selected public identity', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE capycraft_accounts (clerk_user_id TEXT PRIMARY KEY, created_at INTEGER NOT NULL);
    CREATE TABLE minecraft_account_links (
      clerk_user_id TEXT NOT NULL REFERENCES capycraft_accounts(clerk_user_id),
      server TEXT NOT NULL, uuid TEXT NOT NULL, name TEXT NOT NULL, attempt_id TEXT NOT NULL,
      PRIMARY KEY (clerk_user_id, server), UNIQUE (server, uuid)
    );
    CREATE TABLE minecraft_player_privacy (
      server TEXT NOT NULL, uuid TEXT NOT NULL, hidden TEXT NOT NULL, PRIMARY KEY (server, uuid),
      FOREIGN KEY (server, uuid) REFERENCES minecraft_account_links(server, uuid) ON DELETE CASCADE
    );
    CREATE TABLE capycraft_account_preferences (
      clerk_user_id TEXT PRIMARY KEY, profile TEXT, global_enabled INTEGER, global_hidden TEXT
    );
    INSERT INTO capycraft_accounts VALUES ('alice', 0);
    INSERT INTO capycraft_account_preferences VALUES ('alice', 'minecraft', 1, '["quests"]');
  `);
  db.prepare("INSERT INTO minecraft_account_links VALUES ('alice', 'atm10', ?, 'Original', 'receipt')").run(original);
  db.prepare("INSERT INTO minecraft_player_privacy VALUES ('atm10', ?, '[\"inventory\"]')").run(original);
  const { privacy } = createAccountApi(db, new Map());
  assert.equal(db.prepare('SELECT attempt_id FROM minecraft_account_links').get()?.attempt_id, 'receipt');
  assert.equal(db.prepare('SELECT profile_uuid FROM minecraft_identity_choices').get()?.profile_uuid, original);
  assert.deepEqual(privacy.getHidden('atm10', original), ['inventory']);
  assert.deepEqual(privacy.preferences('alice'), { profile: 'minecraft', globalPrivacy: { enabled: true, hidden: ['quests'] } });
  db.prepare("INSERT INTO minecraft_account_links VALUES ('alice', 'atm10', ?, 'Another', 'second')").run(recycled);
  createAccountApi(db, new Map());
  assert.equal(db.prepare('SELECT count(*) AS total FROM minecraft_account_links').get()?.total, 2);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});
