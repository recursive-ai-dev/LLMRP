// ============================================================
// THE BERSERKER'S WEAPON RACK
// All tools exposed through the MCP server.
// Each tool embodies a named ritual from the Black Codex.
//
// Tool contracts:
//   - Every tool produces structured output + Berserker-voiced narrative
//   - No tool returns raw internal data (MVP: Presenter layer only)
//   - Every tool validates input before any state mutation
//   - Errors are typed and Berserker-flavored, never mechanical
// ============================================================

import {
  forgeAnalyze,
  forgeFeedback,
  formatForgeReport,
} from '../core/semantic-forge.js';
import {
  analyzeTokens,
  detectDomain,
  tokenize,
  renderCompressed,
} from '../core/symbolic-algebra.js';
import {
  CODE_DOMAIN,
  REASONING_DEPTH,
  type DualTensor,
  type TensorScore,
  type CodeDomain,
} from '../core/dual-tensor.js';

// ── Tool Input/Output Types ─────────────────────────────────────────────

export interface DirectStrikeInput {
  code: string;
  error_message?: string;
  stack_trace?: string;
  test_name?: string;
  language?: string;
}

export interface DirectStrikeOutput {
  shard_plan: ShardStep[];
  primary_hypothesis: string;
  negative_exemplar: NegativeExemplar;
  patch_sketch: PatchSketch;
  verification_ritual: string[];
  postmortem_note: string;
  berserker_voice: string;
  forge_analysis: ReturnType<typeof formatForgeReport>;
}

export interface ShardStep {
  shard_id: number;
  label: string;
  action: string;
  evidence_required: string;
  terminal_condition: string;
}

export interface NegativeExemplar {
  what_a_misguided_ghoul_would_do: string;
  why_it_fails: string;
  correct_path: string;
}

export interface PatchSketch {
  files_to_touch: string[];
  change_summary: string;
  code_pattern: string;
  risk_level: 'low' | 'medium' | 'high' | 'critical';
  rollback_plan: string;
}

// ── TOOL: direct_strike ─────────────────────────────────────────────────

/**
 * THE LOGIC SHARD SEQUENCE
 * Core debugging ritual. Receives a curse, names it, shatters it into shards,
 * destroys each shard in order. Never guesses. Only verified hypotheses survive.
 */
export function directStrike(
  input: DirectStrikeInput,
  dt: DualTensor
): DirectStrikeOutput {
  const lang = (input.language
    ? normalizeDomain(input.language)
    : detectDomain(tokenize(input.code))) as CodeDomain;

  // The forge reads the code — the analysis is not generic.
  const analysis = forgeAnalyze(input.code, dt, lang);
  const top = analysis.topHypothesis;

  // Adam Refinement: the tensor improves with each strike.
  forgeFeedback(dt, analysis.embedding, top.domain, top.reasoning);

  const errorText = input.error_message ?? 'the unnamed failure';
  const hasTrace = Boolean(input.stack_trace && input.stack_trace.trim().length > 0);
  const hasTest = Boolean(input.test_name && input.test_name.trim().length > 0);

  // ── Shard plan: the sequence does not fail. It is only abandoned. ──
  const shard_plan: ShardStep[] = [
    {
      shard_id: 1,
      label: 'Name the curse',
      action: `Copy the exact error text. Current curse: "${errorText}". Do not paraphrase it.`,
      evidence_required: 'The verbatim error message or failing assertion text.',
      terminal_condition: 'The error text is recorded exactly, character for character.',
    },
    {
      shard_id: 2,
      label: 'Dissect the execution path',
      action: hasTrace
        ? 'Walk every frame of the stack trace from entry point to the failing line. Identify the root frame.'
        : 'Construct the call path that reaches the failing code. Identify the earliest frame that could produce this symptom.',
      evidence_required: hasTrace
        ? 'Each frame mapped to its file, line, and responsibility.'
        : 'A written call chain from trigger to failure.',
      terminal_condition: 'The root frame is identified and named.',
    },
    {
      shard_id: 3,
      label: 'Form the hypothesis',
      action: `Test the forge hypothesis [${top.id}] ${top.label} against the evidence. Confirm or replace it. Primary confidence: ${(top.confidence * 100).toFixed(0)}%.`,
      evidence_required: 'A causal statement: "X causes Y because Z." Reproducible, not plausible.',
      terminal_condition: 'The hypothesis explains every observed symptom, not just the loudest one.',
    },
    {
      shard_id: 4,
      label: 'Identify the negative exemplar',
      action: 'Name the fix a misguided ghoul would attempt first — and prove why it is wrong.',
      evidence_required: 'The rejected patch pattern and the failure it would introduce.',
      terminal_condition: 'The wrong path is documented so it cannot be walked again.',
    },
    {
      shard_id: 5,
      label: 'Produce the patch',
      action: 'Write the minimal patch that removes the root cause. No more, no less.',
      evidence_required: 'The patch sketch with touched files and rollback plan.',
      terminal_condition: 'The patch exists and the root cause is gone — not silenced.',
    },
    {
      shard_id: 6,
      label: 'Verify the fix',
      action: hasTest
        ? `Run '${input.test_name}' plus the surrounding suite. Then hunt for the regression's return under load.`
        : 'Write the test that proves the curse is gone. Run the full suite. Confirm no regressions.',
      evidence_required: 'Green tests, including the one that previously failed.',
      terminal_condition: 'The test that caught the curse now passes and stays passing.',
    },
  ];

  const primary_hypothesis =
    `[${top.id}] ${top.label} — ${top.description} ` +
    `Confidence: ${(top.confidence * 100).toFixed(0)}%. ` +
    `Dominant reasoning: ${analysis.tensorResult.dominantReasoning}. ` +
    `Evidence tokens: ${top.evidenceTokens.join(', ')}.`;

  const negative_exemplar = negativeExemplarFor(top.id, errorText);

  const patch_sketch: PatchSketch = {
    files_to_touch: filesFromTrace(input.stack_trace) ?? ['the file containing the failing frame'],
    change_summary: patchSummaryFor(top.id),
    code_pattern: patchPatternFor(top.id),
    risk_level: top.confidence > 0.8 ? 'critical' : top.confidence > 0.6 ? 'high' : 'medium',
    rollback_plan:
      'Revert the patch commit in isolation. The shard plan and postmortem remain — the knowledge is not rolled back.',
  };

  const verification_ritual = [
    `Reproduce the failure before the patch: ${errorText}`,
    hasTest
      ? `Run '${input.test_name}' — it must go from red to green because of the patch, and nothing else.`
      : 'Write the failing test first. Watch it fail for the right reason.',
    'Run the full suite. Zero regressions is not a goal — it is a floor.',
    'Re-run under concurrency or load if the curse involved timing, async, or shared state.',
    'Record the ritual law in the postmortem before the session closes.',
  ];

  const postmortem_note =
    `RITUAL LAW [${top.id}]: ${top.label} — the curse presented as "${errorText}". ` +
    `Root cause identified by shard pattern [${top.id}]. ` +
    `The test that proves it is gone must remain in the suite. ` +
    `What you do not record, the next developer inherits as a mystery.`;

  const berserker_voice =
    `The curse has a name: [${top.id}] ${top.label}.\n` +
    `Six shards. No shortcuts. Skipping a shard is how bugs return wearing different names.\n` +
    `Execute the sequence. Record the law. Then the forge goes quiet.`;

  return {
    shard_plan,
    primary_hypothesis,
    negative_exemplar,
    patch_sketch,
    verification_ritual,
    postmortem_note,
    berserker_voice,
    forge_analysis: formatForgeReport(analysis),
  };
}

function normalizeDomain(language: string): CodeDomain {
  const l = language.toLowerCase();
  const aliases: Record<string, CodeDomain> = {
    python: 'python', py: 'python', javascript: 'javascript', js: 'javascript',
    typescript: 'javascript', ts: 'javascript', node: 'javascript',
    kotlin: 'kotlin', kt: 'kotlin', java: 'kotlin',
    rust: 'rust', rs: 'rust',
    c: 'c', 'c++': 'c', cpp: 'c', golang: 'c', go: 'c',
  };
  return aliases[l] ?? 'c';
}

function filesFromTrace(trace?: string): string[] | null {
  if (!trace) return null;
  const files = new Set<string>();
  for (const m of trace.matchAll(/(?:File\s+"|at\s+|\()\s*([^\s()"']+\.(?:ts|tsx|js|jsx|py|kt|rs|c|cpp|h|java|go))/g)) {
    files.add(m[1]);
  }
  return files.size > 0 ? [...files].slice(0, 5) : null;
}

function negativeExemplarFor(hypothesisId: string, errorText: string): NegativeExemplar {
  switch (hypothesisId) {
    case 'H_NULL_RISK':
      return {
        what_a_misguided_ghoul_would_do:
          'Add `?.` / `?.let {}` / null-guards at every call site and ship it.',
        why_it_fails:
          'The null remains — it just stops crashing visibly and propagates silently to downstream consumers. Data corruption begins where the crash used to be. This is worse than the original wound.',
        correct_path:
          'Trace the null to its origin. Make initialization order explicit, or convert the invisible null into a loud, locatable failure at the earliest violation.',
      };
    case 'H_TYPE_EROSION':
      return {
        what_a_misguided_ghoul_would_do:
          'Add `as Type` casts at the boundary until the compiler stops complaining.',
        why_it_fails:
          'The type system operates at compile time. Runtime data from network, storage, or user input is untyped until explicitly validated. The cast is a lie the runtime will collect on.',
        correct_path:
          'Validate first, cast never. Introduce a schema check at the boundary and propagate the parsed type inward.',
      };
    case 'H_ASYNC':
      return {
        what_a_misguided_ghoul_would_do:
          'Add another `.catch(() => {})`, a `setTimeout` delay, or a blanket `await` sprinkled at random.',
        why_it_fails:
          'Swallowed rejections and timing hacks mask the race instead of closing it. The flake returns under load.',
        correct_path:
          'Identify the unawaited or racing path. Serialize the dependency or make the operation idempotent, then prove it with a concurrency test.',
      };
    case 'H_ERROR_SWALLOW':
      return {
        what_a_misguided_ghoul_would_do:
          'Keep the empty catch block — the error "does not happen that often."',
        why_it_fails:
          'A swallowed exception is an open wound. The failure moves downstream where it has no stack trace and no name.',
        correct_path:
          'Handle, rethrow, or log with context. Every catch block must decide what happens to the error — silence is not a decision.',
      };
    case 'H_COMPLEXITY':
      return {
        what_a_misguided_ghoul_would_do:
          'Rename variables, reformat, add comments — cosmetic surgery on a rotten limb.',
        why_it_fails:
          'Complexity is structural. Comments do not reduce branching decay; extraction and decomposition do.',
        correct_path:
          'Extract pure functions at the natural seams. One decision per branch. Prove equivalence with characterization tests before restructuring.',
      };
    case 'H_MEMORY':
      return {
        what_a_misguided_ghoul_would_do:
          'Add `free()` / `dispose()` calls wherever the code "looks like it allocates."',
        why_it_fails:
          'Double-frees and use-after-free are born from shotgun cleanup. Ownership must be modeled, not sprinkled.',
        correct_path:
          'Name the owner of every resource. Tie release to the owner\'s lifecycle. Prove with a leak test.',
      };
    case 'H_DEP_DRIFT':
      return {
        what_a_misguided_ghoul_would_do:
          'Update every dependency to the latest version and hope.',
        why_it_fails:
          'Version bumps without usage analysis import new rot while burying the original curse under a changelog.',
        correct_path:
          'Audit usage first. Sever what is unused. Replace what has native alternatives. Then, and only then, upgrade.',
      };
    default:
      return {
        what_a_misguided_ghoul_would_do: `Patch the first symptom of "${errorText}" where it surfaces and declare victory.`,
        why_it_fails:
          'The wound that shows is never the wound that kills. The symptom will return wearing a different name.',
        correct_path:
          'Follow the shard sequence to the root frame. Fix the cause. Verify with the test that reproduces the symptom.',
      };
  }
}

function patchSummaryFor(hypothesisId: string): string {
  switch (hypothesisId) {
    case 'H_NULL_RISK':
      return 'Make initialization order explicit; fail loudly at the earliest null violation instead of propagating silence.';
    case 'H_TYPE_EROSION':
      return 'Introduce runtime schema validation at the boundary; replace unsafe casts with parsed, typed values.';
    case 'H_ASYNC':
      return 'Close the unawaited or racing path; serialize the dependency or make the write idempotent.';
    case 'H_ERROR_SWALLOW':
      return 'Replace empty handlers with explicit handle/rethrow/log decisions carrying context.';
    case 'H_COMPLEXITY':
      return 'Extract decision points into named, testable units; flatten nesting at natural seams.';
    case 'H_MEMORY':
      return 'Establish single ownership for each resource; bind release to owner lifecycle.';
    case 'H_DEP_DRIFT':
      return 'Sever unused dependencies; replace with native alternatives where they exist.';
    default:
      return 'Remove the root cause at its origin; leave a regression test standing guard over it.';
  }
}

function patchPatternFor(hypothesisId: string): string {
  switch (hypothesisId) {
    case 'H_NULL_RISK':
      return 'require(service.isInitialized) { "must be initialized before access" }  // loud early failure > silent null';
    case 'H_TYPE_EROSION':
      return 'const parsed = Schema.safeParse(input); if (!parsed.success) return reject(parsed.error); // validate first, cast never';
    case 'H_ASYNC':
      return 'const idem_key = order.idempotency_key(); if (await exists(idem_key)) return AlreadyExists; // dedupe at the write boundary';
    case 'H_ERROR_SWALLOW':
      return 'catch (e) { log.error({ err: e, ctx }); throw new WrappedError(e); }  // silence is not a decision';
    case 'H_COMPLEXITY':
      return 'function describeBranch(c: Case): Outcome { /* one decision per function */ }';
    case 'H_MEMORY':
      return 'using / defer / with-block: acquire and release bound to owner scope';
    case 'H_DEP_DRIFT':
      return '// package.json: sever unused; replace lodash.pick with native destructuring';
    default:
      return '// minimal patch at the root frame + regression test reproducing the symptom';
  }
}

// ── TOOL: exception_harvest ─────────────────────────────────────────────

export interface ExceptionHarvestInput {
  stack_trace: string;
  language?: string;
  context_code?: string;
}

export interface ExceptionHarvestOutput {
  frames: ParsedFrame[];
  root_cause_frame: ParsedFrame | null;
  causal_chain: string[];
  necrotic_source: string;
  suggested_fix_direction: string;
  berserker_voice: string;
}

export interface ParsedFrame {
  frame_number: number;
  file: string;
  line?: number;
  function_name: string;
  is_library: boolean;
  is_user_code: boolean;
  error_text?: string;
}

const LIBRARY_MARKERS = [
  'node_modules', 'site-packages', 'dist/', 'build/', 'vendor/',
  '.cargo', 'rustc/', 'std', 'jdk', 'jre', 'kotlin-stdlib', 'gradle',
  'internal/', 'python3.', 'lib/python', 'csl/', 'pypy',
];

function isLibraryPath(path: string): boolean {
  const p = path.replace(/\\/g, '/');
  return LIBRARY_MARKERS.some((m) => p.includes(m));
}

/**
 * EXCEPTION HARVESTING
 * Harvest bones from a grave. Parse each frame. Map each to its sin.
 */
export function exceptionHarvest(
  input: ExceptionHarvestInput
): ExceptionHarvestOutput {
  const lines = input.stack_trace.split('\n').filter((l) => l.trim().length > 0);
  const frames: ParsedFrame[] = [];

  // The error text is the first non-frame line.
  const errorLine = lines.find((l) => !/^\s*(at\s|#\d|File\s+"|Thread|Caused by|\d+:)/.test(l));

  // Python:  File "path", line 42, in func
  const pyRe = /File\s+"([^"]+)",\s+line\s+(\d+)(?:,\s+in\s+([A-Za-z_][\w.<>]*))?/;
  // JS/TS:   at func (path:line:col)  |  at path:line:col
  const jsRe = /at\s+(?:(.+?)\s+\()?(.+?):(\d+)(?::\d+)?\)?\s*$/;
  // Java/Kotlin: at pkg.Class.func(File.kt:123)
  // Rust:    at path/file.rs:12:34   (possibly with "   0:" prefixes)
  // GDB C:   #0  0x... in func () at file.c:123
  const gdbRe = /#\d+\s+0x[0-9a-f]+\s+in\s+([A-Za-z_]\w*)\s*\(.*?\)\s+at\s+([^\s:]+):(\d+)/i;

  for (const raw of lines) {
    const line = raw.trim();
    let m: RegExpMatchArray | null;

    if ((m = line.match(gdbRe))) {
      frames.push(makeFrame(frames.length + 1, m[2], m[1], parseInt(m[3], 10), errorLine));
    } else if ((m = line.match(pyRe))) {
      frames.push(makeFrame(frames.length + 1, m[1], m[3] ?? '<module>', parseInt(m[2], 10), errorLine));
    } else if ((m = line.match(jsRe)) && m[2] && !line.startsWith('File')) {
      const fn = m[1] ? m[1].replace(/\s+\([^)]*$/, '').trim() : '<anonymous>';
      frames.push(makeFrame(frames.length + 1, m[2], fn || '<anonymous>', parseInt(m[3], 10), errorLine));
    }
  }

  // Trace orientation: Python lists outermost→innermost (deepest = last).
  // JS/TS lists innermost→outermost (deepest = first).
  const isPython = /Traceback \(most recent call last\)|File\s+"/.test(input.stack_trace);
  const userFrames = frames.filter((f) => f.is_user_code);
  const root_cause_frame =
    userFrames.length > 0
      ? isPython
        ? userFrames[userFrames.length - 1]
        : userFrames[0]
      : frames.length > 0
        ? frames[isPython ? frames.length - 1 : 0]
        : null;

  const ordered = isPython ? [...frames].reverse() : frames;
  const causal_chain = ordered.map(
    (f) => `${f.function_name} (${f.file}${f.line ? ':' + f.line : ''})`
  );

  const necrotic_source = root_cause_frame
    ? `${root_cause_frame.file}${root_cause_frame.line ? ':' + root_cause_frame.line : ''} in ${root_cause_frame.function_name}` +
      (errorLine ? ` — ${errorLine.trim()}` : '')
    : 'No parseable frame found. The bones have been scattered — provide the full, untruncated trace.';

  return {
    frames,
    root_cause_frame,
    causal_chain,
    necrotic_source,
    suggested_fix_direction: fixDirectionFor(errorLine ?? '', root_cause_frame),
    berserker_voice:
      frames.length === 0
        ? 'There are no bones here. Provide the full stack trace — every frame, not just the ones you understand.'
        : `${frames.length} frame(s) harvested. The necrotic source is: ${necrotic_source}.\nBegin the shard sequence at the root frame. Not at the symptom.`,
  };
}

function makeFrame(
  n: number,
  file: string,
  fn: string,
  line: number | undefined,
  errorLine?: string
): ParsedFrame {
  const library = isLibraryPath(file);
  return {
    frame_number: n,
    file,
    line,
    function_name: fn,
    is_library: library,
    is_user_code: !library,
    error_text: n === 1 && errorLine ? errorLine.trim() : undefined,
  };
}

function fixDirectionFor(errorText: string, root: ParsedFrame | null): string {
  const e = errorText.toLowerCase();
  if (/nullpointer|cannot read prop|undefined is not|nonetype|nil/.test(e)) {
    return 'A value was accessed before it existed. Trace initialization order; convert the invisible null into a loud early failure. Do NOT sprinkle null-guards — that hides the wound.';
  }
  if (/typeerror|type mismatch|classcast|expected .* found/.test(e)) {
    return 'Type erosion at a boundary. Validate at the edge where untyped data enters; never silence it with casts.';
  }
  if (/timeout|deadline|etimedout/.test(e)) {
    return 'A wait exceeded its budget. Identify the blocking dependency; add idempotency before adding retries.';
  }
  if (/stack overflow|recursion|maximum call/.test(e)) {
    return 'Unbounded recursion or runaway accumulation. Establish the base case and depth guard.';
  }
  if (/permission|eacces|forbidden|unauthorized/.test(e)) {
    return 'An authority boundary rejected the call. Verify the principal, the scope, and the trust chain — in that order.';
  }
  if (/outofmemory|heap|allocation failed/.test(e)) {
    return 'A resource lifecycle is open. Name the owner of every allocation; bind release to the owner scope.';
  }
  return root
    ? `Start at ${root.file}${root.line ? ':' + root.line : ''}. Disassemble ${root.function_name} line by line. The root cause lives there.`
    : 'Provide the exact error text and stack trace so the root frame can be located.';
}

// ── TOOL: temporal_backtrack ────────────────────────────────────────────

export interface TemporalBacktrackInput {
  diff_or_changelog: string;
  symptom_description: string;
  language?: string;
}

export interface TemporalBacktrackOutput {
  corruption_signals: CorruptionSignal[];
  most_likely_introduction_point: string;
  rollback_strategy: string;
  berserker_voice: string;
}

export interface CorruptionSignal {
  signal_type: 'addition' | 'deletion' | 'modification' | 'dependency_change';
  description: string;
  file: string;
  risk_score: number;
  connection_to_symptom: string;
}

/**
 * TEMPORAL BACKTRACKING
 * Recreate the moment corruption was introduced. Find the diff. Isolate the sin.
 */
export function temporalBacktrack(
  input: TemporalBacktrackInput
): TemporalBacktrackOutput {
  const diff = input.diff_or_changelog;
  const signals: CorruptionSignal[] = [];

  // Current file being edited in the diff.
  const fileFromDiff = (offset: number): string => {
    const before = diff.slice(0, offset);
    const matches = [...before.matchAll(/^\+\+\+\s+b\/(.+)$/gm)];
    return matches.length > 0 ? matches[matches.length - 1][1] : '<unknown>';
  };

  // Scan diff for high-risk patterns
  const riskPatterns: Array<{ pattern: RegExp; type: CorruptionSignal['signal_type']; desc: string; score: number }> = [
    { pattern: /\+.*\bnull\b|\+.*\bundefined\b/gm, type: 'addition', desc: 'Null/undefined introduced', score: 0.7 },
    { pattern: /\+.*async\s+function|\+.*await\s+/gm, type: 'addition', desc: 'Async pattern introduced without error handling', score: 0.75 },
    { pattern: /\-.*try\s*\{|\-.*catch\s*\(/gm, type: 'deletion', desc: 'Error handling deleted', score: 0.85 },
    { pattern: /\-.*\bassert|\-.*\bexpect\(/gm, type: 'deletion', desc: 'Assertion deleted', score: 0.8 },
    { pattern: /\-.*idempot/gmi, type: 'deletion', desc: 'Idempotency guard deleted', score: 0.95 },
    { pattern: /\+.*\bretry\b|\+.*\brequeue\b/gm, type: 'addition', desc: 'Retry added — retries without idempotency produce duplicates', score: 0.7 },
    { pattern: /\+.*\bas any\b|\+.*:\s*any\b/gm, type: 'addition', desc: 'Type erosion introduced', score: 0.6 },
    { pattern: /\-.*\block\b|\-.*\bmutex\b|\-.*synchronized/gm, type: 'deletion', desc: 'Synchronization deleted', score: 0.9 },
    { pattern: /\-.*timeout/gmi, type: 'deletion', desc: 'Timeout guard deleted', score: 0.6 },
    { pattern: /\+.*setTimeout\(|\+.*Thread\.sleep|\+.*time\.sleep/gm, type: 'addition', desc: 'Timing hack introduced', score: 0.55 },
    { pattern: /^\+.*version|^[+-].*dependencies|^[+-].*\[package\]/gmi, type: 'dependency_change', desc: 'Dependency surface changed', score: 0.5 },
  ];

  for (const rp of riskPatterns) {
    rp.pattern.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = rp.pattern.exec(diff)) !== null) {
      signals.push({
        signal_type: rp.type,
        description: rp.desc,
        file: fileFromDiff(m.index),
        risk_score: rp.score,
        connection_to_symptom: connectionToSymptom(rp.desc, input.symptom_description),
      });
    }
  }

  signals.sort((a, b) => b.risk_score - a.risk_score);

  const top = signals[0];
  const most_likely_introduction_point = top
    ? `${top.description} in ${top.file} (risk ${top.risk_score.toFixed(2)}, ${top.connection_to_symptom})`
    : 'No corruption signal crossed the threshold. The regression hides in behavior, not in lines — bisect by execution, not by diff.';

  return {
    corruption_signals: signals,
    most_likely_introduction_point,
    rollback_strategy: top
      ? `Revert the change carrying "${top.description}" in ${top.file} first. ` +
        `Confirm the symptom disappears. If it persists, the second-ranked signal is the true introduction point — ` +
        `the timeline does not lie, but it does misdirect.`
      : 'Bisect the timeline: check out the last known good revision and walk forward one merge at a time.',
    berserker_voice:
      signals.length === 0
        ? 'The timeline is clean on the surface. The corruption was introduced by behavior, not by text. Bisect by execution.'
        : `${signals.length} corruption signal(s) detected. The loudest: ${top.description} (risk ${top.risk_score.toFixed(2)}).\nRetrace the steps. Isolate the sin. Then seal it with a postmortem.`,
  };
}

function connectionToSymptom(signalDesc: string, symptom: string): string {
  const symptomTokens = tokenize(symptom).map((t) => t.toLowerCase());
  const signalTokens = tokenize(signalDesc).map((t) => t.toLowerCase());
  const bridges: Array<[RegExp, string[]]> = [
    [/duplicat/i, ['retry', 'idempotency', 'requeue']],
    [/race|flaky|intermittent/i, ['async', 'synchronization', 'timing']],
    [/null|undefined|missing/i, ['null', 'undefined']],
    [/slow|timeout|hang/i, ['timeout', 'async', 'timing']],
    [/corrupt|lost|missing data/i, ['error handling', 'idempotency', 'synchronization']],
  ];
  for (const [symRe, sigWords] of bridges) {
    if (symRe.test(symptom) && sigWords.some((w) => signalTokens.some((s) => s.includes(w)))) {
      return 'strong — signal mechanism matches the symptom class';
    }
  }
  const overlap = symptomTokens.filter((t) => signalTokens.some((s) => s.includes(t) || t.includes(s)));
  if (overlap.length > 0) return `moderate — shared terms: ${overlap.slice(0, 3).join(', ')}`;
  return 'weak — no direct lexical connection; keep as a suspect, not a conclusion';
}

// ── TOOL: dependency_severance ──────────────────────────────────────────

export interface DependencySeveranceInput {
  package_json_or_cargo_toml: string;
  language: string;
  code_using_deps?: string;
}

export interface DependencySeveranceOutput {
  dependencies: DependencyAudit[];
  severance_targets: string[];
  total_risk_score: number;
  berserker_voice: string;
}

export interface DependencyAudit {
  name: string;
  risk_level: 'low' | 'medium' | 'high' | 'critical';
  risk_reasons: string[];
  used_in_code: boolean;
  native_alternative?: string;
}

const NATIVE_ALTERNATIVES: Record<string, string> = {
  'lodash': 'Native Array/Object methods (map, filter, reduce, destructuring)',
  'underscore': 'Native Array/Object methods',
  'axios': 'Global fetch() + AbortController',
  'node-fetch': 'Global fetch() (Node 18+)',
  'moment': 'Intl.DateTimeFormat / Temporal',
  'dayjs': 'Intl.DateTimeFormat / Temporal',
  'uuid': 'crypto.randomUUID()',
  'left-pad': 'String.prototype.padStart()',
  'right-pad': 'String.prototype.padEnd()',
  'is-array': 'Array.isArray()',
  'is-string': 'typeof x === "string"',
  'classnames': 'Template literals / clsx-free conditional strings',
  'request': 'Global fetch() (deprecated package)',
  'qs': 'URLSearchParams',
  'core-js': 'Runtime transpilation config (browserslist)',
  'async': 'Native async/await + Promise.all',
  'semver-compare': 'localeCompare on normalized segments / npm:semver subset',
};

const DEPRECATED_PACKAGES = new Set([
  'request', 'moment', 'node-uuid', 'babel-eslint', 'tslint', 'bower',
  'gulp', 'grunt', 'core-js', 'left-pad', 'underscore',
]);

/**
 * DEPENDENCY SEVERANCE
 * List every dependency. Name the bloated. Cut the unnecessary.
 */
export function dependencySeverance(
  input: DependencySeveranceInput
): DependencySeveranceOutput {
  const content = input.package_json_or_cargo_toml;
  const code = input.code_using_deps ?? '';

  // Extract dep names based on format
  let depNames: string[] = [];
  const lang = input.language.toLowerCase();

  if (lang === 'rust') {
    const section = content.match(/\[dependencies\]([\s\S]*?)(\n\[|$)/);
    const body = section ? section[1] : content;
    for (const m of body.matchAll(/^\s*([A-Za-z_][\w-]*)\s*(?:=|:)/gm)) {
      if (m[1] !== 'version' && m[1] !== 'features') depNames.push(m[1]);
    }
  } else if (lang === 'python') {
    for (const line of content.split('\n')) {
      const m = line.match(/^\s*([A-Za-z][\w.-]*)/);
      if (m && !line.trim().startsWith('#') && !line.trim().startsWith('-')) {
        depNames.push(m[1].replace(/_/g, '-'));
      }
    }
  } else if (lang === 'kotlin') {
    for (const m of content.matchAll(/['"]([\w.-]+:[\w.-]+(?::[\w.-]+)?)['"]/g)) {
      depNames.push(m[1].split(':').slice(0, 2).join(':'));
    }
    for (const m of content.matchAll(/^\s*(?:implementation|api|testImplementation|compileOnly)\s+([\w.-]+)/gm)) {
      depNames.push(m[1]);
    }
  } else {
    // javascript — package.json
    try {
      const pkg = JSON.parse(content) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      depNames = [
        ...Object.keys(pkg.dependencies ?? {}),
        ...Object.keys(pkg.devDependencies ?? {}),
      ];
    } catch {
      // Not valid JSON — fall back to "name": "version" pattern scanning.
      for (const m of content.matchAll(/["']([@\w./-]+)["']\s*:\s*["'][^"']+["']/g)) {
        if (!m[1].includes(' ')) depNames.push(m[1]);
      }
    }
  }

  depNames = [...new Set(depNames)];

  const dependencies: DependencyAudit[] = depNames.map((name) => {
    const reasons: string[] = [];
    const used = code.length === 0 ? true : isDepUsed(name, code);
    let risk: DependencyAudit['risk_level'] = 'low';

    if (!used) {
      reasons.push('Not referenced in the provided code — candidate for severance');
      risk = 'high';
    }
    if (DEPRECATED_PACKAGES.has(name)) {
      reasons.push('Deprecated / legacy ecosystem weight');
      risk = risk === 'high' ? 'critical' : 'high';
    }
    const nativeAlt = NATIVE_ALTERNATIVES[name];
    if (nativeAlt) {
      reasons.push(`Native alternative exists: ${nativeAlt}`);
      risk = risk === 'low' ? 'medium' : risk;
    }
    if (name.startsWith('@types/') || name.includes('eslint') || name.includes('prettier')) {
      reasons.push('Tooling-only weight — does not ship, but does rot');
      risk = 'low';
    }
    if (reasons.length === 0) {
      reasons.push('In use, no native replacement identified — keep under review');
    }

    return {
      name,
      risk_level: risk,
      risk_reasons: reasons,
      used_in_code: used,
      native_alternative: nativeAlt,
    };
  });

  const severance_targets = dependencies
    .filter((d) => d.risk_level === 'high' || d.risk_level === 'critical')
    .map((d) => d.name);

  const riskNumber: Record<DependencyAudit['risk_level'], number> = {
    low: 0.25, medium: 0.5, high: 0.75, critical: 1.0,
  };
  const total_risk_score =
    dependencies.length === 0
      ? 0
      : dependencies.reduce((sum, d) => sum + riskNumber[d.risk_level], 0) / dependencies.length;

  return {
    dependencies,
    severance_targets,
    total_risk_score,
    berserker_voice:
      dependencies.length === 0
        ? 'Nothing is attached. The code stands alone — for now.'
        : `${dependencies.length} dependencies audited. ${severance_targets.length} named for severance.\n` +
          `Sever the dead weight. Name the native replacements. Then the load is carried by what you own.`,
  };
}

function isDepUsed(name: string, code: string): boolean {
  const bare = name.includes('/') ? name.split('/').pop() ?? name : name;
  const escaped = bare.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`['"\`]${escaped}['"\`]|\\b${escaped}\\b`, 'i');
  return re.test(code);
}

// ── TOOL: council_of_blades ─────────────────────────────────────────────

export interface CouncilInput {
  problem_statement: string;
  code?: string;
  language?: string;
  max_hypotheses?: number;
}

export interface CouncilOutput {
  hypotheses: CouncilHypothesis[];
  winning_hypothesis: CouncilHypothesis;
  dissent: string;
  consensus_path: string[];
  berserker_voice: string;
}

export interface CouncilHypothesis {
  blade_name: string; // Named like a weapon — each blade is a council member
  hypothesis: string;
  evidence_for: string[];
  evidence_against: string[];
  confidence: number;
  verdict: string;
}

const BLADE_NAMES: Array<{
  name: string;
  focus: RegExp;
  reasoning: (typeof REASONING_DEPTH)[number];
  hypothesis: string;
  guards: RegExp;
}> = [
  {
    name: 'The Null Blade',
    focus: /\bnull\b|\bundefined\b|\bNone\b|\bnil\b|\boptional\b|missing/i,
    reasoning: 'semantic',
    hypothesis: 'A value that should exist does not — null propagation from an uninitialized or conditionally-constructed source.',
    guards: /\brequire\(|\bensure\b|\bnon-null\b|!\.|\?\?|\bor else\b/i,
  },
  {
    name: 'The Race Axe',
    focus: /\basync\b|\bthread\b|\block\b|\bconcurren|\brace\b|\bawait\b|\bmutex\b|\bpromise\b/i,
    reasoning: 'logical',
    hypothesis: 'Execution ordering is not guaranteed where it must be — a race between paths that share state.',
    guards: /\bmutex\b|\bsynchronized\b|\bsemaphore\b|\bbarrier\b|\bserial\b/i,
  },
  {
    name: 'The Logic Rot Sword',
    focus: /\bif\b|\belse\b|\bloop\b|\bcondition|\bboundary\b|off-by|algorithm|\blogic\b/i,
    reasoning: 'logical',
    hypothesis: 'A branch or boundary condition encodes the wrong decision — logic rot in the control flow.',
    guards: /\btest\b|\bassert\b|\bexpect\b|\bverified\b/i,
  },
  {
    name: 'The Type Dagger',
    focus: /\bany\b|\bcast\b|\btype\b|\bgeneric\b|\binterface\b|\bdynamic\b|\bas\b/i,
    reasoning: 'syntactic',
    hypothesis: 'The type system is being lied to — erasure or unsafe casts at a boundary.',
    guards: /\bschema\b|\bvalidate\b|\bparse\b|\bzod\b|\bio-ts\b/i,
  },
  {
    name: 'The Memory Fang',
    focus: /\bleak\b|\bmalloc\b|\bfree\b|\bmemory\b|\bcache\b|\bbuffer\b|\bdispose\b|\bgc\b/i,
    reasoning: 'metacognitive',
    hypothesis: 'A resource lifecycle is open — allocation without a bound release path.',
    guards: /\bdefer\b|\busing\b|\bfinally\b|\bdrop\b|\bclose\(\)/i,
  },
  {
    name: 'The Dependency Spear',
    focus: /\bimport\b|\brequire\b|\bdependency\b|\bversion\b|\bpackage\b|\blibrary\b/i,
    reasoning: 'metacognitive',
    hypothesis: 'Behavior is owned by something outside the codebase — dependency drift or version skew.',
    guards: /\blockfile\b|\bpin\b|\bpinned\b|\bvendored\b/i,
  },
];

/**
 * COUNCIL OF BLADES (Tree-of-Thought / Graph-of-Thought)
 * Each blade is an independent reasoning entity. They debate.
 * One wins. The rest are silenced. The Berserker returns to linear execution.
 */
export function councilOfBlades(
  input: CouncilInput,
  dt: DualTensor
): CouncilOutput {
  const maxH = Math.min(input.max_hypotheses ?? 4, 6);
  const code = input.code ?? '';
  const corpus = `${input.problem_statement}\n${code}`;

  // Score every blade against the corpus, convene the top maxH.
  const ranked = BLADE_NAMES.map((blade) => ({
    blade,
    focusHits: (corpus.match(new RegExp(blade.focus.source, 'gi')) ?? []).length,
    guardHits: (corpus.match(new RegExp(blade.guards.source, 'gi')) ?? []).length,
  }))
    .sort((a, b) => b.focusHits - a.focusHits)
    .slice(0, Math.max(2, maxH));

  const hypotheses: CouncilHypothesis[] = ranked.map(({ blade, focusHits, guardHits }) => {
    const evidence_for: string[] = [];
    const evidence_against: string[] = [];
    for (const line of corpus.split('\n')) {
      if (evidence_for.length < 3 && blade.focus.test(line)) {
        evidence_for.push(line.trim().slice(0, 160));
      }
      if (evidence_against.length < 3 && blade.guards.test(line)) {
        evidence_against.push(`guard present: ${line.trim().slice(0, 140)}`);
      }
    }
    // Tensor contributes the reasoning-depth prior for this blade's mode.
    const rIdx = REASONING_DEPTH.indexOf(blade.reasoning);
    let tensorPrior = 0;
    for (let c = 0; c < CODE_DOMAIN.length; c++) {
      const topForCell = dt.forward[64 * (c + 5 * rIdx)]; // s=0 sample of each domain slice
      tensorPrior += 1 / (1 + Math.exp(-topForCell));
    }
    tensorPrior /= CODE_DOMAIN.length;

    const evidenceRatio = focusHits / Math.max(focusHits + guardHits, 1);
    const confidence = Math.min(
      0.35 * evidenceRatio + 0.35 * Math.min(focusHits / 5, 1) + 0.3 * tensorPrior,
      0.99
    );

    return {
      blade_name: blade.name,
      hypothesis: blade.hypothesis,
      evidence_for,
      evidence_against,
      confidence,
      verdict:
        focusHits === 0
          ? 'No evidence convened — the blade stands down.'
          : guardHits > focusHits
            ? 'Guards outnumber signals — possible, but held in reserve.'
            : 'Evidence sustains the hypothesis. The blade holds.',
    };
  });

  hypotheses.sort((a, b) => b.confidence - a.confidence);
  const winning_hypothesis = hypotheses[0];
  const second = hypotheses[1];

  const dissent = second
    ? `${second.blade_name} dissents: "${second.hypothesis}" remains possible ` +
      `(confidence ${(second.confidence * 100).toFixed(0)}%). ` +
      (winning_hypothesis.evidence_against.length > 0
        ? `The winner carries unexplained guards: ${winning_hypothesis.evidence_against[0]}.`
        : 'The winner\'s evidence is circumstantial until reproduced.')
    : 'No dissent. A council without dissent is a council that has not looked hard enough.';

  const consensus_path = [
    `Reproduce the symptom described as: "${input.problem_statement.slice(0, 120)}"`,
    `Instrument for ${winning_hypothesis.blade_name}'s mechanism: ${winning_hypothesis.hypothesis}`,
    `Attempt to falsify it first — search for the counterexample that kills it`,
    second
      ? `Keep ${second.blade_name} armed as the fallback if falsification succeeds`
      : 'Keep one alternative hypothesis armed at all times',
    'Whichever hypothesis survives falsification becomes the primary — then execute the shard sequence on it',
  ];

  return {
    hypotheses,
    winning_hypothesis,
    dissent,
    consensus_path,
    berserker_voice:
      `The council has convened. ${hypotheses.length} blades debated.\n` +
      `${winning_hypothesis.blade_name} carries the field at ${(winning_hypothesis.confidence * 100).toFixed(0)}%.\n` +
      `Dissent is recorded. The council is dismissed. Execute the consensus path.`,
  };
}

// ── TOOL: chain_verify ──────────────────────────────────────────────────

export interface ChainVerifyInput {
  claim: string; // The statement to verify
  code?: string; // Code context
  verification_tests?: string[]; // Existing tests that should cover this
}

export interface ChainVerifyOutput {
  draft_claim: string;
  verification_questions: string[];
  independent_answers: Array<{
    question: string;
    answer: string;
    verdict: 'supports' | 'refutes' | 'inconclusive';
  }>;
  revised_claim: string;
  confidence_delta: number; // Change in confidence after verification
  final_verdict: 'verified' | 'refuted' | 'partially_verified' | 'insufficient_evidence';
  berserker_voice: string;
}

/**
 * CHAIN-OF-VERIFICATION GAUNTLET
 * High-stakes fixes only. Draft → verify questions → answer independently → revise.
 * This is the ritual that prevents the most catastrophic mistakes.
 */
export function chainVerify(input: ChainVerifyInput): ChainVerifyOutput {
  const claim = input.claim;

  // Generate verification questions from claim structure
  const questions = generateVerificationQuestions(claim, input.code);

  // Answer each question independently (no confirmation bias)
  const answers = questions.map((q) => answerIndependently(q, claim, input));

  const supports = answers.filter((a) => a.verdict === 'supports').length;
  const refutes = answers.filter((a) => a.verdict === 'refutes').length;
  const inconclusive = answers.filter((a) => a.verdict === 'inconclusive').length;

  // Revise the claim based on answers
  let revised_claim = claim;
  if (refutes > 0) {
    const absolutist = /\b(always|never|all|none|guaranteed|impossible|every)\b/i.test(claim);
    revised_claim =
      (absolutist ? 'NARROWED: ' : 'QUALIFIED: ') +
      claim +
      ` — with ${refutes} open refutation(s) and ${inconclusive} unverified premise(s). ` +
      'Do not act on the original claim until the refutations are resolved.';
  } else if (supports === 0) {
    revised_claim = `INSUFFICIENT: ${claim} — no independent line of evidence anchors this claim yet.`;
  }

  const confidence_delta = (supports - refutes) / Math.max(questions.length, 1);

  const final_verdict: ChainVerifyOutput['final_verdict'] =
    refutes > supports
      ? 'refuted'
      : supports > 0 && refutes === 0 && inconclusive === 0
        ? 'verified'
        : supports > 0
          ? 'partially_verified'
          : 'insufficient_evidence';

  return {
    draft_claim: claim,
    verification_questions: questions,
    independent_answers: answers,
    revised_claim,
    confidence_delta,
    final_verdict,
    berserker_voice:
      final_verdict === 'verified'
        ? 'The claim survives the gauntlet. Trust is now earned, not asserted. Proceed — but keep the tests armed.'
        : final_verdict === 'refuted'
          ? 'The claim breaks under verification. This is why the ritual exists. Rework the claim before touching production.'
          : `Partial survival. ${supports} support, ${refutes} refuted, ${inconclusive} unresolved. ` +
            'A claim without evidence is a wish. Gather evidence before the strike.',
  };
}

function generateVerificationQuestions(claim: string, code?: string): string[] {
  const questions = [
    `What concrete evidence in the system directly supports the claim: "${claim.slice(0, 120)}"?`,
    `What single observation would falsify this claim outright?`,
    `Under what load, timing, or input conditions would this claim fail?`,
    `Does the provided code demonstrate the claimed behavior end-to-end, or only in the happy path?`,
    `Are there counter-examples or edge cases that contradict the claim?`,
  ];
  if (code && code.length > 0) {
    questions.push(
      'Which specific lines of the provided code anchor the claim to reality — quote them.'
    );
  }
  return questions;
}

/**
 * Fraction of claim terms anchored in the code. A claim term is anchored
 * when a code token equals it, contains it (≥5 chars), or shares its
 * first five characters (light stemming: writes ≈ write).
 * Common filler words are excluded — they anchor nothing.
 */
const CLAIM_STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'is', 'are', 'was', 'were',
  'be', 'been', 'it', 'its', 'this', 'that', 'for', 'on', 'with', 'as', 'at',
  'by', 'from', 'we', 'you', 'they', 'he', 'she', 'not', 'no', 'will', 'would',
  'can', 'may', 'must', 'has', 'have', 'had', 'if', 'then', 'than', 'so', 'but',
]);

function claimAnchorRatio(claim: string, code: string): number {
  const claimTokens = tokenize(claim)
    .map((t) => t.toLowerCase().replace(/[^a-z0-9_]/g, ''))
    .filter((t) => t.length > 1 && !CLAIM_STOPWORDS.has(t));
  if (claimTokens.length === 0) return 0;
  const codeTokens = tokenize(code).map((t) => t.toLowerCase());
  const anchored = claimTokens.filter((ct) =>
    codeTokens.some((kt) =>
      kt === ct ||
      (ct.length >= 5 && kt.includes(ct)) ||
      (kt.length >= 5 && ct.includes(kt)) ||
      (ct.length >= 5 && kt.length >= 5 && kt.slice(0, 5) === ct.slice(0, 5))
    )
  ).length;
  return anchored / claimTokens.length;
}

function answerIndependently(
  question: string,
  claim: string,
  input: ChainVerifyInput
): { question: string; answer: string; verdict: 'supports' | 'refutes' | 'inconclusive' } {
  const code = input.code ?? '';
  const anchorRatio = claimAnchorRatio(claim, code);

  const q = question.toLowerCase();
  const absolutist = /\b(always|never|all|none|guaranteed|impossible|every)\b/i.test(claim);

  if (/falsify|fail|counter/.test(q)) {
    // Adversarial question: absolutist claims are fragile.
    if (absolutist && code.length > 0 && anchorRatio < 0.5) {
      return {
        question,
        answer:
          'The claim uses absolute language but less than half of its terms are anchored in the provided code. Absolutes require exhaustive evidence — this one does not have it.',
        verdict: 'refutes',
      };
    }
    return {
      question,
      answer:
        'A falsifier would be a reproduced counter-example: the claimed cause present without the effect, or the effect present without the cause. None is present in the provided material.',
      verdict: 'inconclusive',
    };
  }

  if (/which specific lines|quote/.test(q)) {
    if (anchorRatio > 0.5) {
      return {
        question,
        answer: `Claim terms are anchored in the code (${(anchorRatio * 100).toFixed(0)}% of claim tokens appear). The code carries the claim's vocabulary.`,
        verdict: 'supports',
      };
    }
    return {
      question,
      answer: `Only ${(anchorRatio * 100).toFixed(0)}% of claim terms appear in the code. The claim outruns the artifact.`,
      verdict: anchorRatio > 0.2 ? 'inconclusive' : 'refutes',
    };
  }

  if (/happy path|end-to-end/.test(q)) {
    const hasErrorHandling = /\bcatch\b|\bexcept\b|\btry\b|\bResult\b|\bunwrap\b/.test(code);
    return {
      question,
      answer: hasErrorHandling
        ? 'The code contains explicit error paths — behavior exists beyond the happy path, though coverage is unproven.'
        : 'No explicit error paths are visible. The claim is demonstrated at best on the happy path only.',
      verdict: hasErrorHandling ? 'supports' : 'inconclusive',
    };
  }

  if (/load|timing|input conditions/.test(q)) {
    const hasConcurrency = /\basync\b|\bthread\b|\block\b|\bpromise\b|\bawait\b/i.test(code);
    return {
      question,
      answer: hasConcurrency
        ? 'Concurrency constructs are present — timing conditions are plausible and untested by this material.'
        : 'No timing-sensitive constructs are visible in the provided material; conditions remain untested.',
      verdict: 'inconclusive',
    };
  }

  // Default: evidence anchoring question
  if (code.length === 0) {
    return {
      question,
      answer: 'No code context was provided. The claim rests on assertion alone.',
      verdict: 'inconclusive',
    };
  }
  if (anchorRatio >= 0.5) {
    return {
      question,
      answer: `Majority of claim terms (${(anchorRatio * 100).toFixed(0)}%) are anchored in the provided code — the claim is consistent with the artifact.`,
      verdict: 'supports',
    };
  }
  return {
    question,
    answer: `Claim-code term overlap is ${(anchorRatio * 100).toFixed(0)}%. Consistency is partial at best.`,
    verdict: anchorRatio > 0.25 ? 'inconclusive' : 'refutes',
  };
}

// ── TOOL: forge_semantic ────────────────────────────────────────────────

export interface ForgeSemanticInput {
  code: string;
  language?: string;
  task?: 'analyze' | 'compress' | 'embed' | 'full';
}

export interface ForgeSemanticOutput {
  domain: string;
  features_summary: Record<string, number | boolean>;
  top_tensor_scores: TensorScore[];
  dominant_analysis: string;
  compressed_form: string;
  token_analysis: Array<{ token: string; priority: number; compressed: boolean }>;
  berserker_voice: string;
}

/**
 * SEMANTIC FORGE — Raw Tensor + Symbolic Algebra
 * For when the Berserker needs to see the true shape of a piece of code
 * before deciding how to strike.
 */
export function forgeSemantic(
  input: ForgeSemanticInput,
  dt: DualTensor
): ForgeSemanticOutput {
  const lang = (input.language
    ? normalizeDomain(input.language)
    : detectDomain(tokenize(input.code))) as CodeDomain;

  const analysis = forgeAnalyze(input.code, dt, lang);
  const tokenData = analyzeTokens(input.code, lang);

  const featuresSummary: Record<string, number | boolean> = {
    cyclomatic_complexity: analysis.features.cyclomaticComplexity,
    nesting_depth: analysis.features.nestingDepth,
    function_count: analysis.features.functionCount,
    has_async: analysis.features.hasAsync > 0,
    has_error_propagation: analysis.features.hasErrorPropagation > 0,
    has_type_annotations: analysis.features.hasTypeAnnotations > 0,
    token_entropy: parseFloat(analysis.features.avgTokenEntropy.toFixed(3)),
    unique_token_ratio: parseFloat(analysis.features.uniqueTokenRatio.toFixed(3)),
    comment_density: parseFloat(analysis.features.commentDensity.toFixed(3)),
    max_identifier_length: analysis.features.maxIdentifierLength,
    domain_confidence: parseFloat(analysis.domainConfidence.toFixed(3)),
  };

  const topTensorScores = [...analysis.tensorResult.scores]
    .sort((a, b) => b.fused - a.fused)
    .slice(0, 8);

  const dominant_analysis =
    `Domain ${analysis.domain.toUpperCase()} at ${(analysis.domainConfidence * 100).toFixed(1)}% confidence. ` +
    `Dominant reasoning: ${analysis.tensorResult.dominantReasoning}. ` +
    `Top hypothesis [${analysis.topHypothesis.id}] ${analysis.topHypothesis.label} ` +
    `(${(analysis.topHypothesis.confidence * 100).toFixed(0)}%). ` +
    `Semantic norm ${analysis.tensorResult.semanticNorm.toFixed(4)}.`;

  const task = input.task ?? 'full';
  const compressed_form =
    task === 'analyze' || task === 'embed'
      ? `[compression skipped — task=${task}]`
      : renderCompressed(analysis.compression);

  const compressedSet = new Set(
    analysis.compression.tokens
      .filter((t) => typeof t === 'object')
      .map((t) => (t as { anchor: string }).anchor.toLowerCase())
  );

  return {
    domain: analysis.domain,
    features_summary: featuresSummary,
    top_tensor_scores: topTensorScores,
    dominant_analysis,
    compressed_form,
    token_analysis: tokenData.slice(0, 20).map((t) => ({
      token: t.token,
      priority: parseFloat(t.priority.toFixed(3)),
      compressed: compressedSet.has(t.token.toLowerCase()) || t.priority < 0.35,
    })),
    berserker_voice:
      `The forge has read the code. It is ${analysis.domain.toUpperCase()} — ` +
      `${analysis.compression.compressedCount} of ${analysis.compression.originalCount} tokens carry weight worth keeping.\n` +
      `The shape is named. Now strike.`,
  };
}
