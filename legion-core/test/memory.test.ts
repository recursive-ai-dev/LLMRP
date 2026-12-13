import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync, readFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MemoryVault, recencyScore, textOverlap, tokenizeSimple } from "../src/memory.js";

function tempRoot(): string {
  return mkdtempSync(join(tmpdir(), "llmrp-vault-"));
}

test("MemoryVault remembers and recalls records across instances (persistence)", () => {
  const root = tempRoot();
  try {
    const vault = new MemoryVault({ root, namespace: "archivist" });
    vault.remember({
      kind: "tome",
      title: "The Rot in the Vault",
      body: "Byzantine fault in the consensus layer traced to clock drift.",
      tags: ["incident", "consensus"],
      importance: 0.9,
    });
    assert.equal(vault.count(), 1);

    // New instance — simulates a server restart.
    const reborn = new MemoryVault({ root, namespace: "archivist" });
    assert.equal(reborn.count(), 1);
    const hits = reborn.recall({ text: "consensus clock" });
    assert.equal(hits.length, 1);
    assert.equal(hits[0].title, "The Rot in the Vault");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("MemoryVault namespaces are isolated per character", () => {
  const root = tempRoot();
  try {
    const bard = new MemoryVault({ root, namespace: "bard" });
    const hound = new MemoryVault({ root, namespace: "hound" });
    bard.remember({ kind: "chronicle", title: "Saga of the Failed Deploy", body: "x" });
    assert.equal(bard.count(), 1);
    assert.equal(hound.count(), 0);
    assert.ok(existsSync(join(root, "bard", "memory.jsonl")));
    assert.ok(!existsSync(join(root, "hound", "memory.jsonl")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("MemoryVault recall ranks by relevance, importance, and recency", () => {
  const root = tempRoot();
  try {
    const vault = new MemoryVault({ root, namespace: "test" });
    vault.remember({
      kind: "law",
      title: "Retries without idempotency",
      body: "Retries without idempotency guarantees produce duplicates.",
      tags: ["ritual-law"],
      importance: 0.95,
    });
    vault.remember({
      kind: "note",
      title: "Lunch menu",
      body: "Soup and bread in the great hall.",
      importance: 0.1,
    });
    const hits = vault.recall({ text: "idempotency retries duplicates" });
    assert.equal(hits[0].title, "Retries without idempotency");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("MemoryVault update supersedes and forget removes", () => {
  const root = tempRoot();
  try {
    const vault = new MemoryVault({ root, namespace: "test" });
    const rec = vault.remember({ kind: "note", title: "Draft", body: "old" });
    const updated = vault.update(rec.id, { title: "Final", body: "new" });
    assert.equal(updated?.title, "Final");
    assert.equal(vault.get(rec.id)?.body, "new");

    assert.equal(vault.forget(rec.id), true);
    assert.equal(vault.count(), 0);
    assert.equal(vault.forget(rec.id), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("MemoryVault prunes beyond maxRecords keeping highest value", () => {
  const root = tempRoot();
  try {
    const vault = new MemoryVault({ root, namespace: "test", maxRecords: 3 });
    for (let i = 0; i < 6; i++) {
      vault.remember({
        kind: "note",
        title: `Note ${i}`,
        body: "b",
        importance: i / 10,
      });
    }
    assert.equal(vault.count(), 3);
    // Highest importance (0.5 → Note 5) must survive.
    const titles = vault.recall({ limit: 10 }).map((r) => r.title);
    assert.ok(titles.includes("Note 5"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("MemoryVault tolerates corrupted lines in the vault file", () => {
  const root = tempRoot();
  try {
    const vault = new MemoryVault({ root, namespace: "test" });
    vault.remember({ kind: "note", title: "Valid", body: "v" });
    const file = join(root, "test", "memory.jsonl");
    const raw = readFileSync(file, "utf-8");
    // Corrupt: garbage line + a truncated JSON line.
    appendFileSync(file, "NOT JSON\n{\"id\": \"trunc");
    const reborn = new MemoryVault({ root, namespace: "test" });
    assert.equal(reborn.count(), 1);
    assert.equal(reborn.recall({})[0].title, "Valid");
    void raw;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("recencyScore decays with age", () => {
  const now = Date.now();
  assert.ok(recencyScore(new Date(now).toISOString(), now) > 0.99);
  assert.ok(recencyScore(new Date(now - 86_400_000 * 30).toISOString(), now) < 0.5);
  assert.equal(recencyScore("not-a-date", now), 0);
});

test("textOverlap and tokenizeSimple behave deterministically", () => {
  const q = tokenizeSimple("The null pointer in UserService");
  assert.deepEqual(q, ["null", "pointer", "userservice"]);
  const doc = tokenizeSimple("UserService handles the null case for pointers");
  const score = textOverlap(q, doc);
  assert.ok(score > 0.5);
  assert.equal(textOverlap([], doc), 0);
});
