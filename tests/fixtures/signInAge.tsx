import { createRoot } from 'react-dom/client';
import { PreferencesProvider } from '../../src/PreferencesProvider';
import { AccountAuthProvider } from '../../src/auth/AccountAuthProvider';
import { prepareClerkEntry } from '../../src/auth/signInAgePreference.mts';
import { useAccountAuth } from '../../src/auth/accountAuth';
import { HeaderSignIn } from '../../src/scene/HeaderSignIn';
import { ServerDirectoryProvider } from '../../src/ServerDirectoryProvider';
import '../../src/scene/header-controls.css';

function AlternativeEntry() {
  const auth = useAccountAuth();
  return <button onClick={auth.requestSignIn}>Request sign-in</button>;
}

prepareClerkEntry();
createRoot(document.querySelector('#root')!).render(<PreferencesProvider>
  <ServerDirectoryProvider>
    <AccountAuthProvider publishableKey="fixture"><HeaderSignIn /><AlternativeEntry /></AccountAuthProvider>
  </ServerDirectoryProvider>
</PreferencesProvider>);
