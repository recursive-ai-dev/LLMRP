// ============================================================
// UNDEAD LEGION CORE — THE LEGION RELAY
// "The Dragon coordinates. The Relay remembers who spoke."
//
// An open JSONL mailbox through which the Undead Legion
// coordinates without merging their codebases. Each character
// dispatches structured messages; the addressed character (or the
// whole Legion via broadcast) collects them in its own voice.
//
// Synergies served (see LEGION_SYNERGY.md):
//   Berserker → Bard     battle reports for the Debug-Chronicle Loop
//   Warlock  → Hound     design pacts for the Design-Verification Gate
//   Architect → Archivist synthesis archives for Strategy + Memory
//   Dragon   → Legion    mission directives and status inquiries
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
import { join, dirname } from "node:path";
import { resolveDataRoot } from "./memory.js";

export const LEGION_MEMBERS = [
  "architect",
  "archivist",
  "bard",
  "berserker",
  "dragon",
  "hexweaver",
  "hound",
  "warlock",
] as const;

export type LegionMember = (typeof LEGION_MEMBERS)[number];
export const BROADCAST = "legion";

export interface LegionMessage {
  id: string;
  from: string;
  /** A legion member id, or "legion" for broadcast. */
  to: string;
  /** Message contract: battle_report | design_pact | verification_request | ... */
  type: string;
  title: string;
  body: string;
  correlation_id?: string;
  status: "pending" | "acknowledged";
  created_at: string;
  acknowledged_at?: string;
}

export interface DispatchInput {
  from: string;
  to: string;
  type: string;
  title: string;
  body: string;
  correlation_id?: string;
}

export interface FetchQuery {
  /** Inbox owner: messages addressed to this member or to the broadcast. */
  for: string;
  status?: "pending" | "acknowledged";
  type?: string;
  limit?: number;
  /** Include messages the member itself sent (for saga weaving). */
  include_sent?: boolean;
}

export interface RelayStats {
  total: number;
  pending: number;
  acknowledged: number;
  by_from: Record<string, number>;
  by_type: Record<string, number>;
}

export class LegionRelay {
  readonly root: string;
  readonly filePath: string;
  private messages: LegionMessage[] = [];
  private byId: Map<string, LegionMessage> = new Map();
  private writable: boolean = true;

  constructor(opts: { root?: string } = {}) {
    this.root = resolveDataRoot(opts.root);
    this.filePath = join(this.root, "legion-relay", "mail.jsonl");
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
          const msg = JSON.parse(trimmed) as LegionMessage;
          if (msg && typeof msg.id === "string" && !this.byId.has(msg.id)) {
            this.messages.push(msg);
            this.byId.set(msg.id, msg);
          }
        } catch {
          // Skip corrupted lines.
        }
      }
    } catch {
      this.writable = false;
    }
  }

  /**
   * Re-read the mailbox from disk. Every Legion member's server writes to
   * the shared relay file, so readers must refresh before answering —
   * otherwise a character speaks from stale memory. The disk is the truth.
   */
  private reload(): void {
    const before = this.byId.size;
    this.messages = [];
    this.byId = new Map();
    this.load();
    void before;
  }

  private append(msg: LegionMessage): void {
    if (!this.writable) return;
    try {
      mkdirSync(dirname(this.filePath), { recursive: true });
      appendFileSync(this.filePath, JSON.stringify(msg) + "\n", "utf-8");
    } catch {
      this.writable = false;
    }
  }

  private rewrite(): void {
    if (!this.writable) return;
    try {
      mkdirSync(dirname(this.filePath), { recursive: true });
      const tmp = this.filePath + ".tmp";
      writeFileSync(
        tmp,
        this.messages.map((m) => JSON.stringify(m)).join("\n") + "\n",
        "utf-8"
      );
      renameSync(tmp, this.filePath);
    } catch {
      this.writable = false;
    }
  }

  dispatch(input: DispatchInput): LegionMessage {
    const msg: LegionMessage = {
      id: randomUUID(),
      from: input.from,
      to: input.to,
      type: input.type,
      title: input.title,
      body: input.body,
      correlation_id: input.correlation_id,
      status: "pending",
      created_at: new Date().toISOString(),
    };
    this.messages.push(msg);
    this.byId.set(msg.id, msg);
    this.append(msg);
    return msg;
  }

  /** Inbox for a member: addressed to them or broadcast. */
  fetch(query: FetchQuery): LegionMessage[] {
    this.reload();
    const limit = Math.max(1, Math.min(query.limit ?? 20, 200));
    const owner = query.for;
    const results = this.messages.filter((m) => {
      const addressed =
        m.to === owner || m.to === BROADCAST || (query.include_sent === true && m.from === owner);
      if (!addressed) return false;
      if (query.status && m.status !== query.status) return false;
      if (query.type && m.type !== query.type) return false;
      return true;
    });
    // Newest first.
    results.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    return results.slice(0, limit);
  }

  ack(id: string): boolean {
    this.reload();
    const msg = this.byId.get(id);
    if (!msg || msg.status === "acknowledged") return false;
    msg.status = "acknowledged";
    msg.acknowledged_at = new Date().toISOString();
    this.rewrite();
    return true;
  }

  thread(correlation_id: string): LegionMessage[] {
    this.reload();
    return this.messages
      .filter((m) => m.correlation_id === correlation_id)
      .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  }

  get(id: string): LegionMessage | undefined {
    this.reload();
    return this.byId.get(id);
  }

  stats(): RelayStats {
    this.reload();
    const by_from: Record<string, number> = {};
    const by_type: Record<string, number> = {};
    let pending = 0;
    let acknowledged = 0;
    for (const m of this.messages) {
      by_from[m.from] = (by_from[m.from] ?? 0) + 1;
      by_type[m.type] = (by_type[m.type] ?? 0) + 1;
      if (m.status === "pending") pending += 1;
      else acknowledged += 1;
    }
    return {
      total: this.messages.length,
      pending,
      acknowledged,
      by_from,
      by_type,
    };
  }
}
