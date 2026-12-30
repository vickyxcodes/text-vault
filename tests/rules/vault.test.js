import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { normalizeSnippet } from "../../src/schema.js";
import { createVaultStore } from "../../src/vault-store.js";

let env;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-text-vault",
    firestore: { rules: await readFile("firestore.rules", "utf8"), host: "127.0.0.1", port: 8080 },
  });
});
after(() => env?.cleanup());

const db = (uid, verified = true) => env.authenticatedContext(uid, { email_verified: verified }).firestore();
const ref = (store, uid, id = "one") => doc(store, "vaults", uid, "snippets", id);
const record = (changes = {}) => ({
  ...normalizeSnippet({ nickname: "Template", content: "Hi there", date: 10 }),
  revision: 1, updatedAt: serverTimestamp(), ...changes,
});

test("only the verified owner can access snippets and migration data", async () => {
  const account = "isolated-" + randomUUID();
  const owner = db(account);
  const own = ref(owner, account);
  await assertSucceeds(setDoc(own, record()));
  await assertSucceeds(getDoc(own));
  await assertSucceeds(getDocs(collection(owner, "vaults/" + account + "/snippets")));
  await assertFails(getDocs(collection(db("neighbor"), "vaults/" + account + "/snippets")));
  await assertFails(getDoc(ref(env.unauthenticatedContext().firestore(), account)));
  await assertFails(getDoc(ref(db(account, false), account)));
  await assertFails(setDoc(ref(db("neighbor"), account, "new"), record()));
  await assertFails(updateDoc(ref(db("neighbor"), account), { nickname: "changed" }));
  await assertFails(getDoc(doc(db("neighbor"), "vaults/" + account)));
  await assertFails(setDoc(doc(owner, "vaults/" + account), { texts: [] }));
  await assertFails(setDoc(doc(db("neighbor"), "vaults/" + account + "/migration/legacy-v1"), {
    total: 0, next: 0, updatedAt: serverTimestamp(),
  }));
});

test("rules enforce document shape, revisions, server time and trash deletion", async () => {
  const account = "validated-" + randomUUID();
  const owner = db(account);
  const own = ref(owner, account);
  for (const value of [
    record({ unexpected: true }),
    record({ favorite: "yes" }),
    record({ content: "" }),
    record({ tags: [8] }),
    record({ tags: ["one", "one"] }),
    record({ pinnedTags: ["missing"] }),
    record({ revision: 2 }),
    record({ deleted: true }),
    record({ history: [{ nickname: "x", content: "y", date: 9, extra: true }] }),
    record({ updatedAt: 1 }),
  ]) await assertFails(setDoc(own, value));
  const maximal = record({
    tags: Array.from({ length: 12 }, (_, index) => "tag " + index),
    history: Array.from({ length: 15 }, () => ({ nickname: "Previous", content: "Body", date: 1 })),
  });
  const maximalRef = ref(owner, account, "maximal");
  await assertSucceeds(setDoc(maximalRef, maximal));
  await assertSucceeds(updateDoc(maximalRef, {
    pinnedTags: maximal.tags, favorite: true,
    history: [...maximal.history.slice(1), { nickname: "Another", content: "Body", date: 2 }],
    revision: 2, updatedAt: serverTimestamp(),
  }));
  await assertSucceeds(setDoc(own, record()));
  await assertFails(updateDoc(own, { nickname: "stale", updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(own, { revision: 2, date: 11, updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(own));
  await assertSucceeds(updateDoc(own, { revision: 2, deleted: true, deletedAt: 20, updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(ref(db("neighbor"), account)));
  await assertSucceeds(deleteDoc(own));
});

test("interrupted and concurrent migrations preserve revisions and never resurrect deleted legacy ids", async () => {
  const account = "migrated-" + randomUUID();
  const entries = Array.from({ length: 10 }, (_, index) => ({ nickname: "Legacy " + index, content: "Body", date: 1 }));
  await env.withSecurityRulesDisabled((context) => setDoc(doc(context.firestore(), "vaults/" + account), { texts: entries }));
  const owner = db(account);
  const vault = createVaultStore(owner, account);
  let checks = 0;
  await vault.migrateLegacy(() => ++checks <= 2);
  const items = collection(owner, "vaults/" + account + "/snippets");
  assert.equal((await getDocs(items)).size, 8);
  await Promise.all([vault.migrateLegacy(), createVaultStore(db(account), account).migrateLegacy()]);
  assert.equal((await getDocs(items)).size, 10);
  const legacyRef = ref(owner, account, "legacy-0");
  const before = { ...(await getDoc(legacyRef)).data(), id: legacyRef.id };
  await vault.change(before, { nickname: "Edited" });
  await assert.rejects(vault.change(before, { nickname: "Stale" }), /changed on another device/);
  const after = { ...(await getDoc(legacyRef)).data(), id: legacyRef.id };
  await vault.change(after, { deleted: true, deletedAt: 100 });
  await vault.remove({ ...after, deleted: true, revision: after.revision + 1 });
  await vault.migrateLegacy();
  assert.equal((await getDocs(items)).size, 9);
  assert.equal((await getDoc(legacyRef)).exists(), false);
  assert.equal((await vault.readLegacy()).length, 10);
});
