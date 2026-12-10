import { useEffect, useState, useSyncExternalStore } from 'react';
import { usePreferences } from '../PreferencesProvider';
import { modLicensesPath, type LicenseDocument, type ModLicense, type ModLicenseGroup } from './modLicenses.mts';
import { LocalizationCredits } from './LocalizationCredits';

const freshness = 60_000;
let cached: ModLicenseGroup[] | undefined;
let tag: string | null = null;
let receivedBody: string;
let checkedAt = 0;
let pending: Promise<void> | undefined;
const listeners = new Set<() => void>();
function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}
const snapshot = () => cached;
const serverSnapshot = () => undefined;

function refreshLicenses() {
  if (pending || Date.now() - checkedAt < freshness) return;
  pending = fetch(modLicensesPath, { signal: AbortSignal.timeout(10_000) })
    .then(async response => {
      if (!response.ok) throw new Error('License snapshot unavailable');
      checkedAt = Date.now();
      const currentTag = response.headers.get('etag');
      if (cached && currentTag && currentTag === tag) return;
      const body = await response.text();
      if (cached && body === receivedBody) return;
      const { servers } = JSON.parse(body);
      if (!Array.isArray(servers)) throw new Error('Invalid license snapshot');
      tag = currentTag;
      receivedBody = body;
      cached = servers;
      for (const notify of listeners) notify();
    })
    .catch(() => {
      if (cached) return;
      cached = [];
      for (const notify of listeners) notify();
    })
    .finally(() => { pending = undefined; });
}

export function ModLicensesPage({ active }: { active: boolean }) {
  const { aboutText } = usePreferences();
  const groups = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  useEffect(() => {
    if (!active) return;
    refreshLicenses();
    window.addEventListener('focus', refreshLicenses);
    const timer = window.setInterval(refreshLicenses, freshness);
    return () => {
      window.removeEventListener('focus', refreshLicenses);
      window.clearInterval(timer);
    };
  }, [active]);

  return <article hidden={!active} aria-labelledby="about-page-title" className="mod-licenses">
    <div className="mod-license-results">
    {!groups && <div className="mod-license-placeholder" aria-hidden="true"><i /><i /><i /></div>}
    {groups && !groups.some(group => group.mods.length || group.previous?.length) && <p>{aboutText.licenseTextUnavailable}</p>}
    {groups?.filter(group => group.mods.length || group.previous?.length).map(group => <section key={group.server}>
      <h2>{group.name}</h2>
      <LicenseList mods={group.mods} />
      {!!group.previous?.length && <details>
        <summary>{aboutText.licensePrevious}</summary>
        <LicenseList mods={group.previous} />
      </details>}
    </section>)}
    </div>
    <LocalizationCredits />
  </article>;
}

function LicenseList({ mods }: { mods: ModLicense[] }) {
  const { aboutText } = usePreferences();
  return <ul className="mod-license-list">
        {mods.map(mod => <li key={`${mod.id}/${mod.version}`}>
          <div><strong>{mod.name}</strong> <span>{mod.version}</span></div>
          <span>{mod.licenses.join(' · ') || aboutText.licenseUnavailable}
            {mod.licenses.length > 0 && (mod.status === 'ambiguous' || mod.status === 'conflicting')
              ? ` (${aboutText.licenseUnclear})` : ''}</span>
          {!!mod.licenses.length && <small>{aboutText.licenseSource} {mod.declarationSources?.join(' · ') || 'WebCraft'}</small>}
          {!mod.documents?.some(doc => doc.scope !== 'assets' && !doc.shared && ['license', 'copying'].includes(doc.kind))
            && <small>{aboutText.licenseTextUnavailable}</small>}
          {mod.documentsIncomplete && <small>{aboutText.licenseIncomplete}</small>}
          {mod.documents?.map(doc => <LicenseText key={doc.entry} doc={doc} />)}
        </li>)}
      </ul>;
}

function LicenseText({ doc }: { doc: LicenseDocument }) {
  const { aboutText } = usePreferences();
  const [expanded, setExpanded] = useState(false);
  return <div className="mod-license-document">
    {doc.mismatch && <small role="note">{aboutText.licenseMismatch} <bdi>{doc.mismatch}</bdi></small>}
    <details onToggle={event => setExpanded(event.currentTarget.open)}>
      <summary><bdi>{doc.entry}</bdi> · {doc.shared ? aboutText.licenseShared
        : doc.scope === 'assets' ? aboutText.licenseAssets : aboutText.licenseJar}</summary>
      {expanded && <pre>{doc.text}</pre>}
    </details>
  </div>;
}
