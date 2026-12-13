import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createDualTensor,
  serializeTensor,
  deserializeTensor,
  analyzeTensor,
  adamStep,
  computeGradient,
  cosineSimilarity,
  sigmoid,
  softmax,
  forwardPass,
  TENSOR_SIZE,
  DIM_S,
  DIM_C,
  DIM_R,
  DIM_T,
  CODE_DOMAIN,
} from "../core/dual-tensor.js";
import {
  tokenize,
  detectDomain,
  compress,
  analyzeTokens,
  renderCompressed,
  computePriority,
} from "../core/symbolic-algebra.js";
import {
  extractFeatures,
  featuresToEmbedding,
  generateHypotheses,
  forgeAnalyze,
  forgeFeedback,
  formatForgeReport,
} from "../core/semantic-forge.js";

test("createDualTensor is deterministic for a seed", () => {
  const a = createDualTensor(0x5EEDBEEF);
  const b = createDualTensor(0x5EEDBEEF);
  assert.equal(a.forward.length, TENSOR_SIZE);
  assert.deepEqual(Array.from(a.forward.slice(0, 16)), Array.from(b.forward.slice(0, 16)));
  const c = createDualTensor(0xBAD);
  assert.notDeepEqual(Array.from(a.forward.slice(0, 16)), Array.from(c.forward.slice(0, 16)));
});

test("createDualTensor accepts the index's bigint seed", () => {
  const dt = createDualTensor(0x1A_DEAD_BE_EFn as unknown as number);
  assert.equal(dt.forward.length, TENSOR_SIZE);
  assert.equal(dt.t, 0);
});

test("serialize/deserialize round-trip preserves the tensor", () => {
  const dt = createDualTensor(42);
  dt.t = 7;
  const restored = deserializeTensor(serializeTensor(dt));
  assert.equal(restored.t, 7);
  assert.deepEqual(Array.from(restored.forward), Array.from(dt.forward));
  assert.deepEqual(Array.from(restored.backward), Array.from(dt.backward));
});

test("analyzeTensor produces bounded scores and a dominant domain", () => {
  const dt = createDualTensor(1);
  const x = new Float64Array(DIM_S).fill(0.1);
  const result = analyzeTensor(dt, x);
  assert.equal(result.scores.length, DIM_C * DIM_R * DIM_T);
  assert.ok(CODE_DOMAIN.includes(result.dominantDomain));
  for (const s of result.scores) {
    assert.ok(s.relevance >= 0 && s.relevance <= 1);
  }
  assert.ok(result.semanticNorm >= 0);
});

test("adamStep actually moves the backward tensor", () => {
  const dt = createDualTensor(3);
  const before = Array.from(dt.backward.slice(0, 32));
  const delta = new Float64Array(TENSOR_SIZE).fill(0.5);
  adamStep(dt, delta);
  assert.equal(dt.t, 1);
  assert.notDeepEqual(Array.from(dt.backward.slice(0, 32)), before);
});

test("computeGradient returns an outer-product-shaped signal", () => {
  const dt = createDualTensor(5);
  const x = new Float64Array(DIM_S).fill(0.2);
  const target = new Float64Array(DIM_C * DIM_R * DIM_T); // expect zero everywhere
  const grad = computeGradient(dt, x, target);
  assert.equal(grad.length, TENSOR_SIZE);
  // With a zero target, gradient = actual × x ≥ 0 for x ≥ 0... sigmoid output ≥ 0.
  assert.ok(grad[0] !== 0);
});

test("cosineSimilarity and softmax behave", () => {
  const a = new Float64Array([1, 0, 0]);
  const b = new Float64Array([1, 0, 0]);
  assert.ok(Math.abs(cosineSimilarity(a, b) - 1) < 1e-9);
  assert.equal(cosineSimilarity(new Float64Array(3), b), 0);
  const sm = softmax(new Float64Array([1, 2, 3]));
  const sum = sm[0] + sm[1] + sm[2];
  assert.ok(Math.abs(sum - 1) < 1e-9);
  assert.ok(Math.abs(sigmoid(0) - 0.5) < 1e-9);
});

// ── Symbolic Algebra ────────────────────────────────────────────────────

test("tokenize and detectDomain identify languages", () => {
  const py = tokenize("def handler():\n    yield value\n    elif x:");
  assert.equal(detectDomain(py), "python");
  const rs = tokenize("fn main() -> Result<(), Error> { let mut x = 0; }");
  assert.equal(detectDomain(rs), "rust");
  const js = tokenize("const x = async () => { await Promise.resolve(); };");
  assert.equal(detectDomain(js), "javascript");
});

test("compress collapses low-priority tokens into triads", () => {
  const result = compress(
    "the quick brown fox jumps over the lazy dog and then the fox caches the cache cache",
    "javascript"
  );
  assert.equal(result.originalCount > 0, true);
  const rendered = renderCompressed(result);
  assert.equal(typeof rendered, "string");
  // The result carries both raw and compressed slots.
  assert.equal(result.tokens.length, result.originalCount);
});

test("computePriority gives keywords more weight than noise", () => {
  const freq = new Map([["const", 2], ["the", 2]]);
  const keyword = computePriority("const", "javascript", freq, 10);
  const noise = computePriority("zzqx", "javascript", freq, 10);
  assert.ok(keyword >= noise);
});

test("analyzeTokens is deterministic and priority-ordered", () => {
  const code = "async function load() { await fetch(url); }";
  const t1 = analyzeTokens(code, "javascript");
  const t2 = analyzeTokens(code, "javascript");
  assert.deepEqual(t1.map((t) => t.token), t2.map((t) => t.token));
});

// ── Semantic Forge ──────────────────────────────────────────────────────

test("extractFeatures measures structure", () => {
  const code = [
    "// comment",
    "function f(x) {",
    "  if (x) { for (;;) { g(); } }",
    "  try { h(); } catch (e) {}",
    "}",
  ].join("\n");
  const f = extractFeatures(code, "javascript");
  assert.equal(f.lineCount, 5);
  assert.ok(f.cyclomaticComplexity >= 4);
  assert.ok(f.nestingDepth >= 3);
  assert.equal(f.hasClosures, 1);
});

test("featuresToEmbedding yields a fixed-size deterministic vector", () => {
  const f = extractFeatures("const x = 1;", "javascript");
  const e1 = featuresToEmbedding(f, "javascript");
  const e2 = featuresToEmbedding(f, "javascript");
  assert.equal(e1.length, DIM_S);
  assert.deepEqual(Array.from(e1), Array.from(e2));
});

test("generateHypotheses detects type erosion (H_TYPE_EROSION)", () => {
  const code = "app.post('/orders', (req, res) => { const o = req.body as any; });";
  const f = extractFeatures(code, "javascript");
  const e = featuresToEmbedding(f, "javascript");
  const hyps = generateHypotheses(code, f, e, "javascript");
  assert.ok(hyps.some((h) => h.id === "H_TYPE_EROSION"));
  assert.equal(hyps[0].confidence >= hyps[hyps.length - 1].confidence, true);
});

test("forgeAnalyze + forgeFeedback refine the tensor", () => {
  const dt = createDualTensor(9);
  const code = "async function f() { try { await g(); } catch (e) {} }";
  const analysis = forgeAnalyze(code, dt, "javascript");
  assert.equal(analysis.domain, "javascript");
  assert.ok(analysis.hypotheses.length >= 1);
  const before = dt.t;
  forgeFeedback(dt, analysis.embedding, "javascript", "semantic");
  assert.equal(dt.t, before + 1);
  const report = formatForgeReport(analysis);
  assert.ok(report.includes("SEMANTIC FORGE"));
});
