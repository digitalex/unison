import test from "node:test";
import assert from "node:assert/strict";
import { parseDelimiter, parseTable, splitRow, startsTable } from "./mdTable.js";

const never = () => false;

test("splitRow trims cells, drops outer pipes and keeps escaped pipes", () => {
  assert.deepEqual(splitRow("| a | b |"), ["a", "b"]);
  assert.deepEqual(splitRow("a | b"), ["a", "b"]);
  assert.deepEqual(splitRow("| `x \\| y` | z |"), ["`x | y`", "z"]);
  assert.deepEqual(splitRow("| a |  |"), ["a", ""]);
  assert.deepEqual(splitRow("| a | | c |"), ["a", "", "c"]);
  assert.equal(splitRow("no pipes here"), null);
  assert.equal(splitRow("escaped \\| only"), null);
});

test("parseDelimiter reads alignments and accepts one- and two-dash cells", () => {
  assert.deepEqual(parseDelimiter("|---|:--|--:|:-:|"), [null, "left", "right", "center"]);
  assert.deepEqual(parseDelimiter("| - |"), [null]);
  assert.deepEqual(parseDelimiter("|--:|"), ["right"]);
  assert.deepEqual(parseDelimiter("- | -"), [null, null]);
  assert.equal(parseDelimiter("---"), null, "a bare rule is not a delimiter row");
  assert.equal(parseDelimiter("| : |"), null);
  assert.equal(parseDelimiter("| -x- |"), null);
});

test("startsTable needs matching header and delimiter widths", () => {
  assert.equal(startsTable(["| a | b |", "|---|---|"], 0), true);
  assert.equal(startsTable(["| a |", "| - |"], 0), true);
  assert.equal(startsTable(["| a | b |", "|---|"], 0), false);
  assert.equal(startsTable(["Heading", "---"], 0), false);
  assert.equal(startsTable(["| a |"], 0), false);
  assert.equal(startsTable(["    | a |", "| - |"], 0), false, "indented code is not a table");
});

test("parseTable reads body rows to a blank line, normalising widths", () => {
  const lines = ["| a | b |", "|:-|-:|", "| 1 | 2 | 3 |", "| 4 |", "plain", "", "after"];
  const [table, next] = parseTable(lines, 0, never);
  assert.deepEqual(table, {
    type: "table",
    aligns: ["left", "right"],
    header: ["a", "b"],
    rows: [
      ["1", "2"],
      ["4", ""],
      ["plain", ""],
    ],
  });
  assert.equal(next, 5);
});

test("parseTable stops at the start of another block", () => {
  const lines = ["a | b", "- | -", "1 | 2", "# heading"];
  const [table, next] = parseTable(lines, 0, (line) => line.startsWith("#"));
  assert.deepEqual(table.rows, [["1", "2"]]);
  assert.equal(next, 3);
});
