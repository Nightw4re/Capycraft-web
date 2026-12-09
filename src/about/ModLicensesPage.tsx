import { useEffect, useState } from 'react';
import { usePreferences } from '../PreferencesProvider';
import { modLicensesPath, type ModLicenseGroup } from './modLicenses.mts';
import { LocalizationCredits } from './LocalizationCredits';

export function ModLicensesPage() {
  const { aboutText } = usePreferences();
  const [groups, setGroups] = useState<ModLicenseGroup[]>([]);
  useEffect(() => {
    const request = new AbortController();
    void fetch(modLicensesPath, { signal: request.signal })
      .then(async response => {
        if (!response.ok) return;
        const { servers } = await response.json();
        if (!request.signal.aborted && Array.isArray(servers)) setGroups(servers);
      })
      .catch(() => undefined);
    return () => request.abort();
  }, []);

  return <article aria-labelledby="about-page-title" className="mod-licenses">
    {groups.filter(group => group.mods.length).map(group => <section key={group.server}>
      <h2>{group.name}</h2>
      <ul className="mod-license-list">
        {group.mods.map(mod => <li key={mod.id}>
          <div><strong>{mod.name}</strong> <span>{mod.version}</span></div>
          <span>{mod.licenses.join(' · ') || aboutText.licenseUnavailable}
            {mod.licenses.length > 0 && (mod.status === 'ambiguous' || mod.status === 'conflicting')
              ? ` (${aboutText.licenseUnclear})` : ''}</span>
        </li>)}
      </ul>
    </section>)}
    <LocalizationCredits />
  </article>;
}
