// repoName is how a repository is known: the last part of its URL
// ("https://github.com/digitalex/unison.git" → "unison").
export function repoName(url) {
  return url.replace(/\/+$/, "").split("/").pop().replace(/\.git$/, "");
}

// repoSegments splits a repository URL into host and path segments:
// "https://github.com/acme/api.git" and "git@github.com:acme/api" both give
// ["github.com", "acme", "api"].
export function repoSegments(url) {
  const s = url
    .trim()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, "") // scheme
    .replace(/^[^@/]+@/, "") // user@
    .replace(/^([^/:]+):(?!\d+\/)/, "$1/") // scp-style host:path (not host:port/)
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "")
    .replace(/\.git$/, "");
  return s.split("/").filter(Boolean);
}

// repoLabels gives each repository URL a sidebar label (#432). A repository
// whose last segment no other one shares keeps just that ("service"). Where
// two or more share it, each gets as few preceding segments as tell them
// apart, each cut to the shortest prefix that still does: org-a/service and
// org-b/service become "org-a/service" and "org-b/service", while
// acme/backend/api and acme/frontend/api become "b/api" and "f/api". URLs
// that nothing can tell apart (the same repository twice) show their whole
// path. Labels come back in the order of urls.
export function repoLabels(urls) {
  const segs = urls.map(repoSegments);
  const base = (s, i) => s[s.length - 1] ?? urls[i];
  const groups = new Map();
  segs.forEach((s, i) => {
    const key = base(s, i).toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), i]);
  });
  const labels = segs.map((s, i) => base(s, i));
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const found = disambiguate(group.map((i) => segs[i]));
    group.forEach((i, j) => {
      labels[i] = found ? found[j] : segs[i].join("/") || urls[i];
    });
  }
  return labels;
}

// disambiguate finds the shortest unique labels for paths that share their
// last segment: first the fewest preceding segments, then the shortest
// prefix of each. It returns null when no labels are unique.
function disambiguate(paths) {
  const depth = Math.max(...paths.map((p) => p.length - 1));
  const longest = Math.max(1, ...paths.flatMap((p) => p.slice(0, -1).map((s) => s.length)));
  for (let k = 1; k <= depth; k++) {
    for (let len = 1; len <= longest; len++) {
      const labels = paths.map((p) => {
        const before = p.slice(Math.max(0, p.length - 1 - k), -1).map((s) => s.slice(0, len));
        return [...before, p[p.length - 1]].join("/");
      });
      if (new Set(labels.map((l) => l.toLowerCase())).size === labels.length) return labels;
    }
  }
  return null;
}
