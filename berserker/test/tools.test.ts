import { test } from "node:test";
import assert from "node:assert/strict";
import {
  directStrike,
  exceptionHarvest,
  temporalBacktrack,
  dependencySeverance,
  councilOfBlades,
  chainVerify,
  forgeSemantic,
} from "../tools/berserker-tools.js";
import { createDualTensor } from "../core/dual-tensor.js";

const BUGGY_CODE = `
app.post('/orders', async (req, res) => {
  const order = req.body as any;
  await processOrder(order.id);
});
`;

test("directStrike produces the six-shard plan and a named curse", () => {
  const dt = createDualTensor(11);
  const out = directStrike(
    {
      code: BUGGY_CODE,
      error_message: "TypeError: Cannot read properties of undefined (reading 'id')",
      language: "typescript",
    },
    dt
  );
  assert.equal(out.shard_plan.length, 6);
  assert.equal(out.shard_plan[0].shard_id, 1);
  assert.ok(out.primary_hypothesis.length > 0);
  assert.ok(out.negative_exemplar.what_a_misguided_ghoul_would_do.length > 0);
  assert.ok(["low", "medium", "high", "critical"].includes(out.patch_sketch.risk_level));
  assert.ok(out.verification_ritual.length >= 4);
  assert.ok(out.forge_analysis.includes("SEMANTIC FORGE"));
  assert.ok(out.berserker_voice.includes("shard"));
  // The tensor refines on every strike.
  assert.equal(dt.t, 1);
});

test("exceptionHarvest parses JS frames and finds the root cause frame", () => {
  const trace = [
    "TypeError: Cannot read property 'id' of undefined",
    "    at processOrder (/app/src/orders/service.ts:42:19)",
    "    at handler (/app/src/orders/routes.ts:10:11)",
    "    at Layer.handle [as handle_request] (/app/node_modules/express/lib/router/layer.js:95:5)",
  ].join("\n");
  const out = exceptionHarvest({ stack_trace: trace, language: "typescript" });
  assert.equal(out.frames.length, 3);
  assert.equal(out.frames[2].is_library, true);
  assert.equal(out.root_cause_frame?.function_name, "processOrder");
  assert.ok(out.necrotic_source.includes("service.ts:42"));
  assert.ok(out.causal_chain.length === 3);
});

test("exceptionHarvest parses Python traces (deepest = last user frame)", () => {
  const trace = [
    "Traceback (most recent call last):",
    '  File "/app/main.py", line 10, in <module>',
    "    run()",
    '  File "/app/worker.py", line 42, in run',
    "    raise ValueError('boom')",
  ].join("\n");
  const out = exceptionHarvest({ stack_trace: trace });
  assert.equal(out.frames.length, 2);
  assert.equal(out.root_cause_frame?.function_name, "run");
  assert.ok(out.necrotic_source.includes("worker.py:42"));
});

test("temporalBacktrack ranks corruption signals by risk", () => {
  const diff = [
    "--- a/src/orders/write.rs",
    "+++ b/src/orders/write.rs",
    "-    if orders::exists_by_idempotency_key(db, &idem_key).await? { return Ok(AlreadyExists); }",
    "+    orders::write(db, order).await?;",
    "+    retry_write(db, order);",
  ].join("\n");
  const out = temporalBacktrack({
    diff_or_changelog: diff,
    symptom_description: "duplicate records appear under load after retries",
  });
  assert.ok(out.corruption_signals.length >= 1);
  assert.ok(out.corruption_signals[0].risk_score >= 0.7);
  assert.ok(out.most_likely_introduction_point.length > 0);
  assert.ok(out.rollback_strategy.length > 0);
  // The idempotency deletion is the loudest signal for duplication symptoms.
  const top = out.corruption_signals[0];
  assert.ok(top.risk_score >= 0.7);
});

test("dependencySeverance audits package.json and names severance targets", () => {
  const pkg = JSON.stringify({
    dependencies: { lodash: "^4.0.0", axios: "^1.0.0", "left-pad": "^1.0.0" },
    devDependencies: { vitest: "^1.0.0" },
  });
  const out = dependencySeverance({
    package_json_or_cargo_toml: pkg,
    language: "javascript",
    code_using_deps: "import axios from 'axios';",
  });
  const names = out.dependencies.map((d) => d.name).sort();
  assert.deepEqual(names, ["axios", "left-pad", "lodash", "vitest"]);
  const leftPad = out.dependencies.find((d) => d.name === "left-pad")!;
  assert.equal(leftPad.used_in_code, false);
  assert.ok(out.severance_targets.includes("left-pad"));
  const lodash = out.dependencies.find((d) => d.name === "lodash")!;
  assert.ok(lodash.native_alternative?.includes("Native"));
  assert.ok(out.total_risk_score > 0);
});

test("dependencySeverance parses Cargo.toml and requirements.txt", () => {
  const cargo = "[dependencies]\nserde = \"1.0\"\ntokio = { version = \"1\" }\n";
  const out = dependencySeverance({
    package_json_or_cargo_toml: cargo,
    language: "rust",
    code_using_deps: "use serde::Serialize;",
  });
  assert.ok(out.dependencies.some((d) => d.name === "serde"));
  assert.ok(out.dependencies.some((d) => d.name === "tokio"));

  const reqs = "requests==2.31.0\n# comment\nflask>=2.0\n";
  const out2 = dependencySeverance({
    package_json_or_cargo_toml: reqs,
    language: "python",
    code_using_deps: "import requests",
  });
  assert.ok(out2.dependencies.some((d) => d.name === "requests"));
  assert.ok(out2.dependencies.some((d) => d.name === "flask"));
});

test("councilOfBlades convenes, elects a winner, and records dissent", () => {
  const dt = createDualTensor(13);
  const out = councilOfBlades(
    {
      problem_statement:
        "Intermittent duplicate writes under concurrent load. async workers share a database row with no lock.",
      code: "async function write(row) { await db.write(row); }",
      max_hypotheses: 4,
    },
    dt
  );
  assert.ok(out.hypotheses.length >= 2);
  assert.ok(out.hypotheses.length <= 4);
  assert.equal(out.winning_hypothesis, out.hypotheses[0]);
  assert.ok(out.dissent.length > 0);
  assert.ok(out.consensus_path.length >= 4);
  for (const h of out.hypotheses) {
    assert.ok(h.confidence >= 0 && h.confidence <= 1);
  }
});

test("chainVerify flags absolutist unanchored claims", () => {
  const out = chainVerify({
    claim: "This fix is guaranteed to always prevent all duplicate writes forever.",
    code: "function write(row) { db.insert(row); }",
  });
  assert.equal(out.draft_claim.length > 0, true);
  assert.ok(out.verification_questions.length >= 5);
  assert.equal(out.independent_answers.length, out.verification_questions.length);
  // Absolutist claim with little anchoring must not come back fully verified.
  assert.notEqual(out.final_verdict, "verified");
  assert.ok(out.revised_claim.length > 0);
});

test("chainVerify verifies an anchored, falsifiable claim", () => {
  const out = chainVerify({
    claim: "The idempotency key prevents duplicate writes at the order boundary",
    code: [
      "function write(order) {",
      "  const idem_key = order.idempotency_key();",
      "  if (exists(idem_key)) return 'AlreadyExists';",
      "  insert(order);",
      "}",
      "test('no duplicate writes', () => expect(write(o)).toBe('AlreadyExists'));",
    ].join("\n"),
    verification_tests: ["no duplicate writes"],
  });
  assert.ok(["verified", "partially_verified"].includes(out.final_verdict));
  assert.ok(out.confidence_delta > 0);
});

test("forgeSemantic returns the true shape of the code", () => {
  const dt = createDualTensor(17);
  const out = forgeSemantic(
    {
      code: BUGGY_CODE,
      language: "typescript",
      task: "full",
    },
    dt
  );
  assert.equal(out.domain, "javascript");
  assert.ok(out.top_tensor_scores.length === 8);
  assert.ok(out.compressed_form.length > 0);
  assert.ok(out.token_analysis.length > 0);
  assert.ok(out.features_summary.cyclomatic_complexity !== undefined);
  assert.ok(out.berserker_voice.includes("forge"));
});
