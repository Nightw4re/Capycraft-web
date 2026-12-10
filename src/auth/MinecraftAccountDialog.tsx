import { useId, useState, type FormEvent } from 'react';
import { usePreferences } from '../PreferencesProvider';
import { ServerPicker } from '../scene/ServerPicker';
import { HeaderPicker } from '../scene/HeaderPicker';
import { useServerDirectory } from '../ServerDirectoryProvider';
import { accountRequest, linkCodePattern, type Account, type MinecraftLink } from './account.mts';
import { PlayerPrivacySettings } from './PlayerPrivacySettings';
import { useAccountAuth } from './accountAuth';
import { AccountIcon } from './AccountIcon';
import { AgeConfirmationSettings } from './SignInAgeDialog';
import { refreshSupporters } from '../layout/YuzuBadge';
import { siteUpdates } from '../locales/siteUpdates';
import { AccountServerTabs } from './AccountServerTabs';
import { ProfileAvatar } from './ProfileAvatar';
import { Checkbox, RadioButton } from '../layout/SelectionInput';
import { SiteDialog } from '../layout/SiteDialog';
import './minecraft-account.css';

const copy = {
  en: {
    loading: 'Loading account settings…', retry: 'Try again',
    loadUnavailable: 'Minecraft account links could not be loaded. Try again.',
    unavailable: 'Minecraft account linking is unavailable. Try again with the same code.',
    webcraftUnavailable: 'The Minecraft server may be offline or unreachable. Try again with the same code.',
    signIn: 'Your session ended. Sign in again to continue.',
    disabled: 'Account linking hasn’t been set up on any Minecraft server yet. The code field will appear once linking is enabled.',
    joinServer: 'Join the Minecraft server to get your link code.',
    server: 'Minecraft server', code: 'Minecraft link code', link: 'Link Minecraft account', linking: 'Linking…',
    instruction: 'Run /webcraft link in game and paste the private code here within five minutes.',
    invalid: 'Enter the 16-character code from Minecraft.',
    expired: 'This code is invalid or has expired. Run /webcraft link for a new code.',
    conflict: 'This Capycraft account is already linked on that server.',
    claimed: 'That Minecraft account is already linked to another Capycraft account on this server.',
    limited: (seconds: number) => `Too many attempts. Try again in ${seconds} s.`,
    linked: 'Minecraft account linked.',
  },
  cs: {
    loading: 'Načítání nastavení účtu…', retry: 'Zkusit znovu',
    loadUnavailable: 'Propojení s Minecraftem se nepodařilo načíst. Zkuste to znovu.',
    unavailable: 'Propojení s Minecraftem je nedostupné. Zkuste to znovu se stejným kódem.',
    webcraftUnavailable: 'Server Minecraftu může být vypnutý nebo nedostupný. Zkuste to znovu se stejným kódem.',
    signIn: 'Platnost přihlášení skončila. Přihlaste se znovu.',
    disabled: 'Propojení účtů zatím není nastavené na žádném serveru Minecraftu. Pole pro kód se zobrazí po zapnutí párování.',
    joinServer: 'Pro získání kódu se připojte k serveru Minecraftu.',
    server: 'Server Minecraft', code: 'Propojovací kód z Minecraftu', link: 'Propojit účet Minecraft', linking: 'Propojuji…',
    instruction: 'Ve hře zadejte příkaz /webcraft link a do pěti minut sem vložte soukromý kód.',
    invalid: 'Zadejte šestnáctiznakový kód z Minecraftu.',
    expired: 'Kód je neplatný nebo vypršel. Nový kód získáte příkazem /webcraft link.',
    conflict: 'Tento účet Capycraft už je na daném serveru propojený.',
    claimed: 'Tento účet Minecraft je na daném serveru už propojený s jiným účtem Capycraft.',
    limited: (seconds: number) => `Příliš mnoho pokusů. Zkuste to znovu za ${seconds} s.`,
    linked: 'Účet Minecraft byl propojen.',
  },
};

export function MinecraftAccountDialog({ close, getToken, account, onUpdate, loadError, reload }: {
  close: () => void; getToken: () => Promise<string | null>; account?: Account;
  onUpdate: (change: (current: Account) => Account) => void; loadError?: 'signIn' | 'loadUnavailable'; reload: () => void;
}) {
  const { language, text: site } = usePreferences();
  const auth = useAccountAuth();
  const { servers } = useServerDirectory();
  const text = language === 'cs' ? copy.cs : copy.en;
  const labels = siteUpdates(language);
  const titleId = useId();
  const sections = [
    { key: 'general', name: labels.general, icon: 'general' },
    { key: 'minecraft', name: labels.minecraftAccounts, icon: 'minecraft' },
    { key: 'linked', name: labels.linkedAccounts, icon: 'minecraft' },
  ] as const;
  const [section, setSection] = useState<'general' | 'minecraft' | 'linked'>('general');
  const [selectedIdentity, setSelectedIdentity] = useState('');
  const [unlink, setUnlink] = useState<string>();
  const [selectedLink, setSelectedLink] = useState('');
  const [selected, setSelected] = useState('');
  const [codeInput, setCodeInput] = useState<{ server: string; value: string }>();
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingGlobalFields, setSavingGlobalFields] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [message, setMessage] = useState<Exclude<keyof typeof text, 'limited'> | number>();
  const available = account?.servers ?? [];
  const server = available.includes(selected) ? selected : available[0];
  const code = codeInput && codeInput.server === server ? codeInput.value : '';
  const fallbackLinks = account?.links ?? [];
  const identities = account?.identities ?? Array.from(new Map(fallbackLinks.map(link => [link.uuid, link])).values(),
    link => ({ uuid: link.uuid, name: link.name, displayEligible: true,
      globalPrivacy: account?.globalPrivacy ?? { enabled: false, hidden: [] },
      instances: fallbackLinks.filter(item => item.uuid === link.uuid)
        .map(item => ({ server: item.server, hidden: item.hidden ?? [], recognized: true })) }));
  const identity = identities.find(item => item.uuid === selectedIdentity) ?? identities[0];
  const instance = identity?.instances.find(item => item.server === selectedLink) ?? identity?.instances[0];
  const global = account?.globalPrivacy ?? { enabled: false, hidden: [] };
  const panelId = titleId + '-server-panel';
  const displayIdentities = identities.filter(item => item.displayEligible);
  const profileUuid = account?.profileUuid ?? displayIdentities.find(item => item.name === account?.minecraftName)?.uuid;
  const showcase = (displayIdentities.find(item => item.uuid === account?.showcaseUuid) ?? displayIdentities[0])?.uuid ?? '';
  const options = (aliases: readonly string[]) => aliases.map(alias => servers.find(entry => entry.alias === alias)
    ?? { alias, name: account?.instanceNames?.[alias], logo: undefined, status: 'unavailable' as const });

  async function savePreference(body: object, method = 'PUT', refresh = false) {
    setSaving(true);
    setSaveError(false);
    try {
      const response = await accountRequest(getToken, undefined, method, body);
      if (!response.ok) throw new Error('Preference update failed');
      const preferences: Partial<Account> = await response.json();
      onUpdate(current => ({ ...current, ...preferences }));
      reload();
      if (refresh) refreshSupporters();
      return true;
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  }

  async function redeem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!server || busy) return;
    const submission = code.trim();
    if (!linkCodePattern.test(submission)) {
      setMessage('invalid');
      return;
    }
    setBusy(true);
    setMessage(undefined);
    try {
      const response = await accountRequest(getToken, undefined, 'POST', { server, code: submission });
      if (response.ok) {
        const link: MinecraftLink = await response.json();
        setSelectedIdentity(link.uuid);
        setSelectedLink(link.server);
        reload();
        refreshSupporters();
        setCodeInput(undefined);
        setMessage('linked');
      } else if (response.status === 401) {
        setMessage('signIn');
      } else if (response.status === 429) {
        setMessage(Number(response.headers.get('Retry-After')) || 60);
      } else {
        const result = await response.json();
        switch (result.error) {
          case 'invalid_code': setMessage('expired'); break;
          case 'already_linked': setMessage('conflict'); break;
          case 'minecraft_account_in_use': setMessage('claimed'); break;
          case 'webcraft_unavailable': setMessage('webcraftUnavailable'); break;
          default: setMessage('unavailable');
        }
      }
    } catch {
      setMessage('unavailable');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
    <SiteDialog className="minecraft-account account-settings" title={labels.manageCapycraft} onClose={close}>
      {!account && <p role="status">{loadError ? text[loadError] : text.loading}</p>}
      {loadError === 'loadUnavailable' && <button className="minecraft-account-action" type="button" onClick={reload}>{text.retry}</button>}
      <div className="account-sections" role="tablist" aria-label={labels.manageCapycraft}>
        {sections.map(({ key, name, icon }, index) => <button key={key} type="button" role="tab"
          id={titleId + key} aria-controls={titleId + '-settings'} aria-selected={section === key}
          className="minecraft-account-action" tabIndex={section === key ? 0 : -1}
          onClick={() => { setSection(key); setSaveError(false); }}
          onKeyDown={event => {
            const targets: Record<string, number> = {
              ArrowLeft: (index + sections.length - 1) % sections.length,
              ArrowRight: (index + 1) % sections.length, Home: 0, End: sections.length - 1,
            };
            const next = targets[event.key];
            if (next === undefined) return;
            event.preventDefault();
            const tab = event.currentTarget.parentElement?.querySelectorAll('button')[next];
            tab?.focus();
            tab?.click();
          }}><AccountIcon name={icon} />{name}</button>)}
      </div>
      <div key={section} className="account-settings-panel" role="tabpanel" id={titleId + '-settings'} aria-labelledby={titleId + section}>
      {section === 'general' ? <section className="account-general" aria-label={labels.general}>
        {account && <fieldset disabled={saving}>
          <legend>{labels.profile}</legend>
          <label><RadioButton name={titleId + '-identity'} checked={account.profile !== 'minecraft' || !profileUuid}
            onChange={() => void savePreference({ profile: 'clerk' }, 'PUT', true)} />
            <ProfileAvatar name={auth.accountName ?? ''} src={auth.avatarUrl} />{labels.clerkProfile}</label>
          {displayIdentities.map(item => <label key={item.uuid}>
            <RadioButton name={titleId + '-identity'} checked={account.profile === 'minecraft' && profileUuid === item.uuid}
              onChange={() => void savePreference({ profile: 'minecraft', uuid: item.uuid }, 'PUT', true)} />
            <ProfileAvatar name={item.name} minecraft />{item.name}
          </label>)}
        </fieldset>}
        {account?.yuzu && <label className="account-switch">
          <Checkbox checked={account.showInThanks === true} disabled={saving}
            onChange={event => void savePreference({ showInThanks: event.target.checked }, 'POST', true)} />{site.thanksShow}
        </label>}
        <AgeConfirmationSettings onNavigate={close} />
      </section> : section === 'minecraft' ? <section aria-label={labels.minecraftAccounts}>
      {identity && <>
        <label className="account-global-privacy">
          <Checkbox checked={global.enabled} disabled={saving || savingGlobalFields}
            onChange={event => void savePreference({ globalPrivacy: { enabled: event.target.checked } })} />
          <span>{labels.globalPrivacy}</span>
        </label>
        {global.enabled ? <PlayerPrivacySettings key="global" global
          initialHidden={global.hidden} disabled={saving} onSavingChange={setSavingGlobalFields} saveHidden={async hidden => {
            if (!(await accountRequest(getToken, undefined, 'PUT', { globalPrivacy: { hidden } })).ok) throw new Error('Privacy update failed');
            onUpdate(current => ({ ...current, globalPrivacy: { enabled: true, hidden } }));
            reload();
          }} /> : <>
          {identities.length > 1 && <div className="account-identity-toolbar">
            <div className="minecraft-account-picker">
              <HeaderPicker label={labels.minecraftAccounts} value={identity.uuid} disabled={saving || savingGlobalFields}
                options={identities.map(({ uuid, name }) => ({ value: uuid, label: name, icon: <ProfileAvatar name={name} minecraft /> }))}
                onChange={setSelectedIdentity} />
            </div>
          </div>}
          {account?.yuzu && displayIdentities.length > 1 && <label>
            {labels.showcaseCharacter}
            <select value={showcase} disabled={saving} onChange={event => void savePreference({ showcaseUuid: event.target.value }, 'PUT', true)}>
              {displayIdentities.map(item => <option key={item.uuid} value={item.uuid}>{item.name}</option>)}
            </select>
          </label>}
          {instance && <>
            <AccountServerTabs servers={options(identity.instances.map(item => item.server))} value={instance.server}
              label={text.server} panelId={panelId} onChange={setSelectedLink} />
            <div id={panelId} role="tabpanel" aria-label={options([instance.server])[0].name ?? instance.server}>
              <p className="account-server-recognition" data-recognized={instance.recognized}>
                <AccountIcon name={instance.recognized ? 'check' : 'clock'} />
                <span>{instance.recognized ? labels.recognized : labels.awaitingRoster}</span>
              </p>
              <PlayerPrivacySettings key={identity.uuid + instance.server} initialHidden={instance.hidden} disabled={saving}
                  saveHidden={async hidden => {
                    if (!(await accountRequest(getToken, undefined, 'PUT', { uuid: identity.uuid, server: instance.server, hidden })).ok) throw new Error('Privacy update failed');
                    reload();
                  }} />
            </div>
          </>}
        </>}
      </>}
      </section> : <section aria-label={labels.linkedAccounts}>
        {!!identities.length && <ul className="linked-minecraft-accounts">
          {identities.map(({ uuid, name }) => <li key={uuid}>
            <ProfileAvatar name={name} minecraft />
            <strong>{name}</strong>
          <button type="button" className="minecraft-account-action" disabled={saving || busy}
            onClick={() => setUnlink(uuid)}>{labels.unlink}</button>
          </li>)}
        </ul>}
      {account && !account.servers.length && (
        <div role="status">
          <p>{text.disabled}</p>
          <p>{text.joinServer}</p>
          <button type="button" className="minecraft-account-action" disabled>{text.link}</button>
        </div>
      )}
      {server && (
        <form onSubmit={redeem}>
          <p>{text.joinServer} {text.instruction}</p>
          <div className="minecraft-account-picker">
            <span>{text.server}</span>
            <ServerPicker label={text.server} value={server} disabled={busy}
              servers={options(available)}
              onChange={alias => {
                if (alias === server) return;
                setSelected(alias);
                setCodeInput(undefined);
                setMessage(undefined);
              }} />
          </div>
          <label>
            {text.code}
            <input value={code} onChange={event => setCodeInput({ server, value: event.target.value })} disabled={busy} required
              autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={24} />
          </label>
          <button className="minecraft-account-action" type="submit" disabled={busy}>{busy ? text.linking : text.link}</button>
        </form>
      )}
      {message !== undefined && (
        <p role="status">{typeof message === 'number' ? text.limited(message) : text[message]}</p>
      )}
      </section>}
      </div>
      {saveError && <p role="status">{labels.saveFailed}</p>}
    </SiteDialog>
    {unlink && <SiteDialog className="minecraft-account" title={labels.confirmUnlink}
      onClose={() => setUnlink(undefined)}>
      <p>{identities.find(item => item.uuid === unlink)?.name}</p>
      <button type="button" className="minecraft-account-action" disabled={saving} onClick={async () => {
        if (await savePreference({ unlink }, 'POST', true)) setUnlink(undefined);
      }}>{labels.unlinkAccount}</button>
      {saveError && <p role="status">{labels.saveFailed}</p>}
    </SiteDialog>}
    </>
  );
}
