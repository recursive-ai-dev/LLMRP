// ============================================================
// UNDEAD LEGION CORE — MEMORY VAULT
// "The ink remembers what the flesh forgets."
//
// Persistent, bounded, tag-indexed memory for each character.
// Every character owns its own vault (namespace) under the shared
// data root. State survives restarts — no more silent amnesia.
//
// Storage: append-only JSONL, compacted when the vault is pruned.
// ============================================================

import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  appendFileSync,
  writeFileSync,
  renameSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";

export interface MemoryRecord {
  id: string;
  namespace: string;
  kind: string;
  title: string;
  body: string;
  tags: string[];
  importance: number; // 0..1
  created_at: string; // ISO
  updated_at: string; // ISO
  metadata?: Record<string, unknown>;
}

export interface RememberInput {
  kind: string;
  title: string;
  body: string;
  tags?: string[];
  importance?: number;
  metadata?: Record<string, unknown>;
  id?: string;
}

export interface RecallQuery {
  text?: string;
  tags?: string[];
  kind?: string;
  limit?: number;
  min_importance?: number;
  since?: string; // ISO timestamp lower bound on updated_at
}

export interface MemoryVaultOptions {
  /** Data root. Defaults to $LLMRP_DATA_DIR or ~/.undead-legion */
  root?: string;
  /** Character namespace, e.g. "berserker". */
  namespace: string;
  /** Maximum records retained before oldest/least important are pruned. */
  maxRecords?: number;
}

/** Resolve the shared data root for all Legion persistence. */
export function resolveDataRoot(root?: string): string {
  if (root) return root;
  const env = process.env.LLMRP_DATA_DIR;
  if (env && env.trim().length > 0) return env.trim();
  return join(homedir(), ".undead-legion");
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

/** Recency score in [0,1]: 1.0 for fresh records, decaying over ~30 days. */
export function recencyScore(iso: string, now: number = Date.now()): number {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return 0;
  const ageDays = Math.max(0, (now - t) / 86_400_000);
  return clamp01(Math.exp(-ageDays / 30));
}

export class MemoryVault {
  readonly root: string;
  readonly namespace: string;
  readonly filePath: string;
  private readonly maxRecords: number;
  private records: MemoryRecord[] = [];
  private byId: Map<string, MemoryRecord> = new Map();
  private writable: boolean = true;

  constructor(opts: MemoryVaultOptions) {
    this.root = resolveDataRoot(opts.root);
    this.namespace = opts.namespace;
    this.maxRecords = opts.maxRecords ?? 1000;
    this.filePath = join(this.root, this.namespace, "memory.jsonl");
    this.load();
  }

  private load(): void {
    if (!existsSync(this.filePath)) return;
    try {
      const raw = readFileSync(this.filePath, "utf-8");
      for (const line of raw.split("\n")) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const rec = JSON.parse(trimmed) as MemoryRecord;
          if (rec && typeof rec.id === "string" && !this.byId.has(rec.id)) {
            this.records.push(rec);
            this.byId.set(rec.id, rec);
          }
        } catch {
          // Tolerate corrupted lines — a broken pen stroke does not burn the library.
        }
      }
    } catch {
      this.writable = false;
    }
  }

  /** Append a record to disk (write-through). */
  private append(rec: MemoryRecord): void {
    if (!this.writable) return;
    try {
      mkdirSync(dirname(this.filePath), { recursive: true });
      appendFileSync(this.filePath, JSON.stringify(rec) + "\n", "utf-8");
    } catch {
      this.writable = false;
    }
  }

  /** Rewrite the vault file compactly (after prune). */
  private compact(): void {
    if (!this.writable) return;
    try {
      mkdirSync(dirname(this.filePath), { recursive: true });
      const tmp = this.filePath + ".tmp";
      writeFileSync(
        tmp,
        this.records.map((r) => JSON.stringify(r)).join("\n") + "\n",
        "utf-8"
      );
      renameSync(tmp, this.filePath);
    } catch {
      this.writable = false;
    }
  }

  private prune(): void {
    if (this.records.length <= this.maxRecords) return;
    // Keep the most valuable: importance first, then recency.
    const scored = this.records.map((r) => ({
      rec: r,
      score: 0.6 * clamp01(r.importance) + 0.4 * recencyScore(r.updated_at),
    }));
    scored.sort((a, b) => b.score - a.score);
    const keep = scored.slice(0, this.maxRecords).map((s) => s.rec);
    const dropped = new Set(this.records.map((r) => r.id));
    this.records = keep;
    this.byId = new Map();
    for (const r of keep) {
      this.byId.set(r.id, r);
      dropped.delete(r.id);
    }
    this.compact();
  }

  remember(input: RememberInput): MemoryRecord {
    const now = new Date().toISOString();
    const rec: MemoryRecord = {
      id: input.id ?? randomUUID(),
      namespace: this.namespace,
      kind: input.kind,
      title: input.title,
      body: input.body,
      tags: (input.tags ?? []).map((t) => t.toLowerCase()),
      importance: clamp01(input.importance ?? 0.5),
      created_at: now,
      updated_at: now,
      metadata: input.metadata,
    };
    this.records.push(rec);
    this.byId.set(rec.id, rec);
    this.append(rec);
    this.prune();
    return rec;
  }

  update(
    id: string,
    patch: Partial<Pick<RememberInput, "title" | "body" | "tags" | "importance" | "metadata">>
  ): MemoryRecord | undefined {
    const existing = this.byId.get(id);
    if (!existing) return undefined;
    const updated: MemoryRecord = {
      ...existing,
      title: patch.title ?? existing.title,
      body: patch.body ?? existing.body,
      tags: patch.tags ? patch.tags.map((t) => t.toLowerCase()) : existing.tags,
      importance: patch.importance !== undefined ? clamp01(patch.importance) : existing.importance,
      metadata: patch.metadata ?? existing.metadata,
      updated_at: new Date().toISOString(),
    };
    this.byId.set(id, updated);
    const idx = this.records.findIndex((r) => r.id === id);
    if (idx >= 0) this.records[idx] = updated;
    // Append the superseding record; compaction collapses duplicates on prune.
    this.append(updated);
    return updated;
  }

  forget(id: string): boolean {
    const existed = this.byId.delete(id);
    if (existed) {
      this.records = this.records.filter((r) => r.id !== id);
      this.compact();
    }
    return existed;
  }

  get(id: string): MemoryRecord | undefined {
    return this.byId.get(id);
  }

  count(): number {
    return this.records.length;
  }

  isWritable(): boolean {
    return this.writable;
  }

  /**
   * Recall records matching a query, ranked by deterministic relevance:
   * 0.5 × text overlap + 0.3 × importance + 0.2 × recency.
   */
  recall(query: RecallQuery = {}): MemoryRecord[] {
    const limit = Math.max(1, Math.min(query.limit ?? 10, 200));
    const sinceTs = query.since ? Date.parse(query.since) : undefined;
    const wantedTags = (query.tags ?? []).map((t) => t.toLowerCase());
    const qTokens = query.text ? tokenizeSimple(query.text) : [];

    const scored: Array<{ rec: MemoryRecord; score: number }> = [];
    for (const rec of this.records) {
      if (query.kind && rec.kind !== query.kind) continue;
      if (query.min_importance !== undefined && rec.importance < query.min_importance) continue;
      if (sinceTs !== undefined && Date.parse(rec.updated_at) < sinceTs) continue;
      if (wantedTags.length > 0 && !wantedTags.every((t) => rec.tags.includes(t))) continue;

      let score = 0.3 * rec.importance + 0.2 * recencyScore(rec.updated_at);
      if (qTokens.length > 0) {
        const docTokens = tokenizeSimple(`${rec.title} ${rec.body} ${rec.tags.join(" ")}`);
        const overlap = textOverlap(qTokens, docTokens);
        score += 0.5 * overlap;
      } else {
        score += 0.5 * rec.importance;
      }
      scored.push({ rec, score });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit).map((s) => s.rec);
  }
}

// ── Minimal deterministic tokenization shared by vault scoring ──────────

const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "of", "to", "in", "is", "are", "was", "were",
  "be", "been", "it", "its", "this", "that", "these", "those", "for", "on",
  "with", "as", "at", "by", "from", "we", "you", "they", "he", "she", "not",
]);

export function tokenizeSimple(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9_]+/i)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

/** Fraction of query tokens present in the document (light prefix match). */
export function textOverlap(queryTokens: string[], docTokens: string[]): number {
  if (queryTokens.length === 0) return 0;
  const docSet = new Set(docTokens);
  let hits = 0;
  for (const q of queryTokens) {
    if (docSet.has(q)) {
      hits += 1;
    } else if (q.length >= 5) {
      // Light stemming: accept a shared prefix of ≥5 chars.
      for (const d of docSet) {
        if (d.length >= 5 && (d.startsWith(q.slice(0, 5)) || q.startsWith(d.slice(0, 5)))) {
          hits += 1;
          break;
        }
      }
    }
  }
  return hits / queryTokens.length;
}
