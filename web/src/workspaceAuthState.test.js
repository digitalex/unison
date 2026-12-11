import test from "node:test";
import assert from "node:assert/strict";
import {
  INITIAL_ME_STATE,
  createAccountLoader,
  isAbortError,
  isChatVisible,
  meStateOnError,
  meStateOnJoined,
  meStateOnLoaded,
  meStateOnUnjoined,
  meStateOnUpdated,
  resolveWorkspaceView,
} from "./workspaceAuthState.js";

const ws = { id: "ws_demo", name: "Unison" };
const participant = { id: 42, name: "Alex", emoji: "🦊" };

test("resolveWorkspaceView stays in loading while account.ready is false or /me is pending", () => {
  assert.equal(
    resolveWorkspaceView({ accountReady: false, gate: null, workspace: ws, meState: INITIAL_ME_STATE, error: "" }),
    "loading",
  );
  // Workspace resolved first while GET /me is still in flight -> MUST stay "loading", never "unjoined".
  assert.equal(
    resolveWorkspaceView({ accountReady: true, gate: null, workspace: ws, meState: INITIAL_ME_STATE, error: "" }),
    "loading",
  );
  // Once GET /me resolves with a participant -> "joined".
  assert.equal(
    resolveWorkspaceView({
      accountReady: true,
      gate: null,
      workspace: ws,
      meState: meStateOnLoaded(participant),
      error: "",
    }),
    "joined",
  );
});

test("resolveWorkspaceView renders unjoined (JoinCard) only on explicit join_first", () => {
  assert.equal(
    resolveWorkspaceView({
      accountReady: true,
      gate: null,
      workspace: ws,
      meState: meStateOnUnjoined(),
      error: "",
    }),
    "unjoined",
  );
});

test("resolveWorkspaceView shows error alert on initial GET /me 500 or network failure instead of JoinCard", () => {
  const errState = meStateOnError(INITIAL_ME_STATE, new Error("500 internal error"));
  assert.equal(errState.status, "error");
  assert.equal(errState.error, "500 internal error");
  assert.equal(
    resolveWorkspaceView({
      accountReady: true,
      gate: null,
      workspace: ws,
      meState: errState,
      error: "",
    }),
    "error",
  );
});

test("meStateOnError preserves already-settled joined or unjoined state on background reload failure", () => {
  const joined = meStateOnLoaded(participant);
  assert.equal(meStateOnError(joined, new Error("network blip")), joined);

  const unjoined = meStateOnUnjoined();
  assert.equal(meStateOnError(unjoined, new Error("network blip")), unjoined);
});

test("meStateOnJoined immediately seeds joined state and meStateOnUpdated patches participant fields", () => {
  const seeded = meStateOnJoined({ participant, token: "tok" });
  assert.equal(seeded.status, "joined");
  assert.deepEqual(seeded.me, participant);

  const updated = meStateOnUpdated(seeded, { name: "Alex2", status: "shipping" });
  assert.equal(updated.status, "joined");
  assert.equal(updated.me.name, "Alex2");
  assert.equal(updated.me.status, "shipping");

  assert.deepEqual(meStateOnJoined(null), INITIAL_ME_STATE);
});

test("createAccountLoader ignores AbortError and stale out-of-order responses", async () => {
  const states = [];
  const deferred = [];

  const fetcher = (method, path, { signal } = {}) =>
    new Promise((resolve, reject) => {
      const entry = { path, resolve, reject, signal };
      if (signal) {
        signal.addEventListener("abort", () => {
          const err = new Error("Aborted");
          err.name = "AbortError";
          reject(err);
        });
      }
      deferred.push(entry);
    });

  const loader = createAccountLoader(fetcher, (next) => {
    states.push(typeof next === "function" ? next({ ready: false, providers: [], user: null }) : next);
  });

  // Start first load, then immediately supersede with second load.
  const first = loader.load();
  const second = loader.load();
  await first;

  // First load was aborted and must NOT have written { ready: true, user: null }.
  assert.equal(states.length, 0);

  // Resolve second load with a signed-in user.
  const secondReqs = deferred.slice(2);
  secondReqs[0].resolve([{ name: "github", label: "GitHub" }]);
  secondReqs[1].resolve({ id: 1, display_name: "Alex" });
  await second;

  assert.equal(states.length, 1);
  assert.equal(states[0].ready, true);
  assert.deepEqual(states[0].user, { id: 1, display_name: "Alex" });
  assert.equal(isAbortError({ name: "AbortError" }), true);
});

test("isChatVisible is true only when the chat view renders for a joined participant (#433)", () => {
  const joined = meStateOnLoaded(participant);
  const base = { accountReady: true, gate: null, workspace: ws, meState: joined };
  assert.equal(isChatVisible("chat", base), true);
  assert.equal(isChatVisible("backlog", base), false);
  assert.equal(isChatVisible("chat", { ...base, accountReady: false }), false);
  assert.equal(isChatVisible("chat", { ...base, workspace: null }), false);
  assert.equal(isChatVisible("chat", { ...base, gate: { code: 403, message: "join first" } }), false);
  assert.equal(isChatVisible("chat", { ...base, meState: INITIAL_ME_STATE }), false);
  assert.equal(isChatVisible("chat", { ...base, meState: meStateOnUnjoined() }), false);
});
