import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LegionRelay, BROADCAST } from "../src/relay.js";

function tempRoot(): string {
  return mkdtempSync(join(tmpdir(), "llmrp-relay-"));
}

test("LegionRelay dispatch/fetch/ack round-trip survives restart", () => {
  const root = tempRoot();
  try {
    const relay = new LegionRelay({ root });
    const msg = relay.dispatch({
      from: "berserker",
      to: "bard",
      type: "battle_report",
      title: "Null pointer purged",
      body: "UserService.kt:142 — eager init restored.",
    });
    assert.equal(msg.status, "pending");

    // Restart persistence.
    const reborn = new LegionRelay({ root });
    const inbox = reborn.fetch({ for: "bard" });
    assert.equal(inbox.length, 1);
    assert.equal(inbox[0].from, "berserker");

    assert.equal(reborn.ack(msg.id), true);
    assert.equal(reborn.ack(msg.id), false); // already acknowledged
    const pending = reborn.fetch({ for: "bard", status: "pending" });
    assert.equal(pending.length, 0);

    // Third restart: acknowledgement persists too.
    const third = new LegionRelay({ root });
    assert.equal(third.fetch({ for: "bard", status: "acknowledged" }).length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("LegionRelay broadcasts reach everyone; inbox isolation holds", () => {
  const root = tempRoot();
  try {
    const relay = new LegionRelay({ root });
    relay.dispatch({
      from: "dragon",
      to: BROADCAST,
      type: "mission_directive",
      title: "Mission signed",
      body: "All workstreams report to the Dragon.",
    });
    relay.dispatch({
      from: "warlock",
      to: "hound",
      type: "design_pact",
      title: "Modular monolith pact",
      body: "Verify boundary enforcement.",
    });

    assert.equal(relay.fetch({ for: "hound" }).length, 2); // own + broadcast
    assert.equal(relay.fetch({ for: "bard" }).length, 1); // broadcast only
    assert.equal(relay.fetch({ for: "hound", type: "design_pact" }).length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("LegionRelay threads correlate messages", () => {
  const root = tempRoot();
  try {
    const relay = new LegionRelay({ root });
    relay.dispatch({
      from: "architect", to: "archivist", type: "synthesis_archive",
      title: "Part 1", body: "a", correlation_id: "thread-1",
    });
    relay.dispatch({
      from: "archivist", to: "architect", type: "synthesis_ack",
      title: "Part 2", body: "b", correlation_id: "thread-1",
    });
    relay.dispatch({
      from: "hound", to: "bard", type: "verification_request",
      title: "Unrelated", body: "c",
    });
    assert.equal(relay.thread("thread-1").length, 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("LegionRelay stats aggregate by sender and type", () => {
  const root = tempRoot();
  try {
    const relay = new LegionRelay({ root });
    relay.dispatch({ from: "hound", to: "bard", type: "verification_request", title: "t1", body: "b" });
    relay.dispatch({ from: "hound", to: "bard", type: "verification_request", title: "t2", body: "b" });
    relay.dispatch({ from: "bard", to: "hound", type: "verification_reply", title: "t3", body: "b" });
    const stats = relay.stats();
    assert.equal(stats.total, 3);
    assert.equal(stats.pending, 3);
    assert.equal(stats.by_from["hound"], 2);
    assert.equal(stats.by_type["verification_request"], 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("LegionRelay fetch respects include_sent", () => {
  const root = tempRoot();
  try {
    const relay = new LegionRelay({ root });
    relay.dispatch({ from: "bard", to: "hound", type: "chronicle_request", title: "t", body: "b" });
    assert.equal(relay.fetch({ for: "bard" }).length, 0);
    assert.equal(relay.fetch({ for: "bard", include_sent: true }).length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
