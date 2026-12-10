import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { accountRequest, type Account } from '../auth/account.mts';
import { MinecraftAccountDialog } from '../auth/MinecraftAccountDialog';
import { useAccountAuth } from '../auth/accountAuth';
import { signInAgeText } from '../auth/SignInAgeDialog';
import { AccountIcon } from '../auth/AccountIcon';
import { ProfileAvatar } from '../auth/ProfileAvatar';
import { siteUpdates } from '../locales/siteUpdates';
import { usePreferences } from '../PreferencesProvider';
import { YuzuIcon } from '../layout/YuzuBadge';
import { useHeaderDisclosure } from './useHeaderDisclosure';

function useCapycraftAccount(sessionId: string | undefined, getToken: (() => Promise<string | null>) | undefined) {
  const [state, setState] = useState<{ sessionId: string; account?: Account; loadedAt?: number; error?: 'signIn' | 'loadUnavailable' }>();
  const [loadAttempt, setLoadAttempt] = useState(0);
  const updated = useRef(0);

  useEffect(() => {
    if (!sessionId || !getToken) return;
    const abort = new AbortController();
    const revision = updated.current;
    const isCurrent = () => !abort.signal.aborted && revision === updated.current;
    void (async () => {
      try {
        const response = await accountRequest(getToken, abort.signal);
        const account: Account | undefined = response.ok ? await response.json() : undefined;
        if (isCurrent()) setState({ sessionId, account, loadedAt: account ? Date.now() : undefined,
          error: account ? undefined : response.status === 401 ? 'signIn' : 'loadUnavailable' });
      } catch {
        if (isCurrent()) setState({ sessionId, error: 'loadUnavailable' });
      }
    })();
    return () => abort.abort();
  }, [sessionId, getToken, loadAttempt]);

  return {
    current: state?.sessionId === sessionId ? state : undefined,
    update(change: (account: Account) => Account) {
      updated.current++;
      setState(current => current?.sessionId === sessionId && current?.account
        ? { ...current, account: change(current.account) } : current);
    },
    retry() {
      setState(current => current?.account ? current : undefined);
      setLoadAttempt(value => value + 1);
    },
  };
}

export function HeaderSignIn() {
  const id = useId();
  const { text, language } = usePreferences();
  const [dialogSession, setDialogSession] = useState<string>();
  const auth = useAccountAuth();
  const copy = siteUpdates(language);
  const profile = useCapycraftAccount(auth.signedIn ? auth.sessionId : undefined, auth.getToken);
  const account = profile.current?.account;
  const yuzu = auth.signedIn && (account?.yuzu === true || auth.demoYuzuMember === true);
  const { open, setOpen, root, trigger, closeAndFocus, onBlur, onKeyDown } = useHeaderDisclosure();
  const loading = auth.busy || auth.status === 'initializing';
  const canSignIn = auth.status === 'ready' && !auth.signedIn;
  const remembered = canSignIn && auth.hideAgeDialog;
  const ageText = signInAgeText(language);
  const signInLabel = remembered ? ageText.signIn : text.signIn;
  const minecraftName = account?.profile === 'minecraft' ? account.minecraftName : undefined;
  const accountName = minecraftName || auth.accountName || copy.manageCapycraft;
  const avatar: ReactNode = <ProfileAvatar minecraft={!!minecraftName} name={minecraftName ?? auth.accountName ?? ''}
    src={auth.avatarUrl} loading="eager" />;
  const errors = {
    signInFailed: text.signInFailed,
    signOutFailed: text.signOutFailed,
  };
  const hint = auth.error ? errors[auth.error] : auth.status === 'unconfigured' ? text.signInNotConfigured : text.signInUnavailable;

  useEffect(() => {
    if (auth.error) setOpen(true);
  }, [auth.error, setOpen]);

  function onActivate() {
    if (loading) return;
    if (!canSignIn) {
      setOpen(!open);
      return;
    }

    setOpen(false);
    if (remembered) auth.signInWithAgeDeclaration?.();
    else auth.requestSignIn();
  }

  async function onSignOut() {
    closeAndFocus();
    if (!await auth.signOut()) setOpen(true);
  }

  return (
    <div className="header-sign-in" data-age-declaration={remembered || undefined} ref={root} onBlur={onBlur} onKeyDown={onKeyDown}>
      <button
        className="header-sign-in-trigger"
        type="button"
        ref={trigger}
        aria-label={auth.signedIn ? accountName : canSignIn ? signInLabel : undefined}
        aria-haspopup={canSignIn ? 'dialog' : undefined}
        aria-expanded={!canSignIn || open ? open : undefined}
        aria-controls={open ? id : undefined}
        aria-describedby={open && !auth.signedIn ? id : undefined}
        aria-disabled={loading}
        aria-busy={loading}
        onClick={onActivate}
      >
        {auth.signedIn
          ? <span className="header-account-avatar-wrap">
            {avatar}
            {yuzu && <YuzuIcon className="yuzu-avatar-badge" />}
          </span>
          : <span className="header-sign-in-icon" aria-hidden="true"><span /></span>}
        {auth.signedIn ? <span className="header-picker-arrow" aria-hidden="true" />
          : <span className="header-sign-in-label">{signInLabel}</span>}
      </button>
      {remembered && <button type="button" className="header-age-reset" title={ageText.reset} aria-label={ageText.reset}
        onClick={() => { auth.resetAgePreference?.(); trigger.current?.focus(); }}>↺</button>}
      {open && (auth.signedIn ? (
        <div className="header-sign-in-hint header-popup header-account-menu" id={id}>
          <div className="header-account-profile">{avatar}<strong>{accountName}</strong></div>
          {yuzu && <p className="header-account-yuzu"><YuzuIcon />{text.yuzuMember}</p>}
          {auth.error && <p className="header-account-error" role="status">{hint}</p>}
          <div className="header-account-actions">
            {auth.manageAccount && <button type="button" className="header-sign-out" onClick={() => {
              closeAndFocus();
              auth.manageAccount?.open();
            }}><AccountIcon name="clerk" />{copy.manageClerk}</button>}
            {auth.sessionId && <button type="button" className="header-sign-out" onClick={() => {
              closeAndFocus();
              if (profile.current?.loadedAt && Date.now() - profile.current.loadedAt >= 60_000) profile.retry();
              setDialogSession(auth.sessionId);
            }}><AccountIcon name="capycraft" />{copy.manageCapycraft}</button>}
            <button type="button" className="header-sign-out" onClick={onSignOut}><AccountIcon name="logout" />{text.signOut}</button>
          </div>
        </div>
      ) : (
        <p className="header-sign-in-hint header-popup" id={id} role="status">{hint}</p>
      ))}
      {auth.signedIn && auth.sessionId && auth.getToken && dialogSession === auth.sessionId && (
        <MinecraftAccountDialog key={auth.sessionId} getToken={auth.getToken} close={() => setDialogSession(undefined)}
          account={account} onUpdate={profile.update} loadError={profile.current?.error} reload={profile.retry} />
      )}
    </div>
  );
}
