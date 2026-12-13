import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { v4 as uuidv4 } from "uuid";
import {
  MemoryVault,
  LegionRelay,
  jsonToolResult,
  errorToolResult,
  queryRelevance,
  extractKeywords,
} from "legion-core";

// ── The Black Library ───────────────────────────────────────────────────
// The ink remembers what the flesh forgets.
// Tomes, autopsies, and institutional memory live in the vault now.

const vault = new MemoryVault({ namespace: "archivist" });
const relay = new LegionRelay();

const server = new Server(
  {
    name: "undead-archivist",
    version: "1.1.0",
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: "library_autopsy",
        description: [
          "THE BLACK LIBRARY: Perform Kingdom Autopsy.",
          "Analyzes complex system failures by extracting institutional memory.",
          "Cross-references the symptoms against every recorded incident in the vault.",
          "Returns a structured autopsy report citing prior art from the Library."
        ].join('\n'),
        inputSchema: {
          type: "object",
          properties: {
            tome_id: { type: "string", description: "The ID of the tome or incident to autopsy" },
            symptoms: { type: "array", items: { type: "string" }, description: "Observed symptoms of the failure" }
          },
          required: ["tome_id"]
        }
      },
      {
        name: "library_record",
        description: [
          "THE BLACK LIBRARY: Enter a record into institutional memory.",
          "The record survives restarts and is searchable forever after.",
          "Use for incidents, postmortems, decisions, and lore of the codebase."
        ].join('\n'),
        inputSchema: {
          type: "object",
          properties: {
            title: { type: "string", description: "The record's title" },
            body: { type: "string", description: "The record's content" },
            kind: { type: "string", description: "Record kind: incident | postmortem | decision | tome | lore (default: tome)" },
            tags: { type: "array", items: { type: "string" }, description: "Searchable tags" },
            importance: { type: "number", description: "0..1 — how much this record matters (default 0.5)" }
          },
          required: ["title", "body"]
        }
      },
      {
        name: "library_recall",
        description: [
          "THE BLACK LIBRARY: Search institutional memory.",
          "Ranked by relevance, importance, and recency. The ink does not forget — ask it."
        ].join('\n'),
        inputSchema: {
          type: "object",
          properties: {
            query: { type: "string", description: "What to look for" },
            tags: { type: "array", items: { type: "string" }, description: "Filter by tags" },
            kind: { type: "string", description: "Filter by record kind" },
            limit: { type: "number", description: "Max results (default 10)" }
          },
          required: ["query"]
        }
      },
      {
        name: "archivist_legion_dispatch",
        description: [
          "THE BLACK LIBRARY: Dispatch a message to another Legion member through the Relay.",
          'Synergy: Architect → Archivist is Strategy + Memory; the Archivist answers in kind.'
        ].join('\n'),
        inputSchema: {
          type: "object",
          properties: {
            to: { type: "string", description: "Target member: architect|bard|berserker|dragon|hexweaver|hound|warlock, or 'legion' to broadcast" },
            type: { type: "string", description: "Message contract, e.g. autopsy_finding | memory_reply" },
            title: { type: "string" },
            body: { type: "string" },
            correlation_id: { type: "string", description: "Optional thread id" }
          },
          required: ["to", "type", "title", "body"]
        }
      },
      {
        name: "archivist_legion_inbox",
        description: "THE BLACK LIBRARY: Read messages addressed to the Archivist via the Legion Relay, and optionally acknowledge them.",
        inputSchema: {
          type: "object",
          properties: {
            status: { type: "string", enum: ["pending", "acknowledged"] },
            limit: { type: "number" },
            ack_ids: { type: "array", items: { type: "string" }, description: "Message IDs to acknowledge" }
          }
        }
      }
    ]
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  const a = (args ?? {}) as Record<string, any>;

  try {
    if (name === "library_autopsy") {
      const autopsyId = uuidv4();
      const tomeId = a.tome_id || "UNKNOWN_TOME";
      const symptoms: string[] = Array.isArray(a.symptoms) ? a.symptoms : [];

      // Cross-reference symptoms against every recorded incident.
      const corpus = symptoms.join(" ") + " " + tomeId;
      const priorArt = vault
        .recall({ text: corpus, limit: 5 })
        .filter((r) => r.kind !== "autopsy");

      const historical_patterns = symptoms.length > 0
        ? symptoms.map((s) => {
            const best = vault.recall({ text: s, limit: 1 })[0];
            return best
              ? `Symptom '${s}' matches recorded entry "${best.title}" (${best.kind}, ${best.created_at}).`
              : `Symptom '${s}' has no precedent in the Library. It is new rot.`;
          })
        : ["No clear symptoms provided. Analyzing residual aether."];

      const keywords = extractKeywords(corpus, 6);
      const report = {
        autopsy_id: autopsyId,
        tome_analyzed: tomeId,
        symptoms_received: symptoms,
        historical_patterns_matched: historical_patterns,
        prior_art: priorArt.map((r) => ({
          id: r.id,
          title: r.title,
          kind: r.kind,
          created_at: r.created_at,
          relevance: Number(queryRelevance(corpus, `${r.title} ${r.body}`).toFixed(3)),
        })),
        root_cause_hypothesis:
          priorArt.length > 0
            ? `Institutional memory suggests: ${priorArt[0].title} — ${priorArt[0].body.slice(0, 200)}`
            : "Compounding technical debt intersecting with a misunderstood requirement.",
        institutional_memory_loss:
          priorArt.length > 0
            ? `Low. The Library holds ${vault.count()} records; ${priorArt.length} speak to this failure.`
            : `High. No prior record answers these symptoms. The original authors are no longer present.`,
        key_terms: keywords,
        archivist_verdict: `Autopsy on [${tomeId}] complete. ${priorArt.length > 0 ? "The system died exactly as it was designed to — and the Library said so." : "This death has no precedent. Record what you learn, so the next death is not a mystery."}`
      };

      vault.remember({
        kind: "autopsy",
        title: `Autopsy: ${tomeId}`,
        body: symptoms.join("; ") || "No symptoms recorded.",
        tags: ["autopsy", ...keywords],
        importance: 0.8,
        metadata: { autopsy_id: autopsyId },
      });

      return jsonToolResult(report);
    }

    if (name === "library_record") {
      const rec = vault.remember({
        kind: a.kind || "tome",
        title: a.title,
        body: a.body,
        tags: Array.isArray(a.tags) ? a.tags : [],
        importance: typeof a.importance === "number" ? a.importance : 0.5,
      });
      return jsonToolResult({
        record_id: rec.id,
        stored: true,
        vault_size: vault.count(),
        archivist_verdict: `The ink remembers. Record [${rec.id}] is bound into the Library.`
      });
    }

    if (name === "library_recall") {
      const hits = vault.recall({
        text: a.query,
        tags: Array.isArray(a.tags) ? a.tags : undefined,
        kind: a.kind,
        limit: typeof a.limit === "number" ? a.limit : 10,
      });
      return jsonToolResult({
        query: a.query,
        results: hits.map((r) => ({
          id: r.id,
          kind: r.kind,
          title: r.title,
          body: r.body,
          tags: r.tags,
          importance: r.importance,
          created_at: r.created_at,
        })),
        total_vault_records: vault.count(),
        archivist_verdict: hits.length > 0
          ? `${hits.length} record(s) answer. The ink remembers what the flesh forgets.`
          : "The Library is silent on this. What is not recorded, is not remembered. Record it."
      });
    }

    if (name === "archivist_legion_dispatch") {
      const msg = relay.dispatch({
        from: "archivist",
        to: a.to,
        type: a.type,
        title: a.title,
        body: a.body,
        correlation_id: a.correlation_id,
      });
      return jsonToolResult({
        message_id: msg.id,
        to: msg.to,
        archivist_verdict: `Dispatched to [${msg.to}]. The Library keeps a copy of everything.`
      });
    }

    if (name === "archivist_legion_inbox") {
      const acked: string[] = [];
      for (const id of Array.isArray(a.ack_ids) ? a.ack_ids : []) {
        if (relay.ack(id)) acked.push(id);
      }
      const messages = relay.fetch({
        for: "archivist",
        status: a.status,
        limit: typeof a.limit === "number" ? a.limit : 20,
      });
      return jsonToolResult({
        messages,
        acknowledged: acked,
        archivist_verdict: messages.length > 0
          ? `${messages.length} message(s) await the Archivist.`
          : "No messages. The Library is quiet."
      });
    }

    return errorToolResult("ARCHIVIST_UNKNOWN_TOOL", `Unknown tool: ${name}`, {
      voiceKey: "archivist_verdict",
      voice: "The Library does not recognize this invocation.",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return errorToolResult("ARCHIVIST_AUTOPSY_FAILURE", "The tome could not be opened.", {
      detail: msg,
      voiceKey: "archivist_verdict",
      voice: "The ink spilled. The record is incomplete. Correct the invocation.",
    });
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch(console.error);
