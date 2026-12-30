import assert from "node:assert/strict";
import { test } from "node:test";
import { LIMITS, normalizeSnippet, parseBackup, withHistory } from "../../src/schema.js";

const entry = { nickname: "Welcome", content: "  hello\n", date: 12, tags: ["work"], pinned: true };

test("normalizes the original backup shape and preserves whitespace and global pins", () => {
  const [snippet] = parseBackup({ texts: [entry] });
  assert.equal(snippet.content, "  hello\n");
  assert.deepEqual(snippet.pinnedTags, ["work"]);
  assert.equal(snippet.date, 12);
});

test("rejects malformed backups before import", () => {
  assert.throws(() => parseBackup({}));
  assert.throws(() => parseBackup([entry, { nickname: "Invalid" }]), /Entry 2: Text/);
  assert.throws(() => parseBackup([{ ...entry, tags: [1] }]), /Tag/);
  assert.throws(() => normalizeSnippet({ ...entry, content: "😀".repeat(LIMITS.content / 4 + 1) }), /UTF-8/);
  assert.throws(() => normalizeSnippet({ ...entry, deleted: true, deletedAt: -1 }), /invalid date/);
});

test("keeps the previous snippet revision and bounds version history", () => {
  const history = Array.from({ length: LIMITS.history }, () => ({ nickname: "Old", content: "old", date: 1 }));
  const changes = withHistory({ ...entry, history }, { content: "New" }, 42);
  assert.equal(changes.content, "New");
  assert.equal(changes.history.length, LIMITS.history);
  assert.deepEqual(changes.history[0], { nickname: entry.nickname, content: entry.content, date: 42 });
});
