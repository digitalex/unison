import { useEffect, useState } from "react";

// Which artifacts you have opened (#462), so the sidebar can count the new
// and updated ones and the list can mark them. Per browser, in localStorage,
// like activity.js: { since, seen: { [artifactId]: version } } under
// unison.artifacts.opened.<workspaceId>.<participantId>.
//
// A version is the artifact's own server timestamp, updated_at ?? created_at,
// so a replaced artifact (artifact.updated) is unread again and the browser's
// clock never enters into it. `since` is a baseline taken the first time the
// workspace's list is seen here: what existed then counts as read, so the
// badge starts at zero rather than at the whole library.
const CHANGED = "unison:artifacts-opened";

export function openedKey(workspaceId, userId) {
  return `unison.artifacts.opened.${workspaceId}.${userId || 0}`;
}

export function artifactVersion(art) {
  return Number(art?.updated_at ?? art?.created_at) || 0;
}

const EMPTY = Object.freeze({ since: null, seen: Object.freeze({}) });

export function readOpened(workspaceId, userId, storage = globalThis.localStorage) {
  try {
    const raw = JSON.parse(storage?.getItem(openedKey(workspaceId, userId)) || "null");
    if (!raw || typeof raw !== "object") return EMPTY;
    const since = Number.isFinite(raw.since) ? raw.since : null;
    const seen = raw.seen && typeof raw.seen === "object" && !Array.isArray(raw.seen) ? raw.seen : {};
    return { since, seen };
  } catch {
    return EMPTY;
  }
}

function write(workspaceId, userId, state, storage) {
  try {
    storage?.setItem(openedKey(workspaceId, userId), JSON.stringify(state));
  } catch {
    return false; // No storage (private mode, quota): nothing is marked rather than stuck.
  }
  // Other tabs hear "storage"; this one needs telling.
  globalThis.window?.dispatchEvent?.(new Event(CHANGED));
  return true;
}

// artifactState: "new" (never opened, added after the baseline), "updated"
// (a newer version than the one you opened, or than the baseline), or "" when
// you have seen this version. A version you uploaded yourself (opened.self is
// your participant id) is seen. Before a baseline exists nothing is unread.
export function artifactState(art, opened) {
  if (!art || opened.since === null) return "";
  if (opened.self && (art.updated_by || art.uploaded_by) === opened.self) return "";
  const v = artifactVersion(art);
  const seenAt = Number(opened.seen[art.id]);
  if (Number.isFinite(seenAt)) return v > seenAt ? "updated" : "";
  if (v <= opened.since) return "";
  return (Number(art.created_at) || v) > opened.since ? "new" : "updated";
}

export function unopenedCount(artifacts, opened) {
  return artifacts.reduce((n, a) => n + (artifactState(a, opened) ? 1 : 0), 0);
}

// syncOpened runs when the workspace's artifact list has loaded: it sets the
// baseline the first time and forgets artifacts that no longer exist. It
// writes only when something changed.
export function syncOpened(workspaceId, userId, artifacts, storage = globalThis.localStorage) {
  const cur = readOpened(workspaceId, userId, storage);
  let changed = false;
  let since = cur.since;
  if (since === null) {
    since = artifacts.reduce((m, a) => Math.max(m, artifactVersion(a)), 0);
    changed = true;
  }
  const ids = new Set(artifacts.map((a) => String(a.id)));
  const seen = {};
  for (const [id, v] of Object.entries(cur.seen)) {
    if (ids.has(id)) seen[id] = v;
    else changed = true;
  }
  if (!changed) return cur;
  const next = { since, seen };
  write(workspaceId, userId, next, storage);
  return next;
}

// markOpened records that you opened this version of art. It only moves
// forward, and writes nothing when that version was already seen.
export function markOpened(workspaceId, userId, art, storage = globalThis.localStorage) {
  if (!art?.id) return;
  const cur = readOpened(workspaceId, userId, storage);
  const v = artifactVersion(art);
  const prev = Number(cur.seen[art.id]);
  if (Number.isFinite(prev) && prev >= v) return;
  if (!Number.isFinite(prev) && cur.since !== null && v <= cur.since) return;
  write(workspaceId, userId, { since: cur.since, seen: { ...cur.seen, [art.id]: v } }, storage);
}

// A "storage" event from another tab that touches this record (a null key
// means the storage was cleared).
export function isOpenedStorageEvent(e, workspaceId, userId) {
  return e.key === null || e.key === openedKey(workspaceId, userId);
}

// useOpened is the record, with self set to userId, kept current as this tab
// or another one moves it.
export function useOpened(workspaceId, userId) {
  const load = () => ({ ...readOpened(workspaceId, userId), self: userId || 0 });
  const [opened, setOpened] = useState(load);
  useEffect(() => {
    const refresh = () => setOpened(load());
    refresh();
    const onStorage = (e) => {
      if (isOpenedStorageEvent(e, workspaceId, userId)) refresh();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(CHANGED, refresh);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(CHANGED, refresh);
    };
  }, [workspaceId, userId]);
  return opened;
}
