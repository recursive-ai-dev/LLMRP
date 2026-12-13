// ============================================================
// THE SEMANTIC FORGE
// "You cannot strike what you cannot name. Name it precisely."
//
// The Forge is the Berserker's sense of smell. It reads code, identifies
// what language, what domain, what patterns — and translates that into a
// semantic vector the dual tensor can consume.
//
// Architecture:
//   1. Feature Extraction: language-specific code pattern detection
//   2. TF-IDF weighted projection into DIM_S semantic space
//   3. Cosine similarity scoring for candidate hypothesis ranking
//   4. Forward/backward propagation for online refinement
//
// No external ML. No ONNX. No Python subprocess.
// Pure TypeScript arithmetic on Float64Array — the Forge shapes its own
// blades from first principles.
// ============================================================

import {
  DIM_S,
  DIM_C,
  DIM_R,
  DIM_T,
  CODE_DOMAIN,
  REASONING_DEPTH,
  cosineSimilarity,
  analyzeTensor,
  adamStep,
  computeGradient,
  type CodeDomain,
  type ReasoningDepth,
  type DualTensor,
  type TensorAnalysisResult,
} from './dual-tensor.js';
import {
  tokenize,
  detectDomain,
  compress,
  type SymbolicCompressionResult,
} from './symbolic-algebra.js';

// ── Types ───────────────────────────────────────────────────────────────

export interface CodeFeatures {
  // Structural
  lineCount: number;
  avgLineLength: number;
  nestingDepth: number;
  functionCount: number;
  classCount: number;
  importCount: number;
  commentDensity: number; // comments / total lines
  cyclomaticComplexity: number; // branches + loops + exception handlers

  // Pattern presence flags [0.0 or 1.0]
  hasAsync: number;
  hasRecursion: number;
  hasGenerics: number;
  hasPointerArithmetic: number;
  hasTypeAnnotations: number;
  hasErrorPropagation: number;
  hasClosures: number;
  hasPatternMatching: number;
  hasConcurrency: number;
  hasLifetimes: number; // Rust-specific
  hasNullCoalescing: number;
  hasDestructuring: number;

  // Complexity signals
  maxIdentifierLength: number;
  uniqueTokenRatio: number; // unique_tokens / total_tokens
  avgTokenEntropy: number; // Shannon entropy of token distribution
}

export interface Hypothesis {
  id: string;
  label: string;
  description: string;
  confidence: number;
  reasoning: ReasoningDepth;
  domain: CodeDomain;
  evidenceTokens: string[];
  contradictions: string[];
  supportScore: number;
  refutationScore: number;
}

export interface SimilarityMatrix {
  values: number[][];
  labels: string[];
  maxPair: [number, number];
  minPair: [number, number];
}

export interface ForgeAnalysis {
  domain: CodeDomain;
  domainConfidence: number; // [0,1]
  features: CodeFeatures;
  embedding: Float64Array;
  tensorResult: TensorAnalysisResult;
  compression: SymbolicCompressionResult;
  hypotheses: Hypothesis[];
  topHypothesis: Hypothesis;
  similarityMatrix: SimilarityMatrix;
}

// ── Feature Extraction ──────────────────────────────────────────────────

export function extractFeatures(code: string, domain: CodeDomain): CodeFeatures {
  const lines = code.split('\n');

  // Comment density
  let commentLines = 0;
  for (const line of lines) {
    if (/^\s*(\/\/|#|\/\*|\*|""")/.test(line)) commentLines++;
  }

  // Cyclomatic complexity approximation = 1 + branches + loops + exception handlers
  const branchMatches = (code.match(/\b(if|elif|else if|else|case|when|match)\b/g) ?? []).length;
  const loopMatches = (code.match(/\b(for|while|loop|do)\b/g) ?? []).length;
  const catchMatches = (code.match(/\b(catch|except|rescue|onError)\b/g) ?? []).length;
  const cyclomatic = 1 + branchMatches + loopMatches + catchMatches;

  // Nesting depth: maximum brace/indent depth
  let nestingDepth = 0;
  let depth = 0;
  for (const ch of code) {
    if (ch === '{') {
      depth++;
      if (depth > nestingDepth) nestingDepth = depth;
    } else if (ch === '}') {
      depth = Math.max(0, depth - 1);
    }
  }

  const tokens = tokenize(code);
  const freq = new Map<string, number>();
  for (const t of tokens) {
    const lower = t.toLowerCase();
    freq.set(lower, (freq.get(lower) ?? 0) + 1);
  }

  // Shannon entropy of token distribution
  let entropy = 0;
  const total = Math.max(tokens.length, 1);
  for (const count of freq.values()) {
    const p = count / total;
    if (p > 0) entropy -= p * Math.log2(p);
  }

  let maxIdentifierLength = 0;
  for (const t of tokens) {
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(t) && t.length > maxIdentifierLength) {
      maxIdentifierLength = t.length;
    }
  }

  const totalLines = Math.max(lines.length, 1);
  const avgLineLength =
    lines.reduce((sum, l) => sum + l.length, 0) / totalLines;

  return {
    lineCount: lines.length,
    avgLineLength,
    nestingDepth,
    functionCount: (code.match(/\b(function|fun|fn|def|func)\b/g) ?? []).length,
    classCount: (code.match(/\b(class|struct|interface|trait|impl|object)\b/g) ?? []).length,
    importCount: (code.match(/\b(import|from|use|require|include|using)\b/g) ?? []).length,
    commentDensity: commentLines / totalLines,
    cyclomaticComplexity: cyclomatic,

    hasAsync: /\b(async|await|Promise|Future|suspend|coroutine|pthread|tokio)\b/.test(code) ? 1 : 0,
    hasRecursion: detectRecursion(code) ? 1 : 0,
    hasGenerics: /[<:][A-Z][A-Za-z0-9_,\s]*[>]|<[TUE]\b|template\s*</.test(code) ? 1 : 0,
    hasPointerArithmetic: /(\+\+|--|->|\*ptr|malloc|free|realloc|&\w+|nullptr)/.test(code) ? 1 : 0,
    hasTypeAnnotations: /:\s*(string|number|boolean|int|float|str|bool|String|Int|Long)\b/.test(code) ? 1 : 0,
    hasErrorPropagation: /(\bthrows\b|\brethrows\b|\?\s*$|\.unwrap\(\)|\bexcept\b|\bcatch\b|Result<)/m.test(code) ? 1 : 0,
    hasClosures: /(=>|\bfunction\b|\blambda\b|\bfn\b|\bdef\b|\{\s*\|)/.test(code) ? 1 : 0,
    hasPatternMatching: /\b(match|when|case|switch)\b/.test(code) ? 1 : 0,
    hasConcurrency: /\b(thread|mutex|lock|atomic|concurren|synchronized|Semaphore|RwLock)\b/i.test(code) ? 1 : 0,
    hasLifetimes: /'[a-z]\b|&'static|<'a>/.test(code) ? 1 : 0,
    hasNullCoalescing: /(\?\?|\|\||\bor\b.*=|Option<|if null|is not None|\?\.\b)/.test(code) ? 1 : 0,
    hasDestructuring: /(\bconst\s*\{|\blet\s*\{|\bval\s*\(|\[.*,.*\]\s*=|\{\s*\w+\s*,)/.test(code) ? 1 : 0,

    maxIdentifierLength,
    uniqueTokenRatio: freq.size / total,
    avgTokenEntropy: entropy,
  };
}

function detectRecursion(code: string): boolean {
  const fnNames = [...code.matchAll(/\b(?:function|fun|fn|def|func)\s+([A-Za-z_][A-Za-z0-9_]*)/g)].map(
    (m) => m[1]
  );
  for (const name of fnNames) {
    const callRe = new RegExp(`\\b${name}\\s*\\(`, 'g');
    const calls = (code.match(callRe) ?? []).length;
    if (calls > 1) return true; // one definition + at least one call
  }
  return false;
}

// ── Feature → Semantic Embedding ────────────────────────────────────────

/**
 * Project features into DIM_S semantic space via deterministic
 * feature hashing: each feature contributes along hashed axes.
 */
export function featuresToEmbedding(
  features: CodeFeatures,
  domain: CodeDomain
): Float64Array {
  // Domain one-hot
  const domainOneHot = CODE_DOMAIN.map((d) => (d === domain ? 1.0 : 0.0));
  const F = new Float64Array([
    features.lineCount / 500,
    features.avgLineLength / 80,
    features.nestingDepth / 10,
    features.functionCount / 20,
    features.classCount / 10,
    features.importCount / 30,
    features.commentDensity,
    features.cyclomaticComplexity / 20,
    features.hasAsync,
    features.hasRecursion,
    features.hasGenerics,
    features.hasPointerArithmetic,
    features.hasTypeAnnotations,
    features.hasErrorPropagation,
    features.hasClosures,
    features.hasPatternMatching,
    features.hasConcurrency,
    features.hasLifetimes,
    features.hasNullCoalescing,
    features.hasDestructuring,
    features.maxIdentifierLength / 40,
    features.uniqueTokenRatio,
    features.avgTokenEntropy / 8,
    ...domainOneHot,
  ]);

  const embedding = new Float64Array(DIM_S);
  for (let i = 0; i < F.length; i++) {
    const v = F[i];
    // Deterministic feature hashing into S dimensions
    const slot = (i * 2654435761) % DIM_S;
    embedding[slot] += v;
    const slot2 = (i * 40503 + 17) % DIM_S;
    embedding[slot2] += v * 0.5;
    const slot3 = (i * 97 + 31) % DIM_S;
    embedding[slot3] += v * 0.25;
  }
  return embedding;
}

// ── Hypothesis Generation ───────────────────────────────────────────────

export function generateHypotheses(
  code: string,
  features: CodeFeatures,
  _embedding: Float64Array,
  domain: CodeDomain
): Hypothesis[] {
  const hypotheses: Hypothesis[] = [];

  const push = (h: Hypothesis) => {
    h.supportScore = h.confidence;
    h.refutationScore = 1 - h.confidence;
    hypotheses.push(h);
  };

  // H1: Complexity Overload
  if (features.cyclomaticComplexity > 10 || features.nestingDepth > 5) {
    push({
      id: 'H_COMPLEXITY',
      label: 'Complexity Overload',
      description:
        'Cyclomatic complexity or nesting depth exceeds safe thresholds. Logic rot is spreading through branching decay.',
      confidence: Math.min((features.cyclomaticComplexity / 20 + features.nestingDepth / 10) / 2, 1),
      reasoning: 'logical',
      domain,
      evidenceTokens: ['cyclomatic', 'nesting', 'branch', 'complexity'],
      contradictions: ['well-structured', 'flat', 'simple'],
      supportScore: 0,
      refutationScore: 0,
    });
  }

  // H2: Memory / Resource Hazard
  if (features.hasPointerArithmetic > 0 || features.hasConcurrency > 0) {
    push({
      id: 'H_MEMORY',
      label: 'Memory / Resource Hazard',
      description:
        'Pointer arithmetic or concurrent resource access detected. Leaks, double-frees, and lock contention breed here.',
      confidence: Math.min(0.4 + 0.2 * features.hasPointerArithmetic + 0.2 * features.hasConcurrency, 1),
      reasoning: 'logical',
      domain,
      evidenceTokens: ['malloc', 'free', 'lock', 'mutex', 'pointer'],
      contradictions: ['gc-managed', 'single-threaded', 'immutable'],
      supportScore: 0,
      refutationScore: 0,
    });
  }

  // H3: Type Erosion
  if (/\bany\b|\bas any\b|<any>|:\s*Any\b|dynamic\b/.test(code)) {
    push({
      id: 'H_TYPE_EROSION',
      label: 'Type Erosion',
      description:
        'Type erasure present at boundaries. The type system is bleeding — untyped data flows where assertions should stand.',
      confidence: 0.72,
      reasoning: 'syntactic',
      domain,
      evidenceTokens: ['any', 'dynamic', 'cast', 'boundary'],
      contradictions: ['strict', 'validated', 'schema'],
      supportScore: 0,
      refutationScore: 0,
    });
  }

  // H4: Async Hazard
  if (features.hasAsync > 0 && features.hasErrorPropagation < 1) {
    push({
      id: 'H_ASYNC',
      label: 'Async Execution Hazard',
      description:
        'Async execution without visible error propagation. Unawaited promises and swallowed rejections lurk in the flow.',
      confidence: 0.68,
      reasoning: 'semantic',
      domain,
      evidenceTokens: ['async', 'await', 'promise', 'future', 'rejection'],
      contradictions: ['awaited', 'try/catch', 'error-handled'],
      supportScore: 0,
      refutationScore: 0,
    });
  }

  // H5: Error Swallowing
  if (/\bcatch\s*(\([^)]*\))?\s*\{\s*\}|\bexcept\s*(\([^)]*\))?\s*:\s*pass\b|catch\s*\{[^}]*\}/.test(code)) {
    push({
      id: 'H_ERROR_SWALLOW',
      label: 'Error Swallowing',
      description:
        'Empty or passive exception handlers detected. Failures are being devoured silently — the bugs will return wearing different names.',
      confidence: 0.85,
      reasoning: 'syntactic',
      domain,
      evidenceTokens: ['catch', 'except', 'pass', 'swallow', 'silent'],
      contradictions: ['rethrow', 'logged', 'handled'],
      supportScore: 0,
      refutationScore: 0,
    });
  }

  // H6: Null Risk
  if (features.hasNullCoalescing > 0 || /\bnull\b|\bundefined\b|\bNone\b|\bNULL\b/.test(code)) {
    push({
      id: 'H_NULL_RISK',
      label: 'Null Propagation Risk',
      description:
        'Nullable values propagate through the code. The null that shows is never the null that kills — trace it to its origin.',
      confidence: 0.6,
      reasoning: 'semantic',
      domain,
      evidenceTokens: ['null', 'undefined', 'none', 'optional'],
      contradictions: ['non-null', 'required', 'guaranteed'],
      supportScore: 0,
      refutationScore: 0,
    });
  }

  // H7: Dependency Drift
  if (features.importCount > Math.max(features.functionCount, 1)) {
    push({
      id: 'H_DEP_DRIFT',
      label: 'Dependency Drift',
      description:
        'Imports outnumber functions. The code leans on external weight — candidates for dependency severance.',
      confidence: 0.55,
      reasoning: 'metacognitive',
      domain,
      evidenceTokens: ['import', 'require', 'dependency', 'external'],
      contradictions: ['self-contained', 'stdlib', 'vendored'],
      supportScore: 0,
      refutationScore: 0,
    });
  }

  // Always at least one hypothesis — the forge does not return empty.
  if (hypotheses.length === 0) {
    push({
      id: 'H_DORMANT',
      label: 'Dormant Rot',
      description:
        'No structural curse dominates. The code presents a calm surface — vigilance is the only ward that never expires.',
      confidence: 0.3,
      reasoning: 'metacognitive',
      domain,
      evidenceTokens: ['calm', 'surface', 'vigilance'],
      contradictions: ['proven', 'tested', 'verified'],
      supportScore: 0,
      refutationScore: 0,
    });
  }

  hypotheses.sort((a, b) => b.confidence - a.confidence);
  return hypotheses;
}

// ── Similarity Matrix ───────────────────────────────────────────────────

export function buildSimilarityMatrix(
  hypotheses: Hypothesis[],
  domain: CodeDomain
): SimilarityMatrix {
  const n = hypotheses.length;
  const embeddings = hypotheses.map((h) =>
    featuresToEmbedding(extractFeatures(h.label + ' ' + h.description, domain), domain)
  );
  const values: number[][] = [];
  let maxSim = -1, minSim = 2;
  let maxPair: [number, number] = [0, Math.max(0, n - 1)];
  let minPair: [number, number] = [0, Math.max(0, n - 1)];
  for (let i = 0; i < n; i++) {
    values.push([]);
    for (let j = 0; j < n; j++) {
      if (i === j) {
        values[i].push(1.0);
      } else {
        const sim = cosineSimilarity(embeddings[i], embeddings[j]);
        values[i].push(sim);
        if (i < j) {
          if (sim > maxSim) { maxSim = sim; maxPair = [i, j]; }
          if (sim < minSim) { minSim = sim; minPair = [i, j]; }
        }
      }
    }
  }
  return {
    values,
    labels: hypotheses.map((h) => h.label),
    maxPair,
    minPair,
  };
}

// ── Full Forge Analysis ─────────────────────────────────────────────────

export function forgeAnalyze(
  code: string,
  dt: DualTensor,
  domainHint?: CodeDomain
): ForgeAnalysis {
  // 1. Domain detection
  const tokens = tokenize(code);
  const domain = domainHint ?? detectDomain(tokens);

  // Confidence: ratio of domain keyword hits vs total tokens
  const DOMAIN_KEYWORDS_ALL: Record<CodeDomain, string[]> = {
    python: ['def', 'class', 'import', 'yield', 'lambda', 'None', 'elif'],
    javascript: ['const', 'let', 'var', 'Promise', 'async', 'typeof', 'undefined'],
    kotlin: ['fun', 'val', 'var', 'when', 'sealed', 'data', 'suspend'],
    rust: ['fn', 'let', 'mut', 'match', 'impl', 'trait', 'Option', 'Result'],
    c: ['void', 'int', 'char', 'struct', 'malloc', 'free', 'NULL'],
  };
  const domainHits = tokens.filter((t) =>
    DOMAIN_KEYWORDS_ALL[domain].includes(t.toLowerCase())
  ).length;
  const domainConfidence = Math.min(domainHits / Math.max(tokens.length * 0.05, 1), 1);

  // 2. Feature extraction
  const features = extractFeatures(code, domain);

  // 3. Semantic embedding + tensor analysis
  const embedding = featuresToEmbedding(features, domain);
  const tensorResult = analyzeTensor(dt, embedding);

  // 4. Symbolic compression
  const compression = compress(code, domain);

  // 5. Hypotheses
  const hypotheses = generateHypotheses(code, features, embedding, domain);
  const topHypothesis = hypotheses[0];

  // 6. Similarity matrix
  const similarityMatrix = buildSimilarityMatrix(hypotheses, domain);

  return {
    domain,
    domainConfidence,
    features,
    embedding,
    tensorResult,
    compression,
    hypotheses,
    topHypothesis,
    similarityMatrix,
  };
}

// ── Feedback (Adam refinement of the backward gate) ─────────────────────

export function forgeFeedback(
  dt: DualTensor,
  embedding: Float64Array,
  expectedDomain: CodeDomain,
  expectedReasoning: ReasoningDepth,
): void {
  // Build target distribution over [C, R, T]
  const expectedTarget = new Float64Array(DIM_C * DIM_R * DIM_T);
  const cIdx = CODE_DOMAIN.indexOf(expectedDomain);
  const rIdx = REASONING_DEPTH.indexOf(expectedReasoning);
  for (let t = 0; t < DIM_T; t++) {
    expectedTarget[cIdx + DIM_C * (rIdx + DIM_R * t)] = 1.0;
  }

  // Gradient signal from scoring error, then Adam update of T⁻
  const delta = computeGradient(dt, embedding, expectedTarget);
  adamStep(dt, delta);
}

// ── Report Formatting ───────────────────────────────────────────────────

export function formatForgeReport(analysis: ForgeAnalysis): string {
  const lines: string[] = [];
  const sep = '═'.repeat(60);
  lines.push('⚔ THE SEMANTIC FORGE — ANALYSIS COMPLETE');
  lines.push(sep);
  lines.push(`→ Domain: ${analysis.domain.toUpperCase()} (confidence: ${(analysis.domainConfidence * 100).toFixed(1)}%)`);
  lines.push(`→ Semantic Norm: ${analysis.tensorResult.semanticNorm.toFixed(4)}`);
  lines.push(`→ Dominant Reasoning: ${analysis.tensorResult.dominantReasoning.toUpperCase()}`);
  lines.push(`→ Cyclomatic Complexity: ${analysis.features.cyclomaticComplexity}`);
  lines.push(`→ Nesting Depth: ${analysis.features.nestingDepth}`);
  lines.push(`→ Token Entropy: ${analysis.features.avgTokenEntropy.toFixed(3)} bits`);
  lines.push(sep);
  lines.push('HYPOTHESES (ranked by confidence):');
  analysis.hypotheses.forEach((h, i) => {
    const marker = i === 0 ? '◆' : '◇';
    lines.push(`  ${marker} [${h.id}] ${h.label} — ${(h.confidence * 100).toFixed(0)}%`);
    lines.push(`    ${h.description}`);
  });
  lines.push(sep);
  lines.push(`COMPRESSION: ${analysis.compression.compressedCount}/${analysis.compression.originalCount} tokens collapsed (ratio ${analysis.compression.compressionRatio.toFixed(2)})`);
  lines.push(sep);
  return lines.join('\n');
}
