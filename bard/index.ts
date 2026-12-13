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
  boundText,
} from "legion-core";

// ── The Chronicle Engine ────────────────────────────────────────────────
// "She does not sing of heroes. She sings of what remains
//  when the heroes are gone."
// Chronicles persist in the vault — the record is complete.

const vault = new MemoryVault({ namespace: "bard" });
const relay = new LegionRelay();

interface ChronicleEntry {
  filename?: string;
  documentation?: string;
  query?: string;
  matches?: unknown[];
  version?: string;
  chronicle?: string;
}

interface ChronicleSession {
  status: string;
  chronicle_type: string;
  codebase_description: string;
  entries: ChronicleEntry[];
  opened_at: string;
}

const sessions: Record<string, ChronicleSession> = {};

// Rehydrate sessions from the vault (session ids preserved via metadata).
for (const rec of vault.recall({ kind: "chronicle_session", limit: 100 })) {
  const meta = rec.metadata as unknown as { session_id: string; session: ChronicleSession } | undefined;
  if (meta?.session_id && meta.session) {
    sessions[meta.session_id] = meta.session;
  }
}

function persistSession(id: string, session: ChronicleSession): void {
  for (const rec of vault.recall({ kind: "chronicle_session", limit: 100 })) {
    const meta = rec.metadata as unknown as { session_id: string } | undefined;
    if (meta?.session_id === id) {
      vault.update(rec.id, {
        title: `Chronicle: ${session.chronicle_type} — ${boundText(session.codebase_description, 60)}`,
        metadata: { session_id: id, session } as unknown as Record<string, unknown>,
      });
      return;
    }
  }
  vault.remember({
    kind: "chronicle_session",
    title: `Chronicle: ${session.chronicle_type} — ${boundText(session.codebase_description, 60)}`,
    body: session.codebase_description,
    tags: ["chronicle", session.chronicle_type],
    importance: 0.6,
    metadata: { session_id: id, session } as unknown as Record<string, unknown>,
  });
}

function persistEntry(session_id: string, entry: ChronicleEntry, title: string, body: string): void {
  vault.remember({
    kind: "chronicle_entry",
    title,
    body,
    tags: ["chronicle", session_id],
    importance: 0.5,
    metadata: { session_id, entry } as unknown as Record<string, unknown>,
  });
}

const server = new Server(
  {
    name: "undead-bard",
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
        name: "bard_open_chronicle",
        description: "Open a new chronicle session for a codebase or module. The session survives restarts.",
        inputSchema: {
          type: "object",
          properties: {
            codebase_description: { type: "string" },
            chronicle_type: {
              type: "string",
              enum: ["documentation", "semantic_hunt", "release"]
            },
          },
          required: ["codebase_description", "chronicle_type"],
        },
      },
      {
        name: "bard_document_artifact",
        description: [
          "Generate documentation for a code artifact in its language's native format.",
          "adversarial_mode adds scar-tissue notes: what the code has forgotten to hide."
        ].join("\n"),
        inputSchema: {
          type: "object",
          properties: {
            session_id: { type: "string" },
            code: { type: "string" },
            filename: { type: "string" },
            audience: {
              type: "string",
              enum: ["developer", "architect", "stakeholder"]
            },
            adversarial_mode: { type: "boolean" },
          },
          required: ["session_id", "code", "filename", "audience"],
        },
      },
      {
        name: "bard_semantic_hunt",
        description: [
          "Run a semantic hunt for code that matches a natural language intent description.",
          "The Semantic Loom scores each artifact by deterministic term anchoring — the name is a label; the behavior is the truth."
        ].join("\n"),
        inputSchema: {
          type: "object",
          properties: {
            session_id: { type: "string" },
            query: { type: "string" },
            artifacts: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  filename: { type: "string" },
                  code: { type: "string" },
                },
                required: ["filename", "code"],
              },
            },
            threshold: { type: "number" },
          },
          required: ["session_id", "query", "artifacts"],
        },
      },
      {
        name: "bard_release_chronicle",
        description: "Generate a release chronicle from commits, PRs, or a change description.",
        inputSchema: {
          type: "object",
          properties: {
            session_id: { type: "string" },
            changes: { type: "string" },
            version: { type: "string" },
            audience: {
              type: "string",
              enum: ["developer", "architect", "stakeholder", "public", "security"]
            },
          },
          required: ["session_id", "changes", "version", "audience"],
        },
      },
      {
        name: "bard_weave_legion_saga",
        description: [
          "Weave the Legion's relay traffic into a single saga.",
          "The Bard remembers the bugs the Berserker killed, the designs the Warlock abandoned,",
          "and the vulnerabilities the Hound sniffed out. This is the Debug-Chronicle Loop closed."
        ].join("\n"),
        inputSchema: {
          type: "object",
          properties: {
            query: { type: "string", description: "Optional filter over message titles/bodies" },
            limit: { type: "number", description: "Max messages to weave (default 20)" },
          },
        },
      },
      {
        name: "bard_legion_dispatch",
        description: "Dispatch a chronicle excerpt or request to another Legion member through the Relay.",
        inputSchema: {
          type: "object",
          properties: {
            to: { type: "string", description: "Target member or 'legion' to broadcast" },
            type: { type: "string", description: "Message contract, e.g. chronicle_request | chronicle_entry | release_note" },
            title: { type: "string" },
            body: { type: "string" },
            correlation_id: { type: "string" }
          },
          required: ["to", "type", "title", "body"]
        }
      },
      {
        name: "bard_legion_inbox",
        description: "Read messages addressed to the Bard via the Legion Relay, and optionally acknowledge them.",
        inputSchema: {
          type: "object",
          properties: {
            status: { type: "string", enum: ["pending", "acknowledged"] },
            limit: { type: "number" },
            ack_ids: { type: "array", items: { type: "string" } }
          }
        }
      },
    ],
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  const a = (args ?? {}) as Record<string, any>;

  try {
    if (name === "bard_open_chronicle") {
      const id = uuidv4();
      const session: ChronicleSession = {
        status: "OPEN",
        chronicle_type: a.chronicle_type,
        codebase_description: a.codebase_description,
        entries: [],
        opened_at: new Date().toISOString(),
      };
      sessions[id] = session;
      persistSession(id, session);
      return jsonToolResult({ session_id: id, status: "Chronicle Opened" });
    }

    if (name === "bard_document_artifact") {
      const { session_id, code, filename, audience, adversarial_mode } = a;
      if (!sessions[session_id]) {
        return errorToolResult("BARD_NO_SESSION", "Chronicle session not found.", {
          voiceKey: "bard_verdict",
          voice: "No chronicle is open. The Bard writes nothing that has no page to live on.",
        });
      }

      // Deterministic structure extraction — what the code declares.
      const symbols: string[] = [];
      for (const m of code.matchAll(/\b(?:function|fun|fn|def|class|struct|interface|trait)\s+([A-Za-z_][\w]*)/g)) {
        symbols.push(m[1]);
      }
      const keywords = extractKeywords(code, 6);
      const hasTests = /\b(describe|it|test|expect|assert)\b/.test(code);
      const hasErrorPaths = /\b(try|catch|except|Result|throw|raise)\b/.test(code);

      let doc = `// Documentation for ${filename} (Audience: ${audience})\n`;
      doc += `// Declared symbols: ${symbols.length > 0 ? symbols.join(", ") : "(none detected)"}\n`;
      doc += `// Key terms: ${keywords.join(", ")}\n`;
      doc += `// Behavior notes: ${hasErrorPaths ? "explicit error paths present" : "no visible error handling"}; ${hasTests ? "test constructs present" : "no test constructs in artifact"}\n`;
      if (adversarial_mode) {
        doc += `// [ADVERSARIAL NOTE]: ${adversarialNote(code, hasErrorPaths, hasTests)}\n`;
      }

      const record: ChronicleEntry = { filename, documentation: doc };
      sessions[session_id].entries.push(record);
      persistSession(session_id, sessions[session_id]);
      persistEntry(session_id, record, `Documented: ${filename}`, doc);

      return jsonToolResult(record);
    }

    if (name === "bard_semantic_hunt") {
      const { session_id, query, artifacts, threshold } = a;
      if (!sessions[session_id]) {
        return errorToolResult("BARD_NO_SESSION", "Chronicle session not found.", {
          voiceKey: "bard_verdict",
          voice: "No chronicle is open. The hunt has no bard to sing it home.",
        });
      }

      // The Semantic Loom: deterministic relevance, not chance.
      const matchThreshold = typeof threshold === "number" ? threshold : 0.15;
      const matches = (Array.isArray(artifacts) ? artifacts : [])
        .map((art: any) => {
          const haystack = `${art.filename ?? ""}\n${art.code ?? ""}`;
          const match_score = Number(queryRelevance(String(query ?? ""), haystack).toFixed(3));
          const anchored = extractKeywords(String(query ?? ""), 5).filter((k) =>
            haystack.toLowerCase().includes(k)
          );
          return {
            filename: art.filename,
            match_score,
            anchored_terms: anchored,
            reasoning:
              match_score >= matchThreshold
                ? `Intent terms anchored in the artifact: ${anchored.join(", ") || "structural similarity only"}.`
                : `Below threshold — the behavior does not match the intent '${boundText(String(query ?? ""), 40)}'.`,
          };
        })
        .filter((m: any) => m.match_score >= matchThreshold)
        .sort((x: any, y: any) => y.match_score - x.match_score);

      const result = {
        query,
        total_analyzed: Array.isArray(artifacts) ? artifacts.length : 0,
        threshold: matchThreshold,
        matches,
      };
      sessions[session_id].entries.push(result);
      persistSession(session_id, sessions[session_id]);
      persistEntry(
        session_id,
        result,
        `Semantic hunt: ${boundText(String(query ?? ""), 60)}`,
        `${result.total_analyzed} artifacts analyzed, ${matches.length} matched.`
      );

      return jsonToolResult(result);
    }

    if (name === "bard_release_chronicle") {
      const { session_id, changes, version, audience } = a;
      if (!sessions[session_id]) {
        return errorToolResult("BARD_NO_SESSION", "Chronicle session not found.", {
          voiceKey: "bard_verdict",
          voice: "No chronicle is open. Releases without record become legend, and legend becomes lie.",
        });
      }

      const changeLines = String(changes ?? "").split("\n").filter((l: string) => l.trim().length > 0);
      const classified = changeLines.map((line: string) => {
        const kind = /\bfix|bug|patch|repair/i.test(line)
          ? "purged curse"
          : /\badd|feat|new| introduce/i.test(line)
            ? "new steel"
            : /\bremove|delete|drop|sever/i.test(line)
              ? "severance"
              : /\bdoc|readme|comment/i.test(line)
                ? "chronicle"
                : "alteration";
        return `- [${kind}] ${line}`;
      });

      const chronicle = [
        `# RELEASE CHRONICLE: Version ${version}`,
        `**Audience:** ${String(audience ?? "developer").toUpperCase()}`,
        `**Changes Addressed:**`,
        ...classified,
        ``,
        `*The Bard notes: ${changeLines.length === 0 ? "Silence in the record is also a record. Suspicious silence." : "The code changed. The chronicle holds the difference."}*`,
      ].join("\n");

      const record: ChronicleEntry = { version, chronicle };
      sessions[session_id].entries.push(record);
      persistSession(session_id, sessions[session_id]);
      persistEntry(session_id, record, `Release ${version}`, chronicle);

      return jsonToolResult({ version, chronicle });
    }

    if (name === "bard_weave_legion_saga") {
      const limit = typeof a.limit === "number" ? a.limit : 20;
      const messages = relay
        .fetch({ for: "bard", limit: 100, include_sent: true })
        .filter((m) => !a.query || queryRelevance(String(a.query), `${m.title} ${m.body}`) > 0.1)
        .slice(0, limit);

      const saga = [
        `# THE LEGION SAGA — as chronicled by the Bard`,
        ``,
        ...messages.map((m) =>
          `*${m.created_at}* — **${m.from}** unto **${m.to}** (${m.type}): *${m.title}*\n> ${boundText(m.body.replace(/\n+/g, " "), 220)}`
        ),
        ``,
        `*What is not chronicled, the next developer inherits as a mystery.*`,
      ].join("\n");

      return jsonToolResult({
        messages_woven: messages.length,
        saga,
        bard_verdict:
          messages.length > 0
            ? "The saga is woven. The deeds of the Legion stand recorded."
            : "The relay is empty. A saga of nothing is still a saga — but a sad one.",
      });
    }

    if (name === "bard_legion_dispatch") {
      const msg = relay.dispatch({
        from: "bard",
        to: a.to,
        type: a.type,
        title: a.title,
        body: a.body,
        correlation_id: a.correlation_id,
      });
      return jsonToolResult({
        message_id: msg.id,
        to: msg.to,
        bard_verdict: "Dispatched. The verse is sent; the record remains.",
      });
    }

    if (name === "bard_legion_inbox") {
      const acked: string[] = [];
      for (const id of Array.isArray(a.ack_ids) ? a.ack_ids : []) {
        if (relay.ack(id)) acked.push(id);
      }
      const messages = relay.fetch({
        for: "bard",
        status: a.status,
        limit: typeof a.limit === "number" ? a.limit : 20,
      });
      return jsonToolResult({
        messages,
        acknowledged: acked,
        bard_verdict:
          messages.length > 0
            ? `${messages.length} message(s) await the Bard. The chronicle grows.`
            : "No messages. The Bard waits with ink ready.",
      });
    }

    return errorToolResult("BARD_UNKNOWN_TOOL", `Unknown tool: ${name}`, {
      voiceKey: "bard_verdict",
      voice: "This verse is not in the codex.",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return errorToolResult("BARD_CHRONICLE_FAILURE", "The ink spilled.", {
      detail: msg,
      voiceKey: "bard_verdict",
      voice: "The quill broke mid-sentence. The entry is lost but the chronicle survives.",
    });
  }
});

function adversarialNote(code: string, hasErrorPaths: boolean, hasTests: boolean): string {
  const notes: string[] = [];
  if (!hasErrorPaths) notes.push("This implementation assumes happy path and ignores boundary conditions.");
  if (!hasTests) notes.push("No test constructs in the artifact — untested code is an unwritten chronicle.");
  if (/\bany\b|\bas any\b/.test(code)) notes.push("Type erosion present — the name is a label; the behavior is the truth, and the types are lying.");
  if (/TODO|FIXME|HACK/i.test(code)) notes.push("Unfinished wards (TODO/FIXME) — the code has forgotten to hide its doubts.");
  return notes.join(" ");
}

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch(console.error);
