import { test } from "node:test";
import assert from "node:assert/strict";
import {
  tokenize,
  termOverlapScore,
  queryRelevance,
  extractKeywords,
  applyRules,
  severityCounts,
  splitClaims,
  type CursedRule,
} from "../src/text.js";

test("tokenize removes stopwords and normalizes", () => {
  assert.deepEqual(tokenize("The Null Pointer in UserService"), ["null", "pointer", "userservice"]);
});

test("termOverlapScore is symmetric and bounded", () => {
  const a = tokenize("alpha beta gamma");
  const b = tokenize("beta gamma delta");
  const s = termOverlapScore(a, b);
  assert.ok(s > 0 && s < 1);
  assert.equal(termOverlapScore(a, a), 1);
  assert.equal(termOverlapScore([], a), 0);
});

test("queryRelevance rewards anchored terms with light stemming", () => {
  const doc = "The authentication service validates tokens before dispatching requests.";
  assert.ok(queryRelevance("authentication tokens", doc) > 0.9);
  assert.ok(queryRelevance("authentication", "unrelated text about weather") === 0);
  assert.equal(queryRelevance("", doc), 0);
  // Prefix stemming: "validates" vs "validate"
  assert.ok(queryRelevance("validate tokens", doc) > 0.9);
});

test("extractKeywords is deterministic and frequency-aware", () => {
  const text = "cache cache cache latency latency network";
  const k1 = extractKeywords(text, 2);
  const k2 = extractKeywords(text, 2);
  assert.deepEqual(k1, k2);
  assert.equal(k1[0], "cache");
});

test("applyRules finds curses with severity ordering and line numbers", () => {
  const rules: CursedRule[] = [
    {
      id: "weak-ward-any",
      pattern: /:\s*any\b|<any>|\bas any\b/,
      severity: "major",
      category: "type_erosion",
      title: "Weak Ward",
      description: "Type erosion.",
      ward: "Validate at the boundary.",
    },
    {
      id: "mortal-whisper",
      pattern: /console\.log\(/,
      severity: "minor",
      category: "debug_residue",
      title: "Mortal Whisper",
      description: "Debug output.",
      ward: "Remove or route to the logger.",
    },
    {
      id: "empty-catch",
      pattern: /catch\s*(\([^)]*\))?\s*\{\s*\}/,
      severity: "critical",
      category: "swallowed_error",
      title: "Silent Devouring",
      description: "Swallowed exception.",
      ward: "Handle or rethrow.",
    },
  ];
  const code = [
    "function f(x: any) {",
    "  try { g(); } catch (e) {}",
    "  console.log(x);",
    "}",
  ].join("\n");
  const matches = applyRules(code, rules, "typescript");
  assert.equal(matches.length, 3);
  // Critical first.
  assert.equal(matches[0].rule_id, "empty-catch");
  assert.equal(matches[0].line, 2);
  assert.equal(severityCounts(matches).critical, 1);
});

test("splitClaims decomposes prose into verifiable statements", () => {
  const claims = splitClaims(
    "The system is always available. It never loses data under load.\nShort."
  );
  assert.equal(claims.length, 2);
  assert.ok(claims[0].includes("always available"));
});
