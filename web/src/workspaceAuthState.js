// Explicit discriminated state for the workspace's GET /me participant lookup
// so loading, confirmed 403 join_first, and initial fetch errors are never
// conflated into a single nullable `me`.

export const INITIAL_ME_STATE = Object.freeze({ status: "loading", me: null, error: "" });

export function meStateOnLoaded(participant) {
  return { status: "joined", me: participant, error: "" };
}

export function meStateOnUnjoined() {
  return { status: "unjoined", me: null, error: "" };
}

export function meStateOnError(prev, err) {
  // Preserve already-settled joined/unjoined state on transient background reload failures.
  if (prev.status === "joined" || prev.status === "unjoined") return prev;
  return { status: "error", me: null, error: err?.message || String(err || "Failed to load workspace session") };
}

export function meStateOnJoined(resp) {
  if (resp?.participant) {
    return { status: "joined", me: resp.participant, error: "" };
  }
  return INITIAL_ME_STATE;
}

export function meStateOnUpdated(prev, patch) {
  if (prev.status !== "joined" || !prev.me) return prev;
  return { ...prev, me: { ...prev.me, ...patch } };
}

// resolveWorkspaceView decides which top-level view Workspace renders:
// - "loading": account not ready, or workspace/me still in flight
// - "gate": server refused access (GatePage)
// - "error": initial workspace or /me load failed (never falls back to JoinCard)
// - "unjoined": confirmed 403 join_first (render JoinCard)
// - "joined": workspace and participant ready (render full workspace shell)
export function resolveWorkspaceView({ accountReady, gate, workspace, meState, error }) {
  if (!accountReady) return "loading";
  if (gate) return "gate";
  if (!workspace) return error ? "error" : "loading";
  if (meState.status === "loading") return "loading";
  if (meState.status === "error") return "error";
  if (meState.status === "unjoined") return "unjoined";
  return "joined";
}

// isChatVisible says whether the chat screen is actually on screen: the
// view is chat and the workspace shell is rendered for a joined participant
// (#433). Before that, messages that arrive must not be marked read.
export function isChatVisible(view, { accountReady, gate, workspace, meState }) {
  return view === "chat" && resolveWorkspaceView({ accountReady, gate, workspace, meState, error: "" }) === "joined";
}

export function isAbortError(err) {
  return Boolean(err && (err.name === "AbortError" || err.code === 20));
}

// createAccountLoader coordinates /api/auth/providers and /api/me/user fetches
// with a monotonic request-sequence guard and AbortController so superseded or
// aborted requests never overwrite state with { ready: true, user: null }.
export function createAccountLoader(fetcher, onState) {
  let seq = 0;
  let controller = null;

  const cancel = () => {
    seq += 1;
    if (controller) {
      controller.abort();
      controller = null;
    }
  };

  const load = async () => {
    if (controller) controller.abort();
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    controller = ctrl;
    const mySeq = ++seq;
    const opts = ctrl ? { signal: ctrl.signal } : {};

    try {
      const [providers, user] = await Promise.all([
        fetcher("GET", "/api/auth/providers", opts).catch((err) => {
          if (isAbortError(err)) throw err;
          return [];
        }),
        fetcher("GET", "/api/me/user", opts).catch((err) => {
          if (isAbortError(err)) throw err;
          return null;
        }),
      ]);
      if (mySeq !== seq) return;
      onState({ ready: true, providers, user });
    } catch (err) {
      if (isAbortError(err) || mySeq !== seq) return;
      onState((prev) => ({ ...prev, ready: true }));
    }
  };

  return { load, cancel };
}
