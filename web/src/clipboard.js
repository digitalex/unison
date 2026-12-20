// Copy text to the clipboard: the async Clipboard API first, then a hidden
// <textarea> + execCommand("copy") for browsers or contexts (insecure origins,
// denied permission) where the API is missing or refuses. Resolves to whether
// the copy happened. `env` exists for tests; callers pass nothing.
export function fallbackCopyText(text, doc = typeof document !== "undefined" ? document : undefined) {
  if (!doc?.body) return false;
  const area = doc.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.top = "-9999px";
  area.style.opacity = "0";
  area.style.pointerEvents = "none";
  doc.body.appendChild(area);
  try {
    area.select();
    return Boolean(doc.execCommand?.("copy"));
  } catch {
    return false;
  } finally {
    area.remove();
  }
}

export async function copyTextToClipboard(text, env = {}) {
  const nav = "navigator" in env ? env.navigator : typeof navigator !== "undefined" ? navigator : undefined;
  const doc = "document" in env ? env.document : typeof document !== "undefined" ? document : undefined;
  if (nav?.clipboard?.writeText) {
    try {
      await nav.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to the textarea fallback when clipboard permission fails.
    }
  }
  return fallbackCopyText(text, doc);
}
