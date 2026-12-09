export const signInAgePreferenceKey = 'capycraft.hideSignInAgeDialog';
const pendingSignInKey = 'capycraft.pendingSignIn';

export function hidesSignInAgeDialog() {
  try { return window.localStorage.getItem(signInAgePreferenceKey) === '1'; }
  catch { return false; }
}

export function setSignInAgePreference(hide: boolean) {
  try {
    if (hide) window.localStorage.setItem(signInAgePreferenceKey, '1');
    else window.localStorage.removeItem(signInAgePreferenceKey);
  } catch { /* Keep asking if storage is unavailable. */ }
}

export function markPendingSignIn(pending: boolean) {
  try {
    if (pending) window.sessionStorage.setItem(pendingSignInKey, String(Date.now() + 15 * 60_000));
    else window.sessionStorage.removeItem(pendingSignInKey);
  } catch { /* The in-page sign-in still works without storage. */ }
}

export function prepareClerkEntry() {
  const url = new URL(window.location.href);
  let expires = 0;
  try { expires = Number(window.sessionStorage.getItem(pendingSignInKey)); }
  catch { /* Require an in-app declaration when storage is unavailable. */ }
  markPendingSignIn(false);

  // Clerk can reopen its modal from an OAuth return URL. Only allow a recent return
  // from a sign-in this tab started. Existing session and handshake parameters stay intact.
  const blocked = ['__clerk_ticket', '__clerk_invitation_token'];
  if (!(expires > Date.now())) blocked.push('__clerk_modal_state');
  if (blocked.some(param => url.searchParams.has(param))) {
    for (const param of blocked) url.searchParams.delete(param);
    window.history.replaceState(window.history.state, '', url);
  }
}
