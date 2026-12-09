import { createContext, useContext } from 'react';

export type AccountAuth = {
  status: 'unconfigured' | 'initializing' | 'ready';
  signedIn: boolean;
  accountName?: string;
  avatarUrl?: string;
  /** Username of the connected Discord account, if any */
  discordUsername?: string;
  sessionId?: string;
  getToken?: () => Promise<string | null>;
  manageAccount?: { label: string; open: () => void };
  busy: boolean;
  error: 'signInFailed' | 'signOutFailed' | null;
  hideAgeDialog?: boolean;
  requestSignIn: () => void;
  signInWithAgeDeclaration?: () => void;
  resetAgePreference?: () => void;
  signOut: () => Promise<boolean>;
};

const unavailable = async () => false;
export const accountAuthContext = createContext<AccountAuth>({
  status: 'unconfigured', signedIn: false, busy: false, error: null,
  requestSignIn: () => {}, signOut: unavailable,
});

export const useAccountAuth = () => useContext(accountAuthContext);
