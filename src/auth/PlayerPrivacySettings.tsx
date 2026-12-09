import { useState, type FormEvent } from 'react';
import { usePreferences } from '../PreferencesProvider';
import { accountPath, type MinecraftLink } from './account.mts';
import { privacyFields, type PrivacyField } from './playerPrivacy.mts';

const en = {
  title: 'Hide from public profiles',
  explanation: 'Hiding any of these details excludes you from both leaderboards on this server.',
  lastSeen: 'Last seen', equipment: 'Equipment', inventory: 'Inventory', quests: 'Quests', achievements: 'Advancements',
  save: 'Save privacy settings', saved: 'Privacy settings saved.', failure: 'Could not save your privacy settings. Try again.',
};
const cs = {
  title: 'Skrýt z veřejného profilu',
  explanation: 'Pokud skryjete kterýkoli z těchto údajů, na tomto serveru se nezobrazíte v žádném žebříčku.',
  lastSeen: 'Naposledy online', equipment: 'Výbava', inventory: 'Inventář', quests: 'Úkoly', achievements: 'Pokroky',
  save: 'Uložit nastavení soukromí', saved: 'Nastavení soukromí bylo uloženo.', failure: 'Nastavení se nepodařilo uložit. Zkuste to znovu.',
};

export function PlayerPrivacySettings({ link, getToken }: {
  link: MinecraftLink;
  getToken: () => Promise<string | null>;
}) {
  const { language } = usePreferences();
  const text = language === 'cs' ? cs : en;
  const [hidden, setHidden] = useState<PrivacyField[]>(link.hidden ?? []);
  const [saved, setSaved] = useState(link.hidden ?? []);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<'saved' | 'failure'>();
  const changed = privacyFields.some(field => hidden.includes(field) !== saved.includes(field));

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!changed || busy) return;
    setBusy(true);
    setMessage(undefined);
    try {
      const token = await getToken();
      if (!token) throw new Error('Missing session');
      const response = await fetch(accountPath, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ server: link.server, hidden }),
      });
      if (!response.ok) throw new Error('Privacy update failed');
      setSaved(hidden);
      setMessage('saved');
    } catch {
      setMessage('failure');
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={save} className="minecraft-privacy-form">
    <fieldset disabled={busy}>
      <legend>{text.title}</legend>
      <p>{text.explanation}</p>
      {privacyFields.map(field => <label key={field}>
        <input type="checkbox" checked={hidden.includes(field)} onChange={event => {
          const checked = event.target.checked;
          setHidden(current => checked ? [...current, field] : current.filter(value => value !== field));
          setMessage(undefined);
        }} />
        {text[field]}
      </label>)}
      <button type="submit" className="minecraft-account-action" disabled={!changed || busy}>{text.save}</button>
      {message && <p role="status">{text[message]}</p>}
    </fieldset>
  </form>;
}
