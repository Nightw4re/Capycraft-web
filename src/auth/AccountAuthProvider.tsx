import { ClerkProvider, useAuth, useClerk, useUser } from '@clerk/react';
import { csCZ, deDE, enUS, esES, frFR, jaJP, ukUA } from '@clerk/localizations';
import { usePreferences } from '../PreferencesProvider';
import { standardLanguage, type Language } from '../preferences';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { accountAuthContext, type AccountAuth } from './accountAuth';
import { SignInAgeDialog } from './SignInAgeDialog';
import { clerkProfileName } from './account.mts';
import { mockPlayers } from '../devPlayerDemo';
import { hidesSignInAgeDialog, markPendingSignIn, setSignInAgePreference, signInAgePreferenceKey } from './signInAgePreference.mts';

const localizations = { cs: csCZ, de: deDE, en: enUS, es: esES, fr: frFR, ja: jaJP, uk: ukUA };
export function clerkLocalization(language: Language) {
  const locale = standardLanguage(language);
  return locale === 'lv' ? enUS : localizations[locale];
}
const appearance = {
  variables: {
    borderRadius: '0px',
    fontFamily: 'var(--font-body)',
    fontSize: 'clamp(0.875rem, 2vw, 1rem)',
    fontWeight: { medium: 600 },
    colorBackground: '#000',
    colorForeground: '#fff',
    colorMutedForeground: 'var(--muted-text-color)',
    colorPrimary: 'var(--panel-accent)',
    colorPrimaryForeground: '#000',
  },
};

export function AccountAuthProvider({ publishableKey, children }: { publishableKey?: string; children: ReactNode }) {
  const key = publishableKey?.trim();
  return key ? <ConfiguredClerk publishableKey={key}>{children}</ConfiguredClerk> : children;
}

function ConfiguredClerk({ publishableKey, children }: { publishableKey: string; children: ReactNode }) {
  const { language } = usePreferences();
  return (
    <ClerkProvider publishableKey={publishableKey} localization={clerkLocalization(language)} appearance={appearance} telemetry={{ disabled: true }}>
      <ClerkAccount>{children}</ClerkAccount>
    </ClerkProvider>
  );
}

function ClerkAccount({ children }: { children: ReactNode }) {
  const clerk = useClerk();
  const { sessionId, getToken } = useAuth();
  const { isLoaded, isSignedIn, user } = useUser();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AccountAuth['error']>(null);
  const [hideAgeDialog, setHideAgeDialog] = useState(hidesSignInAgeDialog);
  const [showAgeDialog, setShowAgeDialog] = useState(false);
  const awaitingDeclaration = useRef(false);
  const canSignIn = isLoaded && isSignedIn === false && !busy;
  const discord = user?.externalAccounts.find(account => account.provider === 'discord');

  useEffect(() => {
    function syncPreference(event: StorageEvent) {
      if (event.key === null || event.key === signInAgePreferenceKey) setHideAgeDialog(hidesSignInAgeDialog());
    }
    window.addEventListener('storage', syncPreference);
    return () => window.removeEventListener('storage', syncPreference);
  }, []);

  function closeAgeDialog() {
    awaitingDeclaration.current = false;
    setShowAgeDialog(false);
  }

  function rememberAgeDeclaration(remember: boolean) {
    const saved = setSignInAgePreference(remember);
    setHideAgeDialog(hidesSignInAgeDialog());
    return saved;
  }

  function requestSignIn() {
    if (!canSignIn) return;
    setError(null);
    awaitingDeclaration.current = true;
    setShowAgeDialog(true);
  }

  function openDeclaredSignIn() {
    setError(null);
    markPendingSignIn(true);
    try { clerk.openSignIn(); }
    catch {
      markPendingSignIn(false);
      setError('signInFailed');
    }
  }

  return <accountAuthContext.Provider value={{
    status: isLoaded ? 'ready' : 'initializing',
    signedIn: isSignedIn === true,
    sessionId: sessionId ?? undefined,
    getToken,
    manageAccount: isSignedIn ? {
      open: () => clerk.openUserProfile(),
    } : undefined,
    accountName: clerkProfileName(user?.fullName || user?.username || discord?.username) || undefined,
    avatarUrl: user?.hasImage ? user.imageUrl : discord?.imageUrl,
    discordUsername: discord?.username || undefined,
    demoYuzuMember: mockPlayers && isSignedIn === true
      && (user?.username?.toLowerCase() === '.nightware' || discord?.username?.toLowerCase() === '.nightware'),
    busy,
    error,
    hideAgeDialog,
    rememberAgeDeclaration,
    requestSignIn,
    signInWithAgeDeclaration() {
      if (!canSignIn) return;
      if (hideAgeDialog && hidesSignInAgeDialog()) openDeclaredSignIn();
      else requestSignIn();
    },
    resetAgePreference() {
      rememberAgeDeclaration(false);
    },
    async signOut() {
      setError(null);
      setBusy(true);
      markPendingSignIn(false);
      try {
        await clerk.signOut();
        return true;
      } catch {
        setError('signOutFailed');
        return false;
      } finally {
        setBusy(false);
      }
    },
  }}>
    {children}
    {canSignIn && showAgeDialog && <SignInAgeDialog close={closeAgeDialog} confirm={remember => {
      if (!awaitingDeclaration.current) return;
      closeAgeDialog();
      rememberAgeDeclaration(remember);
      openDeclaredSignIn();
    }} />}
  </accountAuthContext.Provider>;
}
