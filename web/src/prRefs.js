import { repoSegments } from "./repos.js";

// Pull request references in Markdown (#472). The renderer turns three
// spellings into links, using the repositories connected to the workspace:
//
//   https://github.com/acme/app/pull/12/files → shown as "acme/app#12"
//   acme/app#12                               → links to that pull request
//   PR #12                                    → links only with one repository
//
// A context is built once per repository list and shared by every message;
// the functions below are pure so the rules stay unit-testable.

const PUBLIC_HOST = "github.com";
const OWNER = "[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})";
const NAME = "[A-Za-z0-9._-]{1,100}";
// owner/repo at the end of the text before a "#": not glued to a longer
// path, word, address or domain on its left.
const REPO_BEFORE_HASH = new RegExp(`(?:^|[^\\p{L}\\p{N}_/.@-])(${OWNER})/(${NAME})$`, "u");
const NUMBER_AFTER_HASH = /^\d{1,10}(?![\p{L}\p{N}_])/u;
const PR_PATH = /^\/([^/]+)\/([^/]+)\/pull\/(\d{1,10})(?=[/?#]|$)/;

const EMPTY = Object.freeze({ repos: Object.freeze([]), hosts: new Set([PUBLIC_HOST]), allPrivate: false, single: null });

// prContext summarises repositories ({url} objects, as on a workspace) for
// the renderer: each one's host, owner and name, the hosts whose pull request
// URLs are recognised (github.com plus every connected host), whether every
// repository is on a non-public host, and the repository when there is
// exactly one.
export function prContext(repos) {
  if (!repos?.length) return EMPTY;
  const parsed = [];
  for (const r of repos) {
    const segs = repoSegments(String(r?.url ?? ""));
    if (segs.length < 3) continue;
    parsed.push({ host: segs[0].toLowerCase(), owner: segs[segs.length - 2], name: segs[segs.length - 1] });
  }
  if (parsed.length === 0) return EMPTY;
  return {
    repos: parsed,
    hosts: new Set([PUBLIC_HOST, ...parsed.map((r) => r.host)]),
    allPrivate: parsed.every((r) => r.host !== PUBLIC_HOST),
    single: parsed.length === 1 ? parsed[0] : null,
  };
}

// reposKey is a cheap identity for a repository list, so a workspace refresh
// that returns the same repositories keeps the same context.
export function reposKey(repos) {
  return (repos || []).map((r) => r?.url ?? "").join("\n");
}

const prHref = (r, number) => `https://${r.host}/${r.owner}/${r.name}/pull/${number}`;

// compactPRUrl gives the short label for a pull request URL on a recognised
// host ("acme/app#12"), or null for anything else.
export function compactPRUrl(url, ctx = EMPTY) {
  if (!url.includes("/pull/")) return null;
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol) || !ctx.hosts.has(u.host.toLowerCase())) return null;
  const m = u.pathname.match(PR_PATH);
  return m ? `${m[1]}/${m[2]}#${m[3]}` : null;
}

// repoRefHref is the URL for owner/name#number: on the connected repository's
// host, else github.com, except that when every connected repository is on a
// private host an unknown reference stays unlinked (null), so it can't point
// at a public site.
export function repoRefHref(owner, name, number, ctx = EMPTY) {
  const lo = owner.toLowerCase();
  const ln = name.toLowerCase();
  const repo = ctx.repos.find((r) => r.owner.toLowerCase() === lo && r.name.toLowerCase() === ln);
  if (repo) return prHref(repo, number);
  if (ctx.allPrivate) return null;
  return prHref({ host: PUBLIC_HOST, owner, name }, number);
}

// singleRepoPRHref is the URL for "PR #number" when exactly one repository is
// connected, else null (no repository, or an ambiguous choice).
export function singleRepoPRHref(number, ctx = EMPTY) {
  return ctx.single ? prHref(ctx.single, number) : null;
}

// matchRepoRef recognises owner/repo#N around the "#" at index i of s, where
// the owner/repo part is the end of `before` (the renderer's pending plain
// text). It returns { owner, name, number, start, end } with start counting
// back into `before`, or null.
export function matchRepoRef(s, i, before) {
  if (s[i] !== "#") return null;
  const num = s.slice(i + 1, i + 12).match(NUMBER_AFTER_HASH);
  if (!num) return null;
  const m = before.slice(-160).match(REPO_BEFORE_HASH);
  if (!m) return null;
  const length = m[1].length + 1 + m[2].length;
  return { owner: m[1], name: m[2], number: num[0], start: before.length - length, end: i + 1 + num[0].length };
}

// prPlaceholder is an example pull request URL for inputs (#480): on the
// workspace's first connected repository, so Enterprise hosts show their own
// host, else a generic github.com one.
export function prPlaceholder(ctx = EMPTY) {
  const r = ctx.repos[0];
  return r ? prHref(r, 123) : "https://github.com/owner/repo/pull/123";
}
