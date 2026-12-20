// Update-available state for a newer frontend build (#451).
//
// The page never reloads itself when the server reports a new version: open
// dialogs, scroll positions and typed input would be lost. Version signals
// (today the SSE `ready` event) go through one watcher per page, which
// remembers the first version it saw as the running build and flags any
// other as an update. Repeated signals for the same state don't notify again,
// so reconnects and workspace switches don't flap the prompt. "Later" hides
// the prompt for the rest of this page session, even if yet another build
// rolls out; a reload starts a new session with the new baseline.
export function createVersionWatch() {
  let baseline = null;
  let state = { available: false, version: null };
  let dismissed = false;
  const listeners = new Set();

  const set = (next) => {
    if (next.available === state.available && next.version === state.version) return;
    state = next;
    for (const fn of listeners) fn();
  };

  return {
    // observe records a version signal; it returns true when an update is
    // (still) waiting, without ever reloading.
    observe(version) {
      if (!version) return state.available;
      if (baseline === null) {
        baseline = version;
        return false;
      }
      if (version === baseline || dismissed) return state.available;
      set({ available: true, version });
      return true;
    },
    dismiss() {
      dismissed = true;
      set({ available: false, version: state.version });
    },
    getSnapshot: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

// The page's watcher: the running bundle is per page, not per workspace.
export const versionWatch = createVersionWatch();
