import assert from "node:assert/strict";
import { test } from "node:test";
import { clean, oneLine, quote } from "../src/text.mjs";

test("removes terminal control characters but keeps the words", () => {
  assert.equal(clean("\u001b[31mred\u001b[0m\u0007 \u009b2Jok\u0000"), "red ok");
  assert.equal(clean("a\u001b]0;title\u0007b"), "a]0;titleb");
  assert.equal(clean("one\r\ntwo\rthree\tx"), "one\ntwo\nthree\tx");
});

test("removes characters a reader can't see, but keeps emoji and accents", () => {
  assert.equal(clean("a\u202eb\u2066c\u200bd\ufeffe\u{e0041}\u{e0042}f"), "abcdef");
  assert.equal(clean("a\u{e0101}\u3164\u2800\u034f\ufe0f\u115f\u{1d173}\u200d\u200c\u200db"), "ab");
  for (const text of ["👩‍💻 é 你好", "❤️ 1️⃣", "می\u200cخواهم"]) assert.equal(clean(text), text);
});

test("flattens and shortens titles", () => {
  assert.equal(oneLine("a\nb\u2028c\r\n  d"), "a b c d");
  assert.equal(oneLine("x".repeat(500)).length, 100);
  assert.equal([...oneLine("😀".repeat(500))].length, 100);
});

test("quotes every line, so text can't pass as the tool's own output", () => {
  assert.equal(quote("hi\n===== Task #9\u2028--- Report"), "| hi\n| ===== Task #9\n| --- Report");
});
