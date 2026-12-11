// How far you have read a workspace's chat, cached in this browser
// (unison.chat.seen.<workspaceId>) for a fast first paint; the server's
// marker (GET/PUT /read) is the shared truth (#124).

export function seenKey(workspaceId) {
  return `unison.chat.seen.${workspaceId}`;
}

// storedSeen is the cached marker, or 0.
export function storedSeen(workspaceId, storage = globalThis.localStorage) {
  try {
    return Number(storage?.getItem(seenKey(workspaceId))) || 0;
  } catch {
    return 0;
  }
}

// rememberSeen caches upTo when it is further than the cached marker; it
// never moves the marker back (#433).
export function rememberSeen(workspaceId, upTo, storage = globalThis.localStorage) {
  if (!(upTo > storedSeen(workspaceId, storage))) return;
  try {
    storage?.setItem(seenKey(workspaceId), String(upTo));
  } catch {}
}
