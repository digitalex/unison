import { test } from "node:test";
import assert from "node:assert/strict";
import { matchDetails, startsDetails } from "./mdDetails.js";

const m = (text, start = 0) => matchDetails(text.split("\n"), start);

test("matchDetails reads a block with a one-line summary (#474)", () => {
  const got = m("<details>\n<summary>Full benchmark table</summary>\n\n| a | b |\n| - | - |\n\n</details>\nafter");
  assert.deepEqual(got, { open: false, summary: "Full benchmark table", body: ["", "| a | b |", "| - | - |", ""], next: 7 });
});

test("open, inline and multi-line summaries, and no summary (#474)", () => {
  assert.equal(m("<details open>\nx\n</details>").open, true);
  assert.equal(m("<DETAILS  OPEN >\nx\n</Details>").open, true);
  assert.deepEqual(m("<details><summary>Logs</summary>\nx\n</details>"), { open: false, summary: "Logs", body: ["x"], next: 3 });
  assert.equal(m("<details>\n<summary>\nTwo\nlines\n</summary>\nx\n</details>").summary, "Two lines");
  assert.deepEqual(m("<details>\nplain body\n</details>"), { open: false, summary: null, body: ["plain body"], next: 3 });
  assert.deepEqual(m("<details><summary>S</summary>tail</details>".replace("tail</details>", "tail\n</details>")).body, ["tail"]);
});

test("nested blocks and fenced code inside are kept whole (#474)", () => {
  const nested = m("<details>\n<details>\ninner\n</details>\nouter\n</details>\nafter");
  assert.equal(nested.next, 6);
  assert.deepEqual(nested.body, ["<details>", "inner", "</details>", "outer"]);
  const fenced = m("<details>\n```\n</details>\n```\n</details>");
  assert.equal(fenced.next, 5);
  assert.deepEqual(fenced.body, ["```", "</details>", "```"]);
});

test("attributes, unclosed blocks and malformed summaries are not matched (#474)", () => {
  assert.equal(m('<details class="x">\nx\n</details>'), null);
  assert.equal(m("<details open=true>\nx\n</details>"), null);
  assert.equal(m("<details>\nnever closed"), null);
  assert.equal(m("<details>\n<details>\ninner\n</details>"), null);
  assert.equal(m('<details>\n<summary class="x">S</summary>\n</details>').summary, null); // not a summary: body text
  assert.equal(m("<details>\n<summary>never closed\n</details>"), null);
  assert.equal(m("<details>text on the opener\n</details>"), null);
  assert.equal(m("    <details>\nx\n</details>"), null); // indented code, not a tag
  assert.equal(startsDetails("<details>"), true);
  assert.equal(startsDetails("<detailsx>"), false);
  assert.equal(startsDetails("see <details>"), false);
});
