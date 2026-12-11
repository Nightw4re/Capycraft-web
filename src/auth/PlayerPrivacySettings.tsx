import { Checkbox } from '../layout/SelectionInput';
import { useState, type FormEvent } from 'react';
import { usePreferences } from '../PreferencesProvider';
import { privacyFields, type PrivacyField } from './playerPrivacy.mts';
import { siteUpdates } from '../locales/siteUpdates';

const en = {
  title: 'Hide from public profiles',
  explanation: 'Hiding advancements or quests removes you from that leaderboard on this server. Other details don’t affect leaderboards.',
  lastSeen: 'Last seen', equipment: 'Equipment', inventory: 'Inventory', quests: 'Quests', achievements: 'Advancements',
  save: 'Save privacy settings', saved: 'Privacy settings saved.', failure: 'Could not save your privacy settings. Try again.',
};
const cs = {
  title: 'Skrýt z veřejného profilu',
  explanation: 'Pokud skryjete pokroky nebo úkoly, na tomto serveru se nezobrazíte v příslušném žebříčku. Ostatní údaje žebříčky neovlivňují.',
  lastSeen: 'Naposledy online', equipment: 'Výbava', inventory: 'Inventář', quests: 'Úkoly', achievements: 'Pokroky',
  save: 'Uložit nastavení soukromí', saved: 'Nastavení soukromí bylo uloženo.', failure: 'Nastavení se nepodařilo uložit. Zkuste to znovu.',
};

export function PlayerPrivacySettings({ initialHidden, saveHidden, global = false, disabled = false, onSavingChange }: {
  initialHidden: PrivacyField[];
  saveHidden: (hidden: PrivacyField[]) => Promise<void>;
  global?: boolean;
  disabled?: boolean;
  onSavingChange?: (saving: boolean) => void;
}) {
  const { language } = usePreferences();
  const text = language === 'cs' ? cs : en;
  const [hidden, setHidden] = useState(initialHidden);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<'saved' | 'failure'>();
  const changed = privacyFields.some(field => hidden.includes(field) !== initialHidden.includes(field));

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!changed || busy) return;
    setBusy(true);
    onSavingChange?.(true);
    setMessage(undefined);
    try {
      await saveHidden(hidden);
      setMessage('saved');
    } catch {
      setMessage('failure');
    } finally {
      setBusy(false);
      onSavingChange?.(false);
    }
  }

  return <form onSubmit={save} className="minecraft-privacy-form">
    <fieldset disabled={busy || disabled}>
      <legend>{text.title}</legend>
      <p>{global ? siteUpdates(language).globalLeaderboard : text.explanation}</p>
      {privacyFields.map(field => <label key={field}>
        <Checkbox checked={hidden.includes(field)} onChange={event => {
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
