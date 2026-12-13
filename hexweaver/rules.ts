// ============================================================
// THE HEXWEAVER'S GRIMOIRE OF CURSED PATTERNS
// "The code rots like flesh. He does not patch. He excises."
//
// Each rule is a named curse: a pattern, a severity, and the
// ward that binds it. Deterministic. Line-based. No mercy.
// ============================================================

import { applyRules, type CursedRule, type RuleMatch, severityCounts } from "legion-core";

export const CURSED_RULES: CursedRule[] = [
  {
    id: "weak-ward-any",
    pattern: /:\s*any\b|<any>|\bas any\b|:\s*Any\b|<dynamic>/,
    severity: "major",
    category: "type_erosion",
    title: "Weak Ward",
    description: "Use of 'any'/dynamic detected. The type system is bleeding.",
    ward: "Name the true type. Validate at the boundary. Cast never.",
  },
  {
    id: "mortal-whisper",
    pattern: /console\.log\(|print\(.*debug|fmt\.Print|System\.out\.print|puts\s+["']/,
    severity: "minor",
    category: "debug_residue",
    title: "Mortal Whispers",
    description: "Leftover debugging output found. Silent failures may hide here.",
    ward: "Remove it, or route it through the sanctioned logger with context.",
  },
  {
    id: "unfulfilled-promise",
    pattern: /TODO|FIXME|HACK\b|XXX\b|PLACEHOLDER/i,
    severity: "major",
    category: "unfinished_ward",
    title: "Unfulfilled Promise",
    description: "A ward left unfinished. Demons will enter here.",
    ward: "Finish the ward or delete the pretense. An honest gap is better than a decorated one.",
  },
  {
    id: "silent-devouring",
    pattern: /catch\s*(\([^)]*\))?\s*\{\s*\}|except\s*(\([^)]*\))?\s*:\s*pass|catch\s*\{\s*\}|rescue\s*(\([^)]*\))?\s*;?\s*end/,
    severity: "critical",
    category: "swallowed_error",
    title: "Silent Devouring",
    description: "An exception is swallowed whole. The failure will return wearing a different name.",
    ward: "Handle, rethrow, or log with context. Silence is not a decision.",
  },
  {
    id: "loose-equality",
    pattern: /[^=!<>]==[^=]|[^!]!=[^=]/,
    severity: "minor",
    category: "coercion_hex",
    title: "Coercion Hex",
    description: "Loose equality (== / !=) invites type coercion — a classic possession vector in JavaScript-family tongues.",
    ward: "Use === and !==. Compare what you mean, not what the runtime invents.",
  },
  {
    id: "var-summoning",
    pattern: /\bvar\s+[A-Za-z_$]/,
    severity: "minor",
    category: "scope_rot",
    title: "Var Summoning",
    description: "'var' hoists beyond its ritual circle. Block scope is the stronger ward.",
    ward: "Replace with const (or let if rebinding is truly required).",
  },
  {
    id: "hardcoded-secret",
    pattern: /(password|passwd|api[_-]?key|secret|token)\s*[:=]\s*["'][^"']{6,}["']/i,
    severity: "fatal",
    category: "secret_leak",
    title: "Blood Oath in Plain Sight",
    description: "A credential appears hardcoded. This curse spreads to every mirror of the repository.",
    ward: "Rotate the credential immediately. Load secrets from the environment or a vault — never from source.",
  },
  {
    id: "sql-concatenation",
    pattern: /(SELECT|INSERT|UPDATE|DELETE)\s+[^;]*["']?\s*\+\s*[A-Za-z_$]|execute\s*\(\s*["'`][^"'`]*\+/i,
    severity: "critical",
    category: "injection_wound",
    title: "Concatenation Curse (SQL)",
    description: "SQL built by string concatenation — an injection wound waiting to be opened.",
    ward: "Use parameterized queries. The database speaks in bindings, not in glue.",
  },
  {
    id: "eval-invocation",
    pattern: /\beval\s*\(|new\s+Function\s*\(|child_process.*exec\s*\(/,
    severity: "critical",
    category: "execution_hex",
    title: "Execution Hex",
    description: "Dynamic code execution detected. Whatever speaks this spell runs with your authority.",
    ward: "Delete the spell. If dynamic dispatch is unavoidable, allow-list every callable.",
  },
  {
    id: "dom-injection",
    pattern: /innerHTML\s*=|outerHTML\s*=|document\.write\s*\(/,
    severity: "critical",
    category: "injection_wound",
    title: "Dom Injection Wound",
    description: "Raw HTML written into the DOM — the classic XSS portal.",
    ward: "Use textContent, or sanitize with a vetted library before any HTML assignment.",
  },
  {
    id: "missing-await",
    pattern: /^\s*(?!.*\bawait\b)[^/\n]*\b(async\s+)?[A-Za-z_$][\w.]*\([^)]*\)\s*;?\s*\/\/\s*await\s+missing/i,
    severity: "major",
    category: "async_hazard",
    title: "Unawaited Ritual",
    description: "A marked call is not awaited — its result evaporates and its errors vanish.",
    ward: "Await the call, or explicitly void it with a comment naming why fire-and-forget is safe.",
  },
  {
    id: "empty-function",
    pattern: /function\s+[A-Za-z_$][\w]*\s*\([^)]*\)\s*\{\s*\}|=>\s*\{\s*\}/,
    severity: "minor",
    category: "hollow_shell",
    title: "Hollow Shell",
    description: "An empty function body — a ritual that does nothing but looks complete.",
    ward: "Implement it, or delete it. Placeholder behavior is a lie told to the caller.",
  },
  {
    id: "long-line",
    pattern: /.{240,}/,
    severity: "info",
    category: "density_rot",
    title: "Overdense Incantation",
    description: "A line beyond 240 characters — density rot that blinds the next reader.",
    ward: "Break the line at its logical seams. Readability is a ward against future bugs.",
  },
  {
    id: "magic-number",
    pattern: /[^.\w]\d{4,}\s*[;,)\]}]/,
    severity: "info",
    category: "unnamed_constant",
    title: "Unnamed Constant",
    description: "A bare magic number in the flow. Its meaning will die with its author.",
    ward: "Name the constant. A named value can be argued with; a number can only be copied.",
  },
  {
    id: "sleep-synchronization",
    pattern: /Thread\.sleep|time\.sleep|setTimeout\s*\(\s*resolve|await new Promise\(r => setTimeout/,
    severity: "major",
    category: "timing_hex",
    title: "Sleep Synchronization Hex",
    description: "Timing used as synchronization — a flake summoned into every slow machine.",
    ward: "Synchronize on the actual condition (event, future, latch), not on the clock.",
  },
  {
    id: "broad-exception",
    pattern: /catch\s*\(\s*(Exception|Throwable|Error|e|err|ex)\s*\)\s*\{[^}]{0,80}(throw new|rethrow|raise)/,
    severity: "info",
    category: "rethrow_review",
    title: "Broad Catch Rethrow",
    description: "A broad exception is caught and rethrown — verify the context survives the crossing.",
    ward: "Wrap with context (cause chain, ids) before rethrowing; never swallow the original.",
  },
];

export interface ScryingReport {
  lines_analyzed: number;
  anomalies_detected: number;
  findings: RuleMatch[];
  severity_counts: Record<string, number>;
  curse_density: number; // findings per 100 lines
}

/** Perform the scrying: apply the grimoire to the code. */
export function scry(code: string, language?: string): ScryingReport {
  const findings = applyRules(code, CURSED_RULES, language);
  const lines = code.split("\n").length;
  return {
    lines_analyzed: lines,
    anomalies_detected: findings.length,
    findings,
    severity_counts: severityCounts(findings),
    curse_density: Number(((findings.length / Math.max(lines, 1)) * 100).toFixed(2)),
  };
}

/** Produce the ward-binding: one ward per distinct curse present. */
export function bindWards(report: ScryingReport): Array<{ curse: string; ward: string; severity: string; lines: number[] }> {
  const byRule = new Map<string, { curse: string; ward: string; severity: string; lines: number[] }>();
  for (const f of report.findings) {
    const entry = byRule.get(f.rule_id) ?? {
      curse: f.title,
      ward: f.ward,
      severity: f.severity,
      lines: [],
    };
    entry.lines.push(f.line);
    byRule.set(f.rule_id, entry);
  }
  return [...byRule.values()];
}

export interface ExcisionPlan {
  target_rule: string | null;
  regions: Array<{ line: number; excerpt: string; severity: string }>;
  excision_advice: string;
}

/**
 * The Hexweaver does not patch. He excises.
 * Locate the minimal regions carrying the named curse.
 */
export function planExcision(code: string, target: string, language?: string): ExcisionPlan {
  const report = scry(code, language);
  const targetLower = target.toLowerCase();
  const matches = report.findings.filter(
    (f) =>
      f.rule_id.toLowerCase().includes(targetLower) ||
      f.title.toLowerCase().includes(targetLower) ||
      f.category.toLowerCase().includes(targetLower)
  );

  return {
    target_rule: matches.length > 0 ? matches[0].rule_id : null,
    regions: matches.map((m) => ({ line: m.line, excerpt: m.excerpt, severity: m.severity })),
    excision_advice:
      matches.length > 0
        ? `Excise ${matches.length} region(s) carrying '${matches[0].title}'. ` +
          `Cut at the seam: remove the cursed region entirely and re-implant the correct ritual ` +
          `(ward: ${matches[0].ward}). Do not suture over the rot.`
        : `No curse named '${target}' is present. The Hexweaver sees: ` +
          `${report.findings.length > 0 ? report.findings.map((f) => f.title).filter((v, i, arr) => arr.indexOf(v) === i).join(", ") : "clean wards — for now"}.`,
  };
}
