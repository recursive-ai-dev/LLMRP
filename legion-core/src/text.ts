// ============================================================
// UNDEAD LEGION CORE — TEXT ENGINE
// Deterministic analysis replaces mock randomness.
// "The name is a label; the behavior is the truth."
// ============================================================

/** Tokenize into lowercase alnum/underscore terms, stopwords removed. */
const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "of", "to", "in", "is", "are", "was", "were",
  "be", "been", "being", "it", "its", "this", "that", "these", "those", "for",
  "on", "with", "as", "at", "by", "from", "we", "you", "they", "he", "she",
  "them", "his", "her", "our", "your", "not", "no", "do", "does", "did", "can",
  "will", "would", "should", "shall", "may", "might", "must", "have", "has",
  "had", "if", "then", "than", "so", "but", "into", "over", "under", "about",
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9_]+/i)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

/** Jaccard-style overlap between two token lists, in [0,1]. */
export function termOverlapScore(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setA = new Set(a);
  const setB = new Set(b);
  let inter = 0;
  for (const t of setA) if (setB.has(t)) inter += 1;
  const union = new Set([...setA, ...setB]).size;
  return union === 0 ? 0 : inter / union;
}

/**
 * Relevance of `doc` to `query` in [0,1]: the fraction of query terms
 * anchored in the document (with light ≥5-char prefix stemming).
 */
export function queryRelevance(query: string, doc: string): number {
  const q = tokenize(query);
  if (q.length === 0) return 0;
  const dSet = new Set(tokenize(doc));
  let hits = 0;
  for (const t of q) {
    if (dSet.has(t)) {
      hits += 1;
    } else if (t.length >= 5) {
      for (const d of dSet) {
        if (d.length >= 5 && (d.startsWith(t.slice(0, 5)) || t.startsWith(d.slice(0, 5)))) {
          hits += 1;
          break;
        }
      }
    }
  }
  return hits / q.length;
}

/** Top-n keywords by frequency × length weight, deterministic order. */
export function extractKeywords(text: string, n: number = 8): string[] {
  const freq = new Map<string, number>();
  for (const t of tokenize(text)) {
    freq.set(t, (freq.get(t) ?? 0) + 1);
  }
  const scored = [...freq.entries()].map(([term, count]) => ({
    term,
    score: count * Math.log2(term.length + 1),
  }));
  scored.sort((x, y) => y.score - x.score || x.term.localeCompare(y.term));
  return scored.slice(0, n).map((s) => s.term);
}

// ── Rule Engine ─────────────────────────────────────────────────────────
// Used by the Hexweaver's scrying and the Hound's claim vetting.

export type RuleSeverity = "fatal" | "critical" | "major" | "minor" | "info";

export interface CursedRule {
  id: string;
  /** Matched against each line (or the whole text for /s-anchored rules). */
  pattern: RegExp;
  severity: RuleSeverity;
  category: string;
  title: string;
  description: string;
  /** The ward that binds the curse — actionable remediation. */
  ward: string;
  /** Restrict the rule to lines matching this (e.g. only Python lines). */
  languages?: string[];
}

export interface RuleMatch {
  rule_id: string;
  severity: RuleSeverity;
  category: string;
  title: string;
  description: string;
  ward: string;
  line: number; // 1-based
  excerpt: string;
}

/**
 * Apply a rule table to source code. Deterministic, line-based,
 * with per-line de-duplication of identical rule hits.
 */
export function applyRules(
  code: string,
  rules: CursedRule[],
  language?: string
): RuleMatch[] {
  const lines = code.split("\n");
  const matches: RuleMatch[] = [];
  const seen = new Set<string>();
  for (const rule of rules) {
    if (rule.languages && language && !rule.languages.includes(language.toLowerCase())) {
      continue;
    }
    // Reset sticky regexes between rules.
    rule.pattern.lastIndex = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (rule.pattern.test(line)) {
        const key = `${rule.id}:${i}`;
        if (!seen.has(key)) {
          seen.add(key);
          matches.push({
            rule_id: rule.id,
            severity: rule.severity,
            category: rule.category,
            title: rule.title,
            description: rule.description,
            ward: rule.ward,
            line: i + 1,
            excerpt: line.trim().slice(0, 200),
          });
        }
      }
    }
  }
  const rank: Record<RuleSeverity, number> = {
    fatal: 0, critical: 1, major: 2, minor: 3, info: 4,
  };
  matches.sort((a, b) => rank[a.severity] - rank[b.severity] || a.line - b.line);
  return matches;
}

/** Summarize matches per severity bucket. */
export function severityCounts(matches: RuleMatch[]): Record<RuleSeverity, number> {
  const counts: Record<RuleSeverity, number> = {
    fatal: 0, critical: 0, major: 0, minor: 0, info: 0,
  };
  for (const m of matches) counts[m.severity] += 1;
  return counts;
}

/**
 * Split a natural-language body into claim-like sentences.
 * Used by the Hound to decompose artifacts into verifiable statements.
 */
export function splitClaims(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 15);
}
