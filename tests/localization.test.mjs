import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runnerImport } from 'vite';

const fantasy = ['tlh'];
const localeCodes = ['cs', 'de', 'en', 'es', 'fr', 'lv', 'tlh', 'uk', 'ja'];

const stubNonCode = {
  name: 'localization-test-assets',
  enforce: 'pre',
  resolveId(id) {
    if (/\.(css|png)$/.test(id)) return '\0localization-asset';
  },
  load(id) {
    if (id === '\0localization-asset') return 'export default "";';
  },
};

async function load(path) {
  return (await runnerImport(path, { configFile: false, plugins: [stubNonCode] })).module;
}

function assertMessageShape(base, actual, path) {
  assert.equal(typeof actual, typeof base, path);
  if (typeof base === 'string') {
    assert.ok(actual.trim(), path);
  } else if (typeof base === 'function') {
    assert.equal(actual.length, base.length, path);
  } else {
    assert.deepEqual(Object.keys(actual).sort(), Object.keys(base).sort(), path);
    for (const key of Object.keys(base)) assertMessageShape(base[key], actual[key], path + '.' + key);
  }
}

test('all nine language choices match the live nested message contract', async () => {
  const { defaultPreferences, isLanguage, languageOptions, standardLanguage, translations } =
    await load('./src/preferences.ts');
  assert.equal(defaultPreferences.language, 'en');
  assert.deepEqual(languageOptions.map(option => option.value), localeCodes);
  assert.deepEqual(Object.keys(translations).sort(), [...localeCodes].sort());
  for (const language of localeCodes) {
    assert.ok(isLanguage(language));
    const messages = translations[language];
    assertMessageShape(translations.en, messages, language);
    const pagination = messages.itemPage('34', '56');
    assert.match(pagination, /34/);
    assert.match(pagination, /56/);
    assert.match(messages.playerInventorySlot(48), /48/);
    assert.match(messages.copyServerAddress('XyZ_1'), /XyZ_1/);
    assert.equal(standardLanguage(language), fantasy.includes(language) ? 'en' : language);
  }
  assert.equal(isLanguage('unknown'), false);
  assert.equal(isLanguage('qya'), false);
  assert.equal(isLanguage('sjn'), false);
  assert.equal(languageOptions.find(option => option.value === 'lv').flag, 'lv');
  const klingon = languageOptions.find(option => option.value === 'tlh');
  assert.equal(klingon.flag, 'tlh');
  assert.equal(klingon.label, 'tlhIngan Hol / Klingon');
  assert.equal(translations.tlh.signInFailed, translations.en.signInFailed);
});

test('Latvian and Klingon use the supplied facts and Clerk uses its English fallback', async () => {
  const { homeHighlightFacts, homeHighlightFactCopy } = await load('./src/layout/homeHighlightFacts.ts');
  const { default: lvFacts } = await load('./src/locales/lv-facts.ts');
  const { default: tlhFacts } = await load('./src/locales/tlh-facts.ts');
  const { clerkLocalization } = await load('./src/auth/AccountAuthProvider.tsx');
  assert.deepEqual(homeHighlightFacts.map(fact => fact.id).sort(), Object.keys(lvFacts).sort());
  assert.deepEqual(homeHighlightFacts.map(fact => fact.id).sort(), Object.keys(tlhFacts).sort());
  for (const fact of homeHighlightFacts) {
    assert.deepEqual(homeHighlightFactCopy(fact, 'lv'), lvFacts[fact.id]);
    assert.deepEqual(homeHighlightFactCopy(fact, 'tlh'), tlhFacts[fact.id]);
  }
  for (const locale of localeCodes) {
    const localization = clerkLocalization(locale);
    assert.ok(localization.userButton?.action__manageAccount, locale);
    assert.equal(localization === clerkLocalization('en'), ['en', 'lv', ...fantasy].includes(locale), locale);
  }
});

test('the yuzu bath fact joins the rotation with a distinct translation in every supported language', async () => {
  const { homeHighlightFacts, homeHighlightFactCopy } = await load('./src/layout/homeHighlightFacts.ts');
  const yuzuBath = homeHighlightFacts.at(-1);
  assert.equal(yuzuBath.id, 'yuzu-bath');
  assert.deepEqual(homeHighlightFacts.slice(0, -1).map(fact => fact.id),
    ['largest-rodent', 'swimming', 'herds', 'growing-teeth', 'digestion', 'wombat', 'blink']);
  const localized = localeCodes.map(locale => {
    const copy = homeHighlightFactCopy(yuzuBath, locale);
    assert.ok(copy?.title.trim(), locale);
    assert.ok(copy?.body.trim(), locale);
    return copy;
  });
  assert.equal(new Set(localized.map(({ title }) => title)).size, localeCodes.length);
  assert.equal(new Set(localized.map(({ body }) => body)).size, localeCodes.length);
});
