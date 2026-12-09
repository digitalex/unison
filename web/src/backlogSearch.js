// Pure client-side search helpers shared by Backlog List and Kanban views (#413).

const GITHUB_PR_REF = /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/i;

export function normalizeBacklogQuery(query) {
  return String(query ?? "").trim().toLowerCase();
}

export function matchesBacklogQuery(item, query) {
  const q = normalizeBacklogQuery(query);
  if (!q) return true;
  if (!item) return false;

  const title = String(item.title ?? "").toLowerCase();
  if (title.includes(q)) return true;

  const body = String(item.body ?? "").toLowerCase();
  if (body.includes(q)) return true;

  const rawNum = item.number || item.id;
  const num = typeof rawNum === "number" ? rawNum : Number(rawNum);
  if (Number.isInteger(num) && num > 0 && `#${num}`.includes(q)) {
    return true;
  }

  if (Array.isArray(item.prs)) {
    for (const pr of item.prs) {
      const rawUrl = String(typeof pr === "string" ? pr : pr?.url ?? "").trim();
      if (!rawUrl) continue;
      if (rawUrl.toLowerCase().includes(q)) return true;
      const m = rawUrl.match(GITHUB_PR_REF);
      if (m) {
        const owner = m[1].toLowerCase();
        const repo = m[2].toLowerCase().replace(/\.git$/, "");
        if (`${owner}/${repo}#${m[3]}`.includes(q)) return true;
      }
    }
  }

  return false;
}

export function filterBacklogItems(items, query) {
  if (!Array.isArray(items)) return [];
  const q = normalizeBacklogQuery(query);
  if (!q) return items;
  return items.filter((it) => matchesBacklogQuery(it, q));
}

export function handleBacklogSearchKeyDown(e, value, onChange) {
  if (e.key !== "Escape") return;
  e.preventDefault();
  e.stopPropagation();
  if (value) {
    onChange("");
  } else {
    e.currentTarget?.blur?.();
  }
}
