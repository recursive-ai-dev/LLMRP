// ============================================================
// UNDEAD LEGION — INTEGRATION TESTS
// "Test thrice. Patch once. Survey before you charge."
//
// Spawns every character MCP server over stdio, exercises the
// new capabilities, and verifies cross-character interoperability
// through the Legion Relay. Persistence is verified across restarts.
// ============================================================

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHarness, SERVERS, type Harness } from "../src/harness.js";

let harness: Harness;
let dataDir: string;

before(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "llmrp-legion-"));
  harness = await createHarness(dataDir);
});

after(async () => {
  await harness.closeAll();
  rmSync(dataDir, { recursive: true, force: true });
});

// ── Tool manifests ──────────────────────────────────────────────────────

for (const spec of Object.values(SERVERS)) {
  test(`${spec.key}: exposes its full weapon rack`, async () => {
    const tools = await harness.listTools(spec.key);
    for (const expected of spec.expectedTools) {
      assert.ok(tools.includes(expected), `${spec.key} missing tool: ${expected} (has: ${tools.join(", ")})`);
    }
  });
}

// ── Dragon: mission lifecycle ───────────────────────────────────────────

test("dragon: mission lifecycle — sign, report, status, close", async () => {
  const sig = await harness.call("dragon", "dragon_issue_mission_signature", {
    name: "Purge the Duplicate Writes",
    objectives: ["Fix the duplicate order bug", "Verify the regression tests", "Document the release"],
    complexity_estimate: "high",
  });
  assert.ok(sig.mission_id);
  assert.equal(sig.status, "ACTIVE");
  // Keyword routing: bug+fix → Berserker, verify → Hound, document → Bard.
  const roles = sig.workstreams.map((w: any) => w.role);
  assert.ok(roles.includes("Berserker"));
  assert.ok(roles.includes("Hound"));
  assert.ok(roles.includes("Bard"));
  assert.ok(roles.includes("Dragon"));

  const progress = await harness.call("dragon", "dragon_report_progress", {
    mission_id: sig.mission_id,
    role: "Berserker",
    status: "COMPLETE",
    notes: "Null pointer purged at UserService.kt:142",
  });
  assert.equal(progress.workstream.status, "COMPLETE");

  const status = await harness.call("dragon", "dragon_legion_status", {});
  assert.ok(status.mission_board.length >= 1);
  assert.ok(status.relay_stats.total >= 1); // the sign broadcast

  const closed = await harness.call("dragon", "dragon_close_mission", {
    mission_id: sig.mission_id,
    outcome: "SUCCESS",
    summary: "Duplicate writes eliminated; idempotency guard restored.",
  });
  assert.equal(closed.outcome, "SUCCESS");
});

// ── Archivist: institutional memory + persistence across restart ────────

test("archivist: record → recall → autopsy cites prior art, surviving restart", async () => {
  const rec = await harness.call("archivist", "library_record", {
    title: "The Rot in the Vault",
    body: "Byzantine fault in the consensus layer traced to clock drift during leader election.",
    kind: "incident",
    tags: ["consensus", "clock-drift"],
    importance: 0.9,
  });
  assert.ok(rec.record_id);

  // Restart the server — the vault must outlive the process.
  await harness.restart("archivist");

  const recalled = await harness.call("archivist", "library_recall", {
    query: "consensus clock drift",
  });
  assert.ok(recalled.results.length >= 1);
  assert.equal(recalled.results[0].title, "The Rot in the Vault");

  const autopsy = await harness.call("archivist", "library_autopsy", {
    tome_id: "consensus-service-v2",
    symptoms: ["leader election stalls", "clock drift observed"],
  });
  assert.ok(autopsy.prior_art.length >= 1);
  assert.ok(autopsy.institutional_memory_loss.startsWith("Low"));
});

// ── Bard: deterministic semantic hunt + saga weaving ────────────────────

test("bard: semantic hunt is deterministic and grounded, not random", async () => {
  const open = await harness.call("bard", "bard_open_chronicle", {
    codebase_description: "Order processing service",
    chronicle_type: "semantic_hunt",
  });
  const artifacts = [
    { filename: "payments/settle.ts", code: "export function settleInvoice(invoice) { charge(invoice.card); }" },
    { filename: "orders/create.ts", code: "export function createOrder(cart) { validate(cart); persist(cart); }" },
    { filename: "ui/theme.ts", code: "export const theme = { dark: true, accent: 'red' };" },
  ];
  const hunt = await harness.call("bard", "bard_semantic_hunt", {
    session_id: open.session_id,
    query: "create order from shopping cart",
    artifacts,
    threshold: 0.1,
  });
  assert.equal(hunt.matches.length >= 1, true);
  assert.equal(hunt.matches[0].filename, "orders/create.ts");

  // Determinism: same hunt twice → identical scores.
  const again = await harness.call("bard", "bard_semantic_hunt", {
    session_id: open.session_id,
    query: "create order from shopping cart",
    artifacts,
    threshold: 0.1,
  });
  assert.deepEqual(hunt.matches.map((m: any) => m.match_score), again.matches.map((m: any) => m.match_score));
});

test("bard: weaves the legion saga from relay traffic", async () => {
  const saga = await harness.call("bard", "bard_weave_legion_saga", {});
  assert.ok(saga.messages_woven >= 1); // dragon's mission broadcast reached the relay
  assert.ok(saga.saga.includes("LEGION SAGA"));
});

// ── Hound: verification heuristics + contradictions ─────────────────────

test("hound: verifies claims with evidence anchoring and flags contradictions", async () => {
  const artifact = [
    "function write(order) {",
    "  const idem_key = order.idempotency_key();",
    "  if (exists(idem_key)) return 'AlreadyExists';",
    "  insert(order);",
    "}",
    "test('no duplicate writes at the order boundary', () => expect(write(o)).toBe('AlreadyExists'));",
  ].join("\n");

  const ledger = await harness.call("hound", "hound_verify_claims", {
    artifact,
    claims: [
      "The idempotency key prevents duplicate writes at the order boundary",
      "The system is guaranteed to never lose any data ever",
    ],
  });
  assert.equal(ledger.total_claims, 2);
  const claims = ledger.matrix.map((m: any) => m.claim);
  const grounded = ledger.matrix[claims.indexOf("The idempotency key prevents duplicate writes at the order boundary")];
  const absolutist = ledger.matrix[claims.indexOf("The system is guaranteed to never lose any data ever")];
  assert.equal(grounded.status, "VERIFIED");
  assert.notEqual(absolutist.status, "VERIFIED");

  const scout = await harness.call("hound", "hound_contradiction_scout", {
    claims: [
      "The cache always returns fresh data immediately",
      "The cache never returns fresh data immediately",
    ],
  });
  assert.ok(scout.contradictions.length >= 1);
});

// ── Hexweaver: grimoire rule engine ─────────────────────────────────────

test("hexweaver: scry finds fatal secrets, binds wards, plans excision", async () => {
  const code = [
    "const config = {",
    "  api_key: 'sk-live-abcdef123456',",
    "};",
    "function run() {",
    "  try { execute(); } catch (e) {}",
    "  console.log('debug');",
    "}",
  ].join("\n");

  const report = await harness.call("hexweaver", "hexweaver_scry_code", {
    code,
    language: "typescript",
  });
  assert.ok(report.anomalies_detected >= 3);
  assert.ok(report.severity_counts.fatal >= 1); // hardcoded secret
  assert.ok(report.severity_counts.critical >= 1); // silent devouring

  const wards = await harness.call("hexweaver", "hexweaver_bind_wards", {
    session_id: report.scry_session_id,
  });
  assert.ok(wards.ward_bindings.length >= 2);
  assert.ok(wards.ward_bindings.some((w: any) => w.ward.length > 0));

  const excision = await harness.call("hexweaver", "hexweaver_excise", {
    code,
    target: "silent-devouring",
    language: "typescript",
  });
  assert.equal(excision.target_rule, "silent-devouring");
  assert.ok(excision.regions.length >= 1);
});

// ── Warlock: branch exploration + assumption excavation + pacts ─────────

test("warlock: branches respond to constraints; assumptions are excavated", async () => {
  const explore = await harness.call("warlock", "warlock_explore_branches", {
    problem: "Order platform for a small team that needs fast delivery",
    constraints: ["small team", "fast delivery", "low cost"],
  });
  assert.equal(explore.branches_explored, 6);
  // Small-team constraints should favor the Modular Monolith.
  assert.equal(explore.recommendation, "Modular Monolith");

  const excav = await harness.call("warlock", "warlock_excavate_assumptions", {
    design:
      "The database will handle concurrent writes without locking issues. " +
      "We assume network latency between services is negligible. " +
      "The system is guaranteed to support 10 million users.",
    target_scale: "100x",
  });
  assert.ok(excav.total_assumptions >= 2);
  assert.ok(excav.high_risk_count >= 1);
});

// ── Cross-character interoperability (Legion Relay) ─────────────────────

test("relay: Berserker → Bard battle report (Debug-Chronicle Loop)", async () => {
  const filed = await harness.call("berserker", "berserker_file_battle_report", {
    title: "Null pointer purged in UserService",
    body: "Shard 2 identified lazy-init race. Eager initialization restored. Ritual law recorded.",
  });
  assert.equal(filed.dispatched_to, "bard");

  const inbox = await harness.call("bard", "bard_legion_inbox", { status: "pending" });
  assert.ok(inbox.messages.some((m: any) => m.title === "Null pointer purged in UserService"));
});

test("relay: Warlock → Hound design pact (Design-Verification Gate)", async () => {
  const pact = await harness.call("warlock", "warlock_weave_pact", {
    problem: "Choose persistence architecture for the order service",
    chosen_branch: "Modular Monolith",
    rationale: "Small team; boundary enforcement via module linting",
    rejected_branches: ["Microservices"],
    send_to_hound: true,
  });
  assert.equal(pact.dispatched_to_hound, true);

  const inbox = await harness.call("hound", "hound_legion_inbox", { status: "pending" });
  assert.ok(inbox.messages.some((m: any) => m.type === "design_pact"));
});

test("relay: Dragon broadcast reaches the whole Legion", async () => {
  await harness.call("dragon", "dragon_mission_directive", {
    title: "All hands: audit the auth module",
    body: "Every workstream reports findings to the Dragon by week's end.",
    to: "legion",
  });
  const hexInbox = await harness.call("hexweaver", "hexweaver_legion_inbox", {});
  assert.ok(hexInbox.messages.some((m: any) => m.title.includes("auth module")));
  const warlockInbox = await harness.call("warlock", "warlock_legion_inbox", {});
  assert.ok(warlockInbox.messages.some((m: any) => m.title.includes("auth module")));
});

test("relay: messages survive server restarts (persistent mailbox)", async () => {
  await harness.restart("bard");
  const inbox = await harness.call("bard", "bard_legion_inbox", {});
  assert.ok(inbox.messages.some((m: any) => m.title === "Null pointer purged in UserService"));
});

// ── Architect: persistent synthesis archive ─────────────────────────────

test("architect: archives and recalls syntheses (Strategy + Memory)", async () => {
  const archived = await harness.call("architect", "architect_archive_synthesis", {
    title: "Delay-churn causality review",
    summary:
      "Correlation between shipping delays and churn is real but causality unverified. " +
      "Confidence 45%. Recommend expedited-shipping experiment before $50M investment.",
    tags: ["supply-chain", "causality"],
    send_to_archivist: true,
  });
  assert.ok(archived.raw.includes("SYNTHESIS ARCHIVED"));

  const recalled = await harness.call("architect", "architect_recall_synthesis", {
    query: "shipping delays churn causality",
  });
  assert.ok(recalled.raw.includes("Delay-churn causality review"));

  // The Archivist received the archive through the relay (Strategy + Memory).
  const inbox = await harness.call("archivist", "archivist_legion_inbox", {});
  assert.ok(inbox.messages.some((m: any) => m.type === "synthesis_archive"));
});

// ── Berserker: the restored weapon rack works through MCP ───────────────

test("berserker: direct strike through MCP produces the shard plan", async () => {
  const out = await harness.call("berserker", "berserker_direct_strike", {
    code: "app.post('/orders', async (req, res) => { const o = req.body as any; await process(o.id); });",
    error_message: "TypeError: Cannot read properties of undefined (reading 'id')",
    language: "typescript",
  });
  assert.equal(out.shard_plan.length, 6);
  assert.ok(out.primary_hypothesis.length > 0);
  assert.ok(out.forge_analysis.includes("SEMANTIC FORGE"));
});
