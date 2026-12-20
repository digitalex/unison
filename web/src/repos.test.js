import test from "node:test";
import assert from "node:assert/strict";
import { repoLabels, repoName, repoSegments } from "./repos.js";

test("repoName is the last URL segment without .git", () => {
  assert.equal(repoName("https://github.com/digitalex/unison.git"), "unison");
  assert.equal(repoName("https://github.com/digitalex/unison/"), "unison");
});

test("repoSegments handles https, scp-style ssh, ports, .git and trailing slashes", () => {
  assert.deepEqual(repoSegments("https://github.com/acme/api.git"), ["github.com", "acme", "api"]);
  assert.deepEqual(repoSegments("git@github.com:acme/api.git"), ["github.com", "acme", "api"]);
  assert.deepEqual(repoSegments("ssh://git@git.example.com:2222/acme/api"), ["git.example.com:2222", "acme", "api"]);
  assert.deepEqual(repoSegments("https://gitlab.com/acme/backend/api/"), ["gitlab.com", "acme", "backend", "api"]);
});

test("unique repository names stay bare", () => {
  assert.deepEqual(
    repoLabels(["https://github.com/digitalex/unison", "https://github.com/digitalex/unison-ios"]),
    ["unison", "unison-ios"],
  );
});

test("colliding names get the fewest, shortest preceding segments that tell them apart", () => {
  assert.deepEqual(
    repoLabels([
      "https://github.com/org-a/service",
      "https://github.com/acme/web",
      "https://github.com/org-b/service.git",
    ]),
    ["org-a/service", "web", "org-b/service"],
  );
  assert.deepEqual(
    repoLabels(["https://gitlab.com/acme/backend/api", "https://gitlab.com/acme/frontend/api"]),
    ["b/api", "f/api"],
  );
  assert.deepEqual(
    repoLabels(["https://github.com/alpha/app", "https://github.com/beta/app", "https://github.com/bravo/app"]),
    ["al/app", "be/app", "br/app"],
  );
});

test("the same org and name on different hosts is told apart by host", () => {
  assert.deepEqual(
    repoLabels(["https://github.com/acme/api", "https://gitlab.com/acme/api"]),
    ["gith/acme/api", "gitl/acme/api"],
  );
});

test("names that differ only in case still count as colliding", () => {
  assert.deepEqual(repoLabels(["https://github.com/a/API", "https://github.com/b/api"]), ["a/API", "b/api"]);
});

test("identical URLs fall back to their whole path", () => {
  assert.deepEqual(
    repoLabels(["https://github.com/acme/api", "https://github.com/acme/api.git"]),
    ["github.com/acme/api", "github.com/acme/api"],
  );
});
