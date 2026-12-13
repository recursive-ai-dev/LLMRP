// ============================================================
// THE SYMBOLIC ALGEBRA ENGINE
// "What is said in ten words can be said in three. The three remember it."
//
// This engine compresses prompts and code tokens using a
// priority-weighted symbolic algebra. Low-priority tokens are
// collapsed into synonym triads — three contextually-ranked
// synonyms that preserve semantic density while reducing token count.
//
// Architecture:
//   1. Priority Scoring: TF × domain-IDF × code_specificity → [0, 1]
//   2. Triad Generation: topK(synonyms(token, domain), k=3, by context_sim)
//   3. Compression Encoding: anchor:syn₁|syn₂|syn₃ (one logical token slot)
//   4. Context Vector: running mean of high-priority token embeddings
//
// Domain Coverage: Python | JavaScript | Kotlin | Rust | C
// ============================================================

import {
  DIM_S,
  CODE_DOMAIN,
  cosineSimilarity,
  type CodeDomain,
} from './dual-tensor.js';

// ── Types ───────────────────────────────────────────────────────────────

export interface CompressedToken {
  anchor: string;
  triad: [string, string, string];
  triadScores: [number, number, number]; // cosine sim to context
  priority: number;
  domain: CodeDomain;
  compressed: boolean;
}

export interface SymbolicCompressionResult {
  tokens: (string | CompressedToken)[];
  originalCount: number;
  compressedCount: number;
  compressionRatio: number;
  dominantDomain: CodeDomain;
  contextVector: Float64Array;
  priorityMap: Map<string, number>;
}

export interface TokenAnalysis {
  token: string;
  priority: number;
  domain: CodeDomain;
  isKeyword: boolean;
  synonymCount: number;
}

// ── Priority Threshold ──────────────────────────────────────────────────

const COMPRESSION_THRESHOLD = 0.35; // tokens below this priority are compressed

// ── Code-Domain Synonym Dictionary ──────────────────────────────────────
// Format: token → { [domain]: [syn1, syn2, syn3, ...+ more ...] }
//
// Synonyms are code-semantically equivalent operations, not English synonyms.
// Ordered by semantic distance — closest first.

interface SynonymEntry {
  general?: string[];
  python?: string[];
  javascript?: string[];
  kotlin?: string[];
  rust?: string[];
  c?: string[];
}

const SYNONYM_DICT: Record<string, SynonymEntry> = {
  print: {
    general: ['output', 'emit', 'write'],
    python: ['print', 'sys.stdout.write'],
    javascript: ['console.log', 'process.stdout.write'],
    kotlin: ['println', 'print'],
    rust: ['println!', 'eprintln!'],
    c: ['printf', 'puts', 'fprintf'],
  },
  length: {
    general: ['size', 'count', 'extent'],
    python: ['len'],
    javascript: ['.length', '.size'],
    kotlin: ['size', 'count'],
    rust: ['len', 'count'],
    c: ['strlen', 'sizeof'],
  },
  map: {
    general: ['transform', 'convert', 'project'],
    python: ['map', 'listcomp'],
    javascript: ['.map', 'Array.from'],
    kotlin: ['.map', '.mapNotNull'],
    rust: ['.map', '.and_then'],
    c: ['for-each', 'transform'],
  },
  filter: {
    general: ['select', 'sieve', 'winnow'],
    python: ['filter', 'listcomp-if'],
    javascript: ['.filter', '.find'],
    kotlin: ['.filter', '.filterNot'],
    rust: ['.filter', '.collect'],
    c: ['if-gate', 'predicate-loop'],
  },
  error: {
    general: ['fault', 'failure', 'deviation'],
    python: ['Exception', 'Error'],
    javascript: ['Error', 'TypeError'],
    kotlin: ['Throwable', 'Exception'],
    rust: ['Error', 'Result::Err'],
    c: ['errno', 'NULL-return'],
  },
  test: {
    general: ['verify', 'check', 'assert'],
    python: ['pytest', 'unittest'],
    javascript: ['jest', 'mocha'],
    kotlin: ['kotest', 'junit'],
    rust: ['#[test]', 'assert!'],
    c: ['assert', 'unity'],
  },
  parse: {
    general: ['decode', 'interpret', 'read'],
    python: ['json.loads', 'ast.parse'],
    javascript: ['JSON.parse', 'parseInt'],
    kotlin: ['Json.decode', 'toInt'],
    rust: ['serde_json::from_str', 'parse'],
    c: ['sscanf', 'strtol'],
  },
  request: {
    general: ['call', 'petition', 'query'],
    python: ['requests.get', 'urlopen'],
    javascript: ['fetch', 'axios'],
    kotlin: ['HttpClient', 'OkHttp'],
    rust: ['reqwest', 'hyper'],
    c: ['libcurl', 'socket-send'],
  },
  response: {
    general: ['reply', 'result', 'answer'],
    python: ['Response'],
    javascript: ['Response', 'res'],
    kotlin: ['HttpResponse'],
    rust: ['reqwest::Response'],
    c: ['struct buf', 'recv'],
  },
  async: {
    general: ['deferred', 'concurrent', 'nonblocking'],
    python: ['asyncio', 'await'],
    javascript: ['async', 'Promise'],
    kotlin: ['suspend', 'coroutine'],
    rust: ['async', 'Future'],
    c: ['callback', 'pthread'],
  },
  delete: {
    general: ['remove', 'drop', 'erase'],
    python: ['del', 'os.remove'],
    javascript: ['delete', 'splice'],
    kotlin: ['removeAt', 'remove'],
    rust: ['drop', 'remove'],
    c: ['free', 'unlink'],
  },
  lock: {
    general: ['guard', 'mutex', 'serialize'],
    python: ['threading.Lock', 'asyncio.Lock'],
    javascript: ['mutex', 'semaphore'],
    kotlin: ['synchronized', 'Mutex'],
    rust: ['Mutex', 'RwLock'],
    c: ['pthread_mutex', 'sem_wait'],
  },
  start: {
    general: ['begin', 'launch', 'initiate'],
    python: ['asyncio.create_task', 'Thread.start'],
    javascript: ['setTimeout', 'queueMicrotask'],
    kotlin: ['launch', 'runBlocking'],
    rust: ['tokio::spawn', 'thread::spawn'],
    c: ['pthread_create', 'fork'],
  },
  stop: {
    general: ['halt', 'terminate', 'abort'],
    python: ['sys.exit', 'cancel'],
    javascript: ['clearTimeout', 'abort'],
    kotlin: ['cancel', 'exitProcess'],
    rust: ['process::exit', 'JoinHandle::join'],
    c: ['exit', 'kill'],
  },
  find: {
    general: ['locate', 'seek', 'retrieve'],
    python: ['find', 'index'],
    javascript: ['find', 'indexOf'],
    kotlin: ['find', 'firstOrNull'],
    rust: ['iter().find', 'position'],
    c: ['strstr', 'bsearch'],
  },
  retry: {
    general: ['repeat', 'rearm', 'reissue'],
    python: ['tenacity.retry', 'backoff'],
    javascript: ['p-retry', 'backoff'],
    kotlin: ['retry', 'repeat'],
    rust: ['retry crate', 'loop-backoff'],
    c: ['goto-retry', 'loop'],
  },
  cache: {
    general: ['store', 'memoize', 'retain'],
    python: ['lru_cache', 'functools.cache'],
    javascript: ['Map-cache', 'memoizee'],
    kotlin: ['@Cacheable', 'lazy'],
    rust: ['lazy_static', 'OnceCell'],
    c: ['static table', 'hash-store'],
  },
};

const DOMAIN_KEYWORDS: Record<CodeDomain, Set<string>> = {
  python: new Set(['def', 'class', 'import', 'yield', 'lambda', 'none', 'elif', 'self', 'print']),
  javascript: new Set(['const', 'let', 'var', 'promise', 'async', 'typeof', 'undefined', 'function', 'require']),
  kotlin: new Set(['fun', 'val', 'var', 'when', 'sealed', 'data', 'suspend', 'object', 'companion']),
  rust: new Set(['fn', 'let', 'mut', 'match', 'impl', 'trait', 'option', 'result', 'struct', 'crate']),
  c: new Set(['void', 'int', 'char', 'struct', 'malloc', 'free', 'null', 'include', 'define', 'typedef']),
};

// ── Deterministic Token Embedding (for triad scoring) ───────────────────

/** Stable pseudo-embedding for a token — deterministic, no randomness. */
function tokenVector(token: string): Float64Array {
  const v = new Float64Array(DIM_S);
  const lower = token.toLowerCase();
  for (let i = 0; i < lower.length; i++) {
    const slot = (lower.charCodeAt(i) * (i + 1)) % DIM_S;
    v[slot] += 1.0;
    const slot2 = (lower.charCodeAt(i) + i * 7) % DIM_S;
    v[slot2] += 0.5;
  }
  return v;
}

function buildContextVector(
  tokens: string[],
  domain: CodeDomain,
  priorityMap: Map<string, number>
): Float64Array {
  const ctx = new Float64Array(DIM_S);
  let count = 0;
  for (const t of tokens) {
    const p = priorityMap.get(t.toLowerCase()) ?? 0;
    if (p >= COMPRESSION_THRESHOLD) {
      const v = tokenVector(t);
      for (let i = 0; i < DIM_S; i++) ctx[i] += v[i];
      count++;
    }
  }
  if (count > 0) for (let i = 0; i < DIM_S; i++) ctx[i] /= count;
  return ctx;
}

// ── Priority Scoring ────────────────────────────────────────────────────

export function computePriority(
  token: string,
  domain: CodeDomain,
  tokenFrequency: Map<string, number>,
  totalTokens: number
): number {
  const lower = token.toLowerCase();
  const tf = (tokenFrequency.get(lower) ?? 1) / Math.max(totalTokens, 1);

  // Domain keyword bonus — code keywords carry more signal than English noise
  const isKeyword = DOMAIN_KEYWORDS[domain].has(lower);
  const keywordBonus = isKeyword ? 2.5 : 1.0;

  // Synonym availability — tokens WITH synonyms are lower priority (compressible)
  const hasSynonyms = lower in SYNONYM_DICT ? 0.6 : 1.0;

  // Token length heuristic — short tokens are often noise words
  const lengthFactor = Math.min(token.length / 6.0, 1.0);

  // Code specificity — camelCase/snake_case/identifiers carry structural signal
  const codeSpecificity = /[_A-Za-z]/.test(token) && token !== lower ? 1.4 : 1.0;

  const raw = tf * keywordBonus * hasSynonyms * lengthFactor * codeSpecificity;
  return Math.max(0, Math.min(1, raw * 10));
}

// ── Triad Generation ────────────────────────────────────────────────────

export function generateTriad(
  token: string,
  domain: CodeDomain,
  contextVector: Float64Array
): [string, string, string] {
  const lower = token.toLowerCase();
  const entry = SYNONYM_DICT[lower];
  let candidates: string[] = [];
  if (entry) {
    candidates = [
      ...(entry[domain] ?? []),
      ...(entry.general ?? []),
    ];
  }

  // Fallback: morphological variants (append common code suffixes)
  if (candidates.length < 3) {
    const morphVariants = [
      lower + 'Handler', lower + 'Impl', lower + 'Base',
      'on' + token.charAt(0).toUpperCase() + token.slice(1),
      token + 'Error', token + 'Type',
    ];
    candidates = [...new Set([...candidates, ...morphVariants])];
  }
  if (candidates.length < 3) {
    while (candidates.length < 3) candidates.push(token);
  }

  // Rank by context similarity, take top 3
  const ranked = candidates
    .map((c) => ({ c, sim: cosineSimilarity(tokenVector(c), contextVector) }))
    .sort((a, b) => b.sim - a.sim)
    .slice(0, 3)
    .map((x) => x.c);

  return [ranked[0] ?? token, ranked[1] ?? token, ranked[2] ?? token];
}

function triadScores(
  triad: [string, string, string],
  contextVector: Float64Array
): [number, number, number] {
  return [
    cosineSimilarity(tokenVector(triad[0]), contextVector),
    cosineSimilarity(tokenVector(triad[1]), contextVector),
    cosineSimilarity(tokenVector(triad[2]), contextVector),
  ];
}

// ── Tokenization ────────────────────────────────────────────────────────

export function tokenize(input: string): string[] {
  return input
    .split(/[\s,;{}()\[\]<>"'\n]+/)
    .filter((t) => t.length > 0);
}

// ── Domain Detection ────────────────────────────────────────────────────

/**
 * Detect the most likely code domain from a set of tokens.
 * Scores each domain by keyword hit rate.
 */
export function detectDomain(tokens: string[]): CodeDomain {
  const scores: Record<CodeDomain, number> = {
    python: 0, javascript: 0, kotlin: 0, rust: 0, c: 0,
  };
  for (const token of tokens) {
    const lower = token.toLowerCase();
    for (const domain of CODE_DOMAIN) {
      if (DOMAIN_KEYWORDS[domain].has(lower)) {
        scores[domain] += 1;
      }
    }
  }
  // Bonus: language-specific punctuation patterns
  const joined = tokens.join(' ');
  if (joined.includes('def ') || joined.includes('elif')) scores.python += 3;
  if (joined.includes('const ') || joined.includes('=>')) scores.javascript += 3;
  if (joined.includes('fun ') || joined.includes('when ')) scores.kotlin += 3;
  if (joined.includes('fn ') || joined.includes('::')) scores.rust += 3;
  if (joined.includes('#include') || joined.includes('->')) scores.c += 3;

  let best: CodeDomain = 'c';
  let bestScore = -1;
  for (const domain of CODE_DOMAIN) {
    if (scores[domain] > bestScore) {
      bestScore = scores[domain];
      best = domain;
    }
  }
  return best;
}

// ── Compression ─────────────────────────────────────────────────────────

export function compress(
  input: string,
  domainHint?: CodeDomain
): SymbolicCompressionResult {
  const tokens = tokenize(input);
  const domain = domainHint ?? detectDomain(tokens);

  // Token frequency map
  const freq = new Map<string, number>();
  for (const t of tokens) {
    const lower = t.toLowerCase();
    freq.set(lower, (freq.get(lower) ?? 0) + 1);
  }

  // Priority map
  const priorityMap = new Map<string, number>();
  for (const t of tokens) {
    const lower = t.toLowerCase();
    if (!priorityMap.has(lower)) {
      priorityMap.set(lower, computePriority(t, domain, freq, tokens.length));
    }
  }

  // Context vector from high-priority tokens
  const ctx = buildContextVector(tokens, domain, priorityMap);

  const out: (string | CompressedToken)[] = [];
  let compressedCount = 0;
  for (const t of tokens) {
    const lower = t.toLowerCase();
    const priority = priorityMap.get(lower) ?? 0;
    if (priority < COMPRESSION_THRESHOLD) {
      const triad = generateTriad(t, domain, ctx);
      out.push({
        anchor: t,
        triad,
        triadScores: triadScores(triad, ctx),
        priority,
        domain,
        compressed: true,
      });
      compressedCount++;
    } else {
      out.push(t);
    }
  }

  return {
    tokens: out,
    originalCount: tokens.length,
    compressedCount,
    compressionRatio: tokens.length === 0 ? 1 : (tokens.length - compressedCount) / tokens.length,
    dominantDomain: domain,
    contextVector: ctx,
    priorityMap,
  };
}

export function renderCompressed(result: SymbolicCompressionResult): string {
  return result.tokens.map((t) => {
    if (typeof t !== 'object') return t as string;
    const ct = t as CompressedToken;
    return `${ct.anchor}{${ct.triad.join('|')}}`;
  }).join(' ');
}

/**
 * Produce a priority-annotated token analysis table.
 */
export function analyzeTokens(
  input: string,
  domainHint?: CodeDomain
): TokenAnalysis[] {
  const tokens = tokenize(input);
  const domain = domainHint ?? detectDomain(tokens);
  const freq = new Map<string, number>();
  for (const t of tokens) {
    const lower = t.toLowerCase();
    freq.set(lower, (freq.get(lower) ?? 0) + 1);
  }
  const seen = new Set<string>();
  const result: TokenAnalysis[] = [];
  for (const token of tokens) {
    const lower = token.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    const priority = computePriority(token, domain, freq, tokens.length);
    const entry = SYNONYM_DICT[lower];
    const synonymCount = entry
      ? (entry[domain]?.length ?? 0) + (entry.general?.length ?? 0)
      : 0;
    result.push({
      token,
      priority,
      domain,
      isKeyword: DOMAIN_KEYWORDS[domain].has(lower),
      synonymCount,
    });
  }
  result.sort((a, b) => b.priority - a.priority);
  return result;
}
