/**
 * The sidebar's collapsed state, shared between two components that cannot
 * reach each other.
 *
 * The toggle now lives in the HEADER and the state is consumed by the
 * SIDEBAR. They are siblings under AppLayout, so neither can own state the
 * other needs, and lifting it into AppLayout would mean threading props
 * through every page. A tiny event-backed store is less machinery than a
 * context for one boolean.
 *
 * THE STORAGE KEY AND ITS VALUES ARE UNCHANGED — "sidebarCollapsed", holding
 * "1" or "0". The Sidebar owned this before, and anyone using the CRM already
 * has a value stored under it. Switching to a tidier key or to "true"/"false"
 * would silently expand every collapsed sidebar once, which is a worse first
 * impression than the slightly awkward key.
 *
 * EVERY localStorage CALL IS GUARDED. Safari in private mode throws on access
 * rather than returning null, and an exception here would take the header
 * down with it.
 */

const KEY = "sidebarCollapsed";

/** Same-tab notification. `storage` only fires in OTHER tabs, so a custom
 *  event is needed for the tab doing the toggling. */
const EVENT = "sidebar-collapse-change";

export const readCollapsed = () => {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
};

export const setCollapsed = (next) => {
  const value = Boolean(next);
  try {
    localStorage.setItem(KEY, value ? "1" : "0");
  } catch {
    /* storage unavailable — the event below still drives this tab */
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: value }));
  return value;
};

export const toggleCollapsed = () => setCollapsed(!readCollapsed());

/**
 * @param {(collapsed: boolean) => void} onChange
 * @returns {() => void} unsubscribe
 */
export const subscribeCollapsed = (onChange) => {
  const local = (e) => onChange(Boolean(e.detail));
  // Another tab changed it. `storage` gives the key but the value as a raw
  // string, so re-read rather than trusting e.newValue — a tab that cleared
  // storage entirely sends newValue: null.
  const cross = (e) => {
    if (e.key === KEY) onChange(readCollapsed());
  };

  window.addEventListener(EVENT, local);
  window.addEventListener("storage", cross);

  return () => {
    window.removeEventListener(EVENT, local);
    window.removeEventListener("storage", cross);
  };
};
