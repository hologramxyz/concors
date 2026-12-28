/**
 * Something that decides what this account may use changed outside a sign-in (connecting GitHub
 * can make it a Teams pilot's): the signed-in user is read again (useAuth). Its own module, with no
 * imports, so the phone bundle can use it without the desktop sign-in flow.
 */
export const ACCOUNT_CHANGED = "concors-account-changed";

export function accountChanged() {
  window.dispatchEvent(new Event(ACCOUNT_CHANGED));
}
