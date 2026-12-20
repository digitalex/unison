import { test } from "node:test";
import assert from "node:assert/strict";
import * as PR from "./prRefs.js";
import { compactPRUrl, matchRepoRef, prContext, repoRefHref, reposKey, singleRepoPRHref } from "./prRefs.js";

const one = prContext([{ url: "https://github.com/acme/app.git" }]);
const two = prContext([{ url: "https://github.com/acme/app" }, { url: "git@github.com:acme/web.git" }]);
const ghe = prContext([{ url: "https://git.corp.example/team/svc" }]);
const none = prContext([]);

test("prContext summarises hosts, privacy and the single repository (#472)", () => {
  assert.deepEqual([...one.hosts], ["github.com"]);
  assert.equal(one.single.name, "app");
  assert.equal(two.single, null);
  assert.equal(two.repos[1].name, "web");
  assert.equal(ghe.allPrivate, true);
  assert.ok(ghe.hosts.has("git.corp.example") && ghe.hosts.has("github.com"));
  assert.equal(none.allPrivate, false);
  assert.equal(prContext(undefined), none);
  assert.equal(reposKey([{ url: "a" }, { url: "b" }]), "a\nb");
});

test("compactPRUrl shortens pull request URLs on recognised hosts only (#472)", () => {
  assert.equal(compactPRUrl("https://github.com/acme/app/pull/123/files", none), "acme/app#123");
  assert.equal(compactPRUrl("https://github.com/acme/app/pull/123#discussion_r1", none), "acme/app#123");
  assert.equal(compactPRUrl("https://git.corp.example/team/svc/pull/9", ghe), "team/svc#9");
  assert.equal(compactPRUrl("https://git.corp.example/team/svc/pull/9", one), null);
  assert.equal(compactPRUrl("https://github.com/acme/app/issues/3", one), null);
  assert.equal(compactPRUrl("https://github.com/acme/app/pull/12345678901", one), null);
  assert.equal(compactPRUrl("https://github.com/acme/app/pulls", one), null);
});

test("repoRefHref uses the connected host, github.com, or nothing for private-only workspaces (#472)", () => {
  assert.equal(repoRefHref("Acme", "APP", "5", one), "https://github.com/acme/app/pull/5");
  assert.equal(repoRefHref("other", "repo", "5", one), "https://github.com/other/repo/pull/5");
  assert.equal(repoRefHref("team", "svc", "7", ghe), "https://git.corp.example/team/svc/pull/7");
  assert.equal(repoRefHref("other", "repo", "5", ghe), null);
  assert.equal(repoRefHref("other", "repo", "5", none), "https://github.com/other/repo/pull/5");
});

test("singleRepoPRHref links only with exactly one repository (#472)", () => {
  assert.equal(singleRepoPRHref("12", one), "https://github.com/acme/app/pull/12");
  assert.equal(singleRepoPRHref("12", two), null);
  assert.equal(singleRepoPRHref("12", none), null);
});

test("matchRepoRef needs a clean left edge and a word boundary after the number (#472)", () => {
  const at = (s) => matchRepoRef(s, s.indexOf("#"), s.slice(0, s.indexOf("#")));
  assert.deepEqual(at("see acme/app#12."), { owner: "acme", name: "app", number: "12", start: 4, end: 15 });
  assert.equal(at("see acme/app#12x"), null);
  assert.equal(at("see acme/app#"), null);
  assert.equal(at("x/acme/app#12"), null);
  assert.equal(at("me@acme/app#12"), null);
  assert.equal(at("acme/app#12345678901"), null);
  assert.equal(at("socketio/socket.io#3").name, "socket.io");
  assert.equal(at("socket.io/socket.io#3"), null); // owners have no dots
});

test("prPlaceholder follows the first connected repository (#480)", () => {
  const { prPlaceholder } = PR;
  assert.equal(prPlaceholder(ghe), "https://git.corp.example/team/svc/pull/123");
  assert.equal(prPlaceholder(none), "https://github.com/owner/repo/pull/123");
});
