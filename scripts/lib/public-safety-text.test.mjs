// The byte helpers: fields split as a shell's tab-separated read splits them, and a diff's added lines keep their
// numbers.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addedLines,
  isCommitId,
  nulList,
  nulRecords,
  readFields,
  utf8ByteString,
} from "./public-safety-text.mjs";

const THREE = 3;

await test("fields split on runs of tabs, and the last one keeps the rest", () => {
  assert.deepEqual(readFields("\ta\t\tb\tc\td\t", THREE), ["a", "b", "c\td"]);
  assert.deepEqual(readFields("only", THREE), ["only", "", ""]);
});

await test("a byte string keeps every byte through a list", () => {
  const name = utf8ByteString("café");
  assert.deepEqual(nulRecords(nulList([name, "b"]).toString("latin1")), [
    name,
    "b",
  ]);
});

await test("a commit ID is seven to sixty-four hex digits", () => {
  assert.ok(isCommitId("0123abc"));
  assert.ok(!isCommitId("012abc"));
  assert.ok(!isCommitId("main"));
});

await test("added lines keep their line numbers, and a binary diff says so", () => {
  const diff = [
    "--- a/x",
    "+++ b/x",
    "@@ -1 +2,2 @@ context",
    "+two",
    "+three",
    "-gone",
  ].join("\n");
  assert.deepEqual(addedLines(diff), { binary: false, text: "\ntwo\nthree\n" });
  assert.deepEqual(addedLines("Binary files a/x and b/x differ"), {
    binary: true,
    text: "",
  });
});

await test("a hunk without a line number refuses", () => {
  assert.throws(() => addedLines("@@ nothing @@"), /no line number/u);
});
