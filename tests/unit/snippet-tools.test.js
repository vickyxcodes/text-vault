import test from "node:test";
import assert from "node:assert/strict";
import { fillSnippet, matchesSnippet, placeholders } from "../../src/snippet-tools.js";
import { normalizeSnippet } from "../../src/schema.js";

test("fills unique placeholders literally without changing the source", () => {
  const source = "{{name}} + {{ project }} + {{name}}";
  assert.deepEqual(placeholders(source), ["name", "project"]);
  assert.equal(fillSnippet(source, new Map([["name", "$& Ada"]])), "$& Ada + {{ project }} + $& Ada");
});

test("search combines words across fields and supports tag filters", () => {
  const entry = { nickname: "Release notes", content: "Ready for review", shortcut: "Alt+R", tags: ["Engineering"] };
  assert.equal(matchesSnippet(entry, "release review #eng alt+r"), true);
  assert.equal(matchesSnippet(entry, "#missing review"), false);
});

test("favorites default safely and round-trip through snippet validation", () => {
  const entry = { nickname: "Frequently used", content: "Sample" };
  assert.equal(normalizeSnippet(entry).favorite, false);
  assert.equal(normalizeSnippet({ ...entry, favorite: true }).favorite, true);
  assert.throws(() => normalizeSnippet({ ...entry, favorite: "true" }), /favorite/);
});
