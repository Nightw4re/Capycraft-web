import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkWebcraftTokens, loadInstances, webcraftToken, type Instance } from '../server/instances.mts';

const valid = 'a'.repeat(43);

/** The loader wraps parse errors; match the reason it gives as the cause. */
const because = (pattern: RegExp) => (error: unknown) => pattern.test(String((error as Error).cause));

async function instancesFrom(configs: Record<string, object>) {
  const temp = await mkdtemp(join(tmpdir(), 'capycraft-token-'));
  for (const [alias, config] of Object.entries(configs)) {
    await mkdir(join(temp, alias));
    await writeFile(join(temp, alias, 'server.json'), JSON.stringify(config));
  }
  try {
    return loadInstances(temp);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

test('WEBCRAFT_TOKEN accepts only 43 to 128 URL-safe characters', () => {
  const env = (value: string) => { process.env.CAPYCRAFT_TEST_TOKEN = value; return webcraftToken('CAPYCRAFT_TEST_TOKEN'); };
  try {
    assert.equal(env(valid), valid);
    assert.equal(env(`${'Az09_-'.repeat(21)}xy`), `${'Az09_-'.repeat(21)}xy`);
    assert.equal(env('a'.repeat(128)), 'a'.repeat(128));
    assert.equal(env('a'.repeat(42)), undefined);
    assert.equal(env('a'.repeat(129)), undefined);
    assert.equal(env(`${'a'.repeat(42)}=`), undefined);
    assert.equal(env(`${'a'.repeat(42)}+`), undefined);
    assert.equal(env(` ${valid}`), undefined);
  } finally {
    delete process.env.CAPYCRAFT_TEST_TOKEN;
  }
  assert.equal(webcraftToken(undefined), undefined);
});

test('the token check names problems by variable and never prints values', () => {
  const secret = 'b'.repeat(64);
  const instance = (alias: string, tokenEnv?: string): [string, Instance] => [alias, {
    alias, tabs: [], webcraft: { origin: 'http://127.0.0.1:1', tokenEnv, info: 'public', status: 'internal', directoryTransport: 'http', playerHistory: false },
  }];
  const instances = new Map([
    instance('one', 'TOKEN_ONE'), instance('two', 'TOKEN_TWO'), instance('three', 'TOKEN_THREE'),
    instance('four', 'TOKEN_FOUR'), instance('public'),
  ]);
  const warn = console.warn;
  const logged: string[] = [];
  console.warn = (...args: unknown[]) => { logged.push(args.join(' ')); };
  try {
    const problems = checkWebcraftTokens(instances, { TOKEN_ONE: secret, TOKEN_TWO: secret, TOKEN_THREE: 'short' });
    assert.deepEqual(problems, [
      'two: TOKEN_TWO has the same value as one; give each instance its own token.',
      'three: TOKEN_THREE must be 43 to 128 URL-safe characters (A-Z, a-z, 0-9, - and _).',
      'four: TOKEN_FOUR is not set.',
    ]);
    assert.ok(logged.every(line => !line.includes(secret) && !line.includes('short')));
    assert.deepEqual(checkWebcraftTokens(new Map([instance('one', 'TOKEN_ONE')]), { TOKEN_ONE: secret }), []);
  } finally {
    console.warn = warn;
  }
});

test('account linking uses the instance token and a loopback origin', async () => {
  const base = { webcraftUrl: 'http://127.0.0.1:8765', tokenEnv: 'WEBCRAFT_ALPHA_TOKEN' };
  const linked = await instancesFrom({ alpha: { ...base, accountLinks: true } });
  assert.equal(linked.get('alpha')?.webcraft?.accountLinks, true);
  assert.equal(linked.get('alpha')?.webcraft?.tokenEnv, 'WEBCRAFT_ALPHA_TOKEN');
  assert.equal((await instancesFrom({ alpha: base })).get('alpha')?.webcraft?.accountLinks, false);

  await assert.rejects(instancesFrom({ alpha: { webcraftUrl: 'http://127.0.0.1:8765', accountLinks: true } }), because(/requires tokenEnv/));
  await assert.rejects(instancesFrom({ alpha: { ...base, webcraftUrl: 'http://192.0.2.1:8765', accountLinks: true } }), because(/loopback/));
  await assert.rejects(instancesFrom({ alpha: { ...base, accountLinks: 'yes' } }), because(/true or false/));

  // A configuration from before 1.0.0-beta.1 keeps linking on with the unified token
  const warn = console.warn;
  const logged: string[] = [];
  console.warn = (...args: unknown[]) => { logged.push(args.join(' ')); };
  try {
    const legacy = await instancesFrom({ alpha: { ...base, accountLinkTokenEnv: 'WEBCRAFT_ALPHA_ACCOUNT_LINK_TOKEN' } });
    assert.equal(legacy.get('alpha')?.webcraft?.accountLinks, true);
    assert.ok(!('accountLinkTokenEnv' in (legacy.get('alpha')?.webcraft ?? {})));
    assert.match(logged.join('\n'), /accountLinkTokenEnv is no longer used/);
  } finally {
    console.warn = warn;
  }
});
