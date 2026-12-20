import test from "node:test";
import assert from "node:assert/strict";
import { copyTextToClipboard, fallbackCopyText } from "./clipboard.js";

function fakeDocument({ execResult = true, throws = false } = {}) {
  const doc = {
    appended: [],
    removed: 0,
    copied: null,
    body: {
      appendChild(el) {
        doc.appended.push(el);
      },
    },
    createElement() {
      return {
        value: "",
        style: {},
        setAttribute() {},
        select() {},
        remove() {
          doc.removed++;
        },
      };
    },
    execCommand(cmd) {
      if (throws) throw new Error("denied");
      doc.copied = doc.appended.at(-1)?.value;
      return cmd === "copy" && execResult;
    },
  };
  return doc;
}

test("uses the Clipboard API when it is available", async () => {
  let written = null;
  const doc = fakeDocument();
  const ok = await copyTextToClipboard("go test ./...", {
    navigator: { clipboard: { writeText: async (t) => (written = t) } },
    document: doc,
  });
  assert.equal(ok, true);
  assert.equal(written, "go test ./...");
  assert.equal(doc.appended.length, 0);
});

test("falls back to a hidden textarea when the Clipboard API refuses", async () => {
  const doc = fakeDocument();
  const ok = await copyTextToClipboard("make web", {
    navigator: { clipboard: { writeText: async () => Promise.reject(new Error("NotAllowed")) } },
    document: doc,
  });
  assert.equal(ok, true);
  assert.equal(doc.copied, "make web");
  assert.equal(doc.removed, 1, "the textarea is removed again");
});

test("falls back when there is no Clipboard API at all", async () => {
  const doc = fakeDocument();
  assert.equal(await copyTextToClipboard("x", { navigator: undefined, document: doc }), true);
  assert.equal(doc.copied, "x");
});

test("reports failure when neither way works", async () => {
  assert.equal(await copyTextToClipboard("x", { navigator: undefined, document: fakeDocument({ execResult: false }) }), false);
  const throwing = fakeDocument({ throws: true });
  assert.equal(await copyTextToClipboard("x", { navigator: undefined, document: throwing }), false);
  assert.equal(throwing.removed, 1);
  assert.equal(fallbackCopyText("x", undefined), false);
});
