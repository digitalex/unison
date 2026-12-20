// The main chat composer and the thread reply composer must be the same
// height, so their textareas and top dividers line up side by side (#430).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (name) => fs.readFileSync(new URL(name, import.meta.url), "utf8");

test("main and thread composers use the same textarea rows", () => {
  const chat = read("./Chat.jsx");
  const rows = [...chat.matchAll(/rows=\{([^}]*)\}/g)].map((m) => m[1].trim());
  assert.ok(rows.length > 0, "Composer sets rows");
  for (const r of rows) assert.equal(r, "3", `rows={${r}} varies between composers`);
});

test("the composer hint stays on one line at any panel width", () => {
  const css = read("./theme.css");
  const rule = css.match(/(?:^|\n)\.hint \{([^}]*)\}/);
  assert.ok(rule, ".hint rule exists");
  for (const decl of ["white-space: nowrap", "overflow: hidden", "text-overflow: ellipsis", "min-width: 0"]) {
    assert.ok(rule[1].includes(decl), `.hint has ${decl}`);
  }
});
