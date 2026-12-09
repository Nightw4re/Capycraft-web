import { useCallback, useEffect, useId, useState } from 'react';
import { accountPath } from '../auth/account.mts';
import { MinecraftAccountDialog, minecraftAccountTitle } from '../auth/MinecraftAccountDialog';
import { useAccountAuth } from '../auth/accountAuth';
import { signInAgeText } from '../auth/SignInAgeDialog';
import { usePreferences } from '../PreferencesProvider';
import { refreshSupporters, YuzuIcon } from '../layout/YuzuBadge';
import { useHeaderDisclosure } from './useHeaderDisclosure';

function AccountAvatar({ name, src }: { name?: string; src?: string }) {
  const [failed, setFailed] = useState(false);
  const initials = name?.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join('').toUpperCase();
  return <span className="header-account-avatar" aria-hidden="true">
    {src && !failed ? <img src={src} alt="" width={24} height={24} referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      : initials || <span className="header-sign-in-icon"><span /></span>}
  </span>;
}

type SupporterState = { yuzu: boolean; showInThanks: boolean };

/** Yuzu Club status for the signed-in account, from GET /api/account. */
function useSupporterStatus(sessionId: string | undefined, getToken: (() => Promise<string | null>) | undefined) {
  const [state, setState] = useState<SupporterState>();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setState(undefined);
    if (!sessionId || !getToken) return;
    const abort = new AbortController();
    void (async () => {
      const token = await getToken().catch(() => null);
      if (!token || abort.signal.aborted) return;
      const response = await fetch(accountPath, { headers: { Authorization: `Bearer ${token}` }, signal: abort.signal }).catch(() => null);
      const data = response?.ok ? await response.json().catch(() => null) : null;
      if (!abort.signal.aborted && typeof data?.yuzu === 'boolean') {
        setState({ yuzu: data.yuzu, showInThanks: data.showInThanks === true });
      }
    })();
    return () => abort.abort();
  }, [sessionId, getToken]);

  const setShowInThanks = useCallback(async (show: boolean) => {
    if (!getToken) return;
    setSaving(true);
    setFailed(false);
    try {
      const token = await getToken();
      const response = token && await fetch(accountPath, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ showInThanks: show }),
      });
      const data = response && response.ok ? await response.json() : null;
      if (typeof data?.yuzu !== 'boolean') throw new Error('update failed');
      setState({ yuzu: data.yuzu, showInThanks: data.showInThanks === true });
      refreshSupporters();
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }, [getToken]);

  return { state, saving, failed, setShowInThanks };
}

export function HeaderSignIn() {
  const id = useId();
  const { text, language } = usePreferences();
  const [dialogSession, setDialogSession] = useState<string>();
  const auth = useAccountAuth();
  const supporter = useSupporterStatus(auth.signedIn ? auth.sessionId : undefined, auth.getToken);
  const yuzu = auth.signedIn && supporter.state?.yuzu === true;
  const { open, setOpen, root, trigger, closeAndFocus, onBlur, onKeyDown } = useHeaderDisclosure();
  const loading = auth.busy || auth.status === 'initializing';
  const canSignIn = auth.status === 'ready' && !auth.signedIn;
  const remembered = canSignIn && auth.hideAgeDialog;
  const ageText = signInAgeText(language);
  const signInLabel = remembered ? ageText.signIn : text.signIn;
  const accountName = auth.accountName || text.signIn;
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
        aria-label={canSignIn ? signInLabel : undefined}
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
            <AccountAvatar key={auth.avatarUrl} name={auth.accountName} src={auth.avatarUrl} />
            {yuzu && <YuzuIcon className="yuzu-avatar-badge" />}
          </span>
          : <span className="header-sign-in-icon" aria-hidden="true"><span /></span>}
        <span className="header-sign-in-label">{auth.signedIn ? accountName : signInLabel}</span>
      </button>
      {remembered && <button type="button" className="header-age-reset" title={ageText.reset} aria-label={ageText.reset}
        onClick={() => { auth.resetAgePreference?.(); trigger.current?.focus(); }}>↺</button>}
      {open && (auth.signedIn ? (
        <div className="header-sign-in-hint header-popup header-account-menu" id={id}>
          <p className="header-account-name">{accountName}</p>
          {yuzu && <p className="header-account-yuzu"><YuzuIcon />{text.yuzuMember}</p>}
          {supporter.failed && <p className="header-account-error" role="status">{text.thanksUpdateFailed}</p>}
          {auth.error && <p className="header-account-error" role="status">{hint}</p>}
          <div className="header-account-actions">
            {auth.manageAccount && <button type="button" className="header-sign-out" onClick={() => {
              closeAndFocus();
              auth.manageAccount?.open();
            }}>{auth.manageAccount.label}</button>}
            {auth.sessionId && <button type="button" className="header-sign-out" onClick={() => {
              closeAndFocus();
              setDialogSession(auth.sessionId);
            }}>{minecraftAccountTitle(language)}</button>}
            {yuzu && <button type="button" className="header-sign-out" disabled={supporter.saving}
              aria-pressed={supporter.state?.showInThanks}
              onClick={() => void supporter.setShowInThanks(!supporter.state?.showInThanks)}>
              {supporter.state?.showInThanks ? text.thanksHide : text.thanksShow}
            </button>}
            {auth.hideAgeDialog && <button type="button" className="header-sign-out" onClick={() => {
              auth.resetAgePreference?.();
              closeAndFocus();
            }}>{ageText.reset}</button>}
            <button type="button" className="header-sign-out" onClick={onSignOut}>{text.signOut}</button>
          </div>
        </div>
      ) : (
        <p className="header-sign-in-hint header-popup" id={id} role="status">{hint}</p>
      ))}
      {auth.signedIn && auth.sessionId && auth.getToken && dialogSession === auth.sessionId && (
        <MinecraftAccountDialog key={auth.sessionId} getToken={auth.getToken} close={() => setDialogSession(undefined)} />
      )}
    </div>
  );
}
