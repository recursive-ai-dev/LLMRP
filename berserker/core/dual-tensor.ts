// ============================================================
// THE 4D DUAL TENSOR ENGINE
// "Two blades. One mind. Neither retreats."
//
// Architecture: T_dual ∈ ℝ^{S × C × R × T × 2}
//   S = 64 — Semantic embedding dimensions
//   C =  5 — Code domain axes [Python | JavaScript | Kotlin | Rust | C]
//   R =  4 — Reasoning depth   [Syntactic | Semantic | Logical | Meta-cognitive]
//   T =  4 — Temporal context  [Immediate | Session | Project | Codebase]
//   2     — Dual: forward (T⁺) + backward (T⁻, Adam-gated)
//
// Fusion: T_fused = T⁺ ⊙ σ(T⁻)
// The backward tensor is an Adam-learned gate over the forward tensor.
// Supercomputer block decomposition distilled: operate on (S) × (C×R×T)
// in cache-friendly B×B blocks. No library. Pure arithmetic. Full control.
// ============================================================

// ── Dimensional Constants ───────────────────────────────────────────────

export const DIM_S = 64; // Semantic
export const DIM_C = 5; // Code domain
export const DIM_R = 4; // Reasoning depth
export const DIM_T = 4; // Temporal context
export const BLOCK_SIZE = 8; // Cache-friendly block for matrix ops

export const CODE_DOMAIN = ['python', 'javascript', 'kotlin', 'rust', 'c'] as const;
export type CodeDomain = (typeof CODE_DOMAIN)[number];

export const REASONING_DEPTH = ['syntactic', 'semantic', 'logical', 'metacognitive'] as const;
export type ReasoningDepth = (typeof REASONING_DEPTH)[number];

export const TEMPORAL_AXIS = ['immediate', 'session', 'project', 'codebase'] as const;
export type TemporalAxis = (typeof TEMPORAL_AXIS)[number];

// ── Core Tensor Types ───────────────────────────────────────────────────

/** Flat Float64 array indexed as [s + S*(c + C*(r + R*t))] */
export type TensorSlice = Float64Array;

export interface DualTensor {
  /** Forward tensor T⁺: encodes current relevance scores */
  forward: TensorSlice;
  /** Backward tensor T⁻: Adam-optimized gradient gate */
  backward: TensorSlice;
  /** Adam first moment estimate m₁ */
  m1: TensorSlice;
  /** Adam second moment estimate m₂ */
  m2: TensorSlice;
  /** Adam timestep counter */
  t: number;
}

export interface TensorScore {
  domain: CodeDomain;
  reasoning: ReasoningDepth;
  temporal: TemporalAxis;
  relevance: number; // ∈ [0, 1]
  confidence: number; // derived from backward gate
  fused: number; // T⁺ ⊙ σ(T⁻) aggregate
}

export interface TensorAnalysisResult {
  scores: TensorScore[];
  dominantDomain: CodeDomain;
  dominantReasoning: ReasoningDepth;
  overallRelevance: number;
  semanticNorm: number;
  analysisVector: Float64Array; // fused projection back to S-space
}

// ── Adam Hyperparameters ────────────────────────────────────────────────

const ADAM_BETA1 = 0.9;
const ADAM_BETA2 = 0.999;
const ADAM_EPS = 1e-8;
const ADAM_LR = 0.001;

// ── Utility Math ────────────────────────────────────────────────────────

/** Sigmoid σ(x) = 1 / (1 + e^{-x}) */
export function sigmoid(x: number): number {
  return 1.0 / (1.0 + Math.exp(-x));
}

/** Softmax over a Float64Array — numerically stable (subtract max first) */
export function softmax(v: Float64Array): Float64Array {
  const out = new Float64Array(v.length);
  let max = -Infinity;
  for (let i = 0; i < v.length; i++) if (v[i] > max) max = v[i];
  let sum = 0;
  for (let i = 0; i < v.length; i++) {
    out[i] = Math.exp(v[i] - max);
    sum += out[i];
  }
  for (let i = 0; i < v.length; i++) out[i] /= sum;
  return out;
}

/** L2 norm of a Float64Array */
export function l2norm(v: Float64Array): number {
  let sum = 0;
  for (let i = 0; i < v.length; i++) sum += v[i] * v[i];
  return Math.sqrt(sum);
}

/** Dot product of two Float64Arrays of equal length */
export function dot(a: Float64Array, b: Float64Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/** Cosine similarity — returns NaN-safe 0 if either norm is zero */
export function cosineSimilarity(a: Float64Array, b: Float64Array): number {
  const na = l2norm(a), nb = l2norm(b);
  if (na <= 0 || nb <= 0) return 0;
  return dot(a, b) / (na * nb);
}

// ── Tensor Indexing ─────────────────────────────────────────────────────

/**
 * Flat index into tensor of shape [S, C, R, T].
 * Layout: column-major on s, then c, r, t.
 */
export function idx(s: number, c: number, r: number, t: number): number {
  return s + DIM_S * (c + DIM_C * (r + DIM_R * t));
}

export const TENSOR_SIZE = DIM_S * DIM_C * DIM_R * DIM_T;

// ── Tensor Construction ─────────────────────────────────────────────────

/**
 * Initialize a DualTensor with seeded deterministic values.
 * Seed is derived from domain fingerprints — not random, not biased.
 * Uses LCG for portability: x_{n+1} = (a * x_n + c) mod m
 */
export function createDualTensor(seed: number | bigint = 0x5EEDBEEF): DualTensor {
  const forward = new Float64Array(TENSOR_SIZE);
  const backward = new Float64Array(TENSOR_SIZE);
  const m1 = new Float64Array(TENSOR_SIZE);
  const m2 = new Float64Array(TENSOR_SIZE);

  // LCG parameters (Knuth MMIX)
  const a = 6364136223846793005n;
  const c = 1442695040888963407n;
  const mod = 2n ** 64n;
  let state = BigInt(seed);
  function nextFloat(): number {
    state = (a * state + c) % mod;
    // Map to [-0.1, 0.1] — small init weights (Xavier-like scaled)
    return (Number(state % 1000n) / 1000.0 - 0.5) * 0.2;
  }
  for (let i = 0; i < TENSOR_SIZE; i++) {
    forward[i] = nextFloat();
    backward[i] = nextFloat();
    m1[i] = 0;
    m2[i] = 0;
  }
  return { forward, backward, m1, m2, t: 0 };
}

// ── Adam Update Step ────────────────────────────────────────────────────

/**
 * Update the backward tensor T⁻ using Adam given gradient signal δ.
 * δ ∈ ℝ^{TENSOR_SIZE} — computed externally from scoring error.
 * Mutates dt in place.
 */
export function adamStep(dt: DualTensor, delta: Float64Array): void {
  dt.t += 1;
  const t = dt.t;
  const b1t = 1 - Math.pow(ADAM_BETA1, t);
  const b2t = 1 - Math.pow(ADAM_BETA2, t);
  for (let i = 0; i < TENSOR_SIZE; i++) {
    const g = delta[i];
    // m₁ update
    dt.m1[i] = ADAM_BETA1 * dt.m1[i] + (1 - ADAM_BETA1) * g;
    // m₂ update
    dt.m2[i] = ADAM_BETA2 * dt.m2[i] + (1 - ADAM_BETA2) * g * g;
    // Bias-corrected estimates
    const m1hat = dt.m1[i] / b1t;
    const m2hat = dt.m2[i] / b2t;
    // Adam weight update on backward tensor
    dt.backward[i] -= ADAM_LR * m1hat / (Math.sqrt(m2hat) + ADAM_EPS);
  }
}

/**
 * Gradient signal for the backward gate: the scoring error between the
 * actual forward output and the expected target, projected onto the
 * semantic input (outer-product expansion over the S axis).
 */
export function computeGradient(
  dt: DualTensor,
  x: Float64Array,
  expectedTarget: Float64Array
): Float64Array {
  const actual = forwardPass(dt, x);
  const delta = new Float64Array(TENSOR_SIZE);
  for (let c = 0; c < DIM_C; c++) {
    for (let r = 0; r < DIM_R; r++) {
      for (let t = 0; t < DIM_T; t++) {
        const fIdx = c + DIM_C * (r + DIM_R * t);
        const error = actual[fIdx] - expectedTarget[fIdx];
        for (let s = 0; s < DIM_S; s++) {
          delta[idx(s, c, r, t)] = error * x[s];
        }
      }
    }
  }
  return delta;
}

// ── Blocked Matrix Multiply (Supercomputer Pattern) ─────────────────────

/**
 * Blocked matrix-vector product: y = A·x
 * A is (ROWS × COLS), x is (COLS,), y is (ROWS,)
 * Block size B = BLOCK_SIZE — fits L1 cache, maximizes FLOP/byte ratio.
 * This is the core of "supercomputer logic distilled into a matrix fusion."
 */
function blockedMatVec(
  A: Float64Array, ROWS: number, COLS: number,
  x: Float64Array,
  y: Float64Array
): void {
  y.fill(0);
  const B = BLOCK_SIZE;
  for (let ii = 0; ii < ROWS; ii += B) {
    for (let kk = 0; kk < COLS; kk += B) {
      const iEnd = Math.min(ii + B, ROWS);
      const kEnd = Math.min(kk + B, COLS);
      for (let i = ii; i < iEnd; i++) {
        let acc = 0;
        for (let k = kk; k < kEnd; k++) {
          acc += A[i * COLS + k] * x[k];
        }
        y[i] += acc;
      }
    }
  }
}

// ── Forward Pass ────────────────────────────────────────────────────────

/**
 * Forward pass: given input vector x ∈ ℝ^S, compute per-(c,r,t) relevance.
 *
 * For each (c, r, t) triple:
 *   score_s = T⁺[:, c, r, t] · x — project x onto tensor slice
 *   relevance[c,r,t] = σ(score_s) — normalized activation strength
 *
 * Returns a flat Float64Array of shape [C, R, T] holding relevance values.
 */
export function forwardPass(dt: DualTensor, x: Float64Array): Float64Array {
  const out = new Float64Array(DIM_C * DIM_R * DIM_T);
  const slice = new Float64Array(DIM_S);
  for (let c = 0; c < DIM_C; c++) {
    for (let r = 0; r < DIM_R; r++) {
      for (let t = 0; t < DIM_T; t++) {
        // Extract slice T⁺[:, c, r, t]
        for (let s = 0; s < DIM_S; s++) {
          slice[s] = dt.forward[idx(s, c, r, t)];
        }
        // Compute dot product with input
        const rawScore = dot(slice, x);
        // Scale into [0, 1] via sigmoid
        out[c + DIM_C * (r + DIM_R * t)] = sigmoid(rawScore);
      }
    }
  }
  return out;
}

// ── Fusion Gate ─────────────────────────────────────────────────────────

/**
 * Fused score: T_fused[c,r,t] = forward[c,r,t] × σ(backward_aggregate[c,r,t])
 * backward_aggregate[c,r,t] = mean over s of T⁻[:, c, r, t]
 *
 * This is the "matrix fusion" — the backward tensor gates the forward output.
 * Where Adam has suppressed backward weights → gate → 0 → relevance is damped.
 * Where backward weights have stabilized → gate → 0.5+ → relevance flows through.
 */
export function fusedScores(
  dt: DualTensor,
  forwardOut: Float64Array
): Float64Array {
  const fused = new Float64Array(DIM_C * DIM_R * DIM_T);
  for (let c = 0; c < DIM_C; c++) {
    for (let r = 0; r < DIM_R; r++) {
      for (let t = 0; t < DIM_T; t++) {
        // Compute mean of T⁻ slice over s dimension
        let mean = 0;
        for (let s = 0; s < DIM_S; s++) {
          mean += dt.backward[idx(s, c, r, t)];
        }
        mean /= DIM_S;
        const gate = sigmoid(mean);
        const fIdx = c + DIM_C * (r + DIM_R * t);
        fused[fIdx] = forwardOut[fIdx] * gate;
      }
    }
  }
  return fused;
}

// ── Analysis Vector Projection ──────────────────────────────────────────

/**
 * Project fused scores back into S-space for downstream similarity comparisons.
 * y = T⁺ · fused_scores (viewed as (S) × (C×R×T) matrix times (C×R×T) vector)
 *
 * Uses blocked matrix-vector multiplication.
 */
export function projectToSemanticSpace(
  dt: DualTensor,
  fusedOut: Float64Array
): Float64Array {
  const CRT = DIM_C * DIM_R * DIM_T;
  // Build matrix A ∈ ℝ^{S × CRT} from forward tensor
  // A[s, (c,r,t)] = T⁺[s, c, r, t]
  const A = new Float64Array(DIM_S * CRT);
  for (let s = 0; s < DIM_S; s++) {
    for (let c = 0; c < DIM_C; c++) {
      for (let r = 0; r < DIM_R; r++) {
        for (let t = 0; t < DIM_T; t++) {
          A[s * CRT + (c + DIM_C * (r + DIM_R * t))] = dt.forward[idx(s, c, r, t)];
        }
      }
    }
  }
  const projection = new Float64Array(DIM_S);
  blockedMatVec(A, DIM_S, CRT, fusedOut, projection);
  return projection;
}

// ── Full Analysis ───────────────────────────────────────────────────────

/**
 * Run full 4D dual tensor analysis on input vector x.
 * Returns structured TensorAnalysisResult with all scores and projections.
 */
export function analyzeTensor(
  dt: DualTensor,
  x: Float64Array
): TensorAnalysisResult {
  const forwardOut = forwardPass(dt, x);
  const fused = fusedScores(dt, forwardOut);
  const projection = projectToSemanticSpace(dt, fused);

  const scores: TensorScore[] = [];
  let maxFused = -Infinity;
  let bestC = 0, bestR = 0;
  for (let c = 0; c < DIM_C; c++) {
    for (let r = 0; r < DIM_R; r++) {
      // Average over temporal axis for summary score
      let fusedAvg = 0, fwdAvg = 0;
      for (let t = 0; t < DIM_T; t++) {
        const fIdx = c + DIM_C * (r + DIM_R * t);
        fusedAvg += fused[fIdx];
        fwdAvg += forwardOut[fIdx];
      }
      fusedAvg /= DIM_T;
      fwdAvg /= DIM_T;
      if (fusedAvg > maxFused) {
        maxFused = fusedAvg;
        bestC = c;
        bestR = r;
      }
      // Detailed per-temporal breakdown
      for (let t = 0; t < DIM_T; t++) {
        const fIdx = c + DIM_C * (r + DIM_R * t);
        scores.push({
          domain: CODE_DOMAIN[c],
          reasoning: REASONING_DEPTH[r],
          temporal: TEMPORAL_AXIS[t],
          relevance: forwardOut[fIdx],
          confidence: sigmoid(fused[fIdx]),
          fused: fused[fIdx],
        });
      }
    }
  }

  let overallRelevance = 0;
  for (let i = 0; i < forwardOut.length; i++) overallRelevance += forwardOut[i];
  overallRelevance /= forwardOut.length;

  return {
    scores,
    dominantDomain: CODE_DOMAIN[bestC],
    dominantReasoning: REASONING_DEPTH[bestR],
    overallRelevance,
    semanticNorm: l2norm(projection),
    analysisVector: projection,
  };
}

// ── Serialization (tensor state persists between forge sessions) ────────

export interface SerializedTensor {
  version: '1.0.0';
  t: number;
  forward: number[];
  backward: number[];
  m1: number[];
  m2: number[];
}

export function serializeTensor(dt: DualTensor): SerializedTensor {
  return {
    version: '1.0.0',
    t: dt.t,
    forward: Array.from(dt.forward),
    backward: Array.from(dt.backward),
    m1: Array.from(dt.m1),
    m2: Array.from(dt.m2),
  };
}

export function deserializeTensor(data: SerializedTensor): DualTensor {
  const size = TENSOR_SIZE;
  const toSlice = (arr: number[]): TensorSlice => {
    const out = new Float64Array(size);
    const n = Math.min(arr.length, size);
    for (let i = 0; i < n; i++) out[i] = arr[i];
    return out;
  };
  return {
    forward: toSlice(data.forward),
    backward: toSlice(data.backward),
    m1: toSlice(data.m1),
    m2: toSlice(data.m2),
    t: typeof data.t === 'number' ? data.t : 0,
  };
}
