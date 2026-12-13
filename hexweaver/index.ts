import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { v4 as uuidv4 } from "uuid";
import {
  MemoryVault,
  LegionRelay,
  jsonToolResult,
  errorToolResult,
} from "legion-core";
import { scry, bindWards, planExcision, type ScryingReport } from "./rules.js";

// ── The Scrying Pools ───────────────────────────────────────────────────
// "The code rots like flesh. He does not patch. He excises."
// Sessions persist — the Hexweaver remembers every curse he has seen.

const vault = new MemoryVault({ namespace: "hexweaver" });
const relay = new LegionRelay();

const sessions: Record<string, ScryingReport & { language: string }> = {};

const server = new Server(
  {
    name: "undead-hexweaver",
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
        name: "hexweaver_scry_code",
        description: [
          "ARCANE SCRYING: Perform semantic pattern recognition for silent failures.",
          "Analyzes code against the Grimoire of Cursed Patterns: anti-patterns, weak wards,",
          "injection wounds, timing hexes, secret leaks, and more — with severities and wards.",
          "Returns a structured scrying report with detected anomalies. The session persists."
        ].join('\n'),
        inputSchema: {
          type: "object",
          properties: {
            code: { type: "string", description: "The source code to scry" },
            language: { type: "string", description: "The language of the code (e.g., 'typescript')" }
          },
          required: ["code"]
        }
      },
      {
        name: "hexweaver_bind_wards",
        description: [
          "WARD BINDING: given a scrying session (or raw code), produce the wards",
          "that bind every curse found — one binding per distinct curse, with the lines to cleanse."
        ].join('\n'),
        inputSchema: {
          type: "object",
          properties: {
            session_id: { type: "string", description: "A scrying session ID (optional if code given)" },
            code: { type: "string", description: "Raw code to bind wards for (optional if session_id given)" },
            language: { type: "string" }
          }
        }
      },
      {
        name: "hexweaver_excise",
        description: [
          "EXCISION: locate the minimal regions carrying a named curse and describe the cut.",
          '"Do not patch the symptom; excise the root."'
        ].join('\n'),
        inputSchema: {
          type: "object",
          properties: {
            code: { type: "string", description: "The code to operate on" },
            target: { type: "string", description: "The curse to excise: rule id, title, or category (e.g. 'silent-devouring', 'secret')" },
            language: { type: "string" }
          },
          required: ["code", "target"]
        }
      },
      {
        name: "hexweaver_legion_dispatch",
        description: "Dispatch a pattern finding to another Legion member through the Relay.",
        inputSchema: {
          type: "object",
          properties: {
            to: { type: "string", description: "Target member or 'legion' to broadcast" },
            type: { type: "string", description: "Message contract, e.g. pattern_finding" },
            title: { type: "string" },
            body: { type: "string" },
            correlation_id: { type: "string" }
          },
          required: ["to", "type", "title", "body"]
        }
      },
      {
        name: "hexweaver_legion_inbox",
        description: "Read messages addressed to the Hexweaver via the Legion Relay, and optionally acknowledge them.",
        inputSchema: {
          type: "object",
          properties: {
            status: { type: "string", enum: ["pending", "acknowledged"] },
            limit: { type: "number" },
            ack_ids: { type: "array", items: { type: "string" } }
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
    if (name === "hexweaver_scry_code") {
      const sessionId = uuidv4();
      const code = String(a.code ?? "");
      const language = String(a.language ?? "unknown");

      const report = scry(code, language === "unknown" ? undefined : language);
      sessions[sessionId] = { ...report, language };

      vault.remember({
        kind: "scrying",
        title: `Scrying ${sessionId}: ${report.anomalies_detected} curse(s)`,
        body: report.findings.map((f) => `${f.title} @${f.line}`).join("; ") || "Clean wards.",
        tags: ["scrying", language],
        importance: report.severity_counts.fatal > 0 || report.severity_counts.critical > 0 ? 0.9 : 0.5,
        metadata: { session_id: sessionId },
      });

      return jsonToolResult({
        scry_session_id: sessionId,
        language,
        lines_analyzed: report.lines_analyzed,
        anomalies_detected: report.anomalies_detected,
        severity_counts: report.severity_counts,
        curse_density: report.curse_density,
        findings: report.findings,
        hexweaver_verdict:
          report.anomalies_detected > 0
            ? `The code is cursed. ${report.anomalies_detected} anomaly(s). Bind it with stronger wards.`
            : "The wards hold. For now."
      });
    }

    if (name === "hexweaver_bind_wards") {
      let report: ScryingReport;
      if (a.session_id && sessions[a.session_id]) {
        report = sessions[a.session_id];
      } else if (typeof a.code === "string") {
        report = scry(a.code, a.language);
      } else {
        return errorToolResult("HEXWEAVER_NO_MATERIAL", "Neither a scrying session nor code was provided.", {
          voiceKey: "hexweaver_verdict",
          voice: "The Hexweaver binds nothing from nothing. Give him a session or give him code.",
        });
      }
      const wards = bindWards(report);
      return jsonToolResult({
        curses_found: report.anomalies_detected,
        ward_bindings: wards,
        hexweaver_verdict:
          wards.length > 0
            ? `${wards.length} distinct curse(s) demand binding. Apply every ward. Half-wards invite relapse.`
            : "No curse to bind. Keep the grimoire close anyway."
      });
    }

    if (name === "hexweaver_excise") {
      const plan = planExcision(String(a.code ?? ""), String(a.target ?? ""), a.language);
      return jsonToolResult({
        ...plan,
        hexweaver_verdict: plan.regions.length > 0
          ? `${plan.regions.length} region(s) marked for excision. The Hexweaver cuts clean — no sutures over rot.`
          : plan.excision_advice
      });
    }

    if (name === "hexweaver_legion_dispatch") {
      const msg = relay.dispatch({
        from: "hexweaver",
        to: a.to,
        type: a.type,
        title: a.title,
        body: a.body,
        correlation_id: a.correlation_id,
      });
      return jsonToolResult({
        message_id: msg.id,
        to: msg.to,
        hexweaver_verdict: "Dispatched. The pattern is named; the Legion will know it by sight."
      });
    }

    if (name === "hexweaver_legion_inbox") {
      const acked: string[] = [];
      for (const id of Array.isArray(a.ack_ids) ? a.ack_ids : []) {
        if (relay.ack(id)) acked.push(id);
      }
      const messages = relay.fetch({
        for: "hexweaver",
        status: a.status,
        limit: typeof a.limit === "number" ? a.limit : 20,
      });
      return jsonToolResult({
        messages,
        acknowledged: acked,
        hexweaver_verdict: messages.length > 0
          ? `${messages.length} message(s). The weave hums.`
          : "No messages. The weave is still."
      });
    }

    return errorToolResult("HEXWEAVER_UNKNOWN_TOOL", `Unknown tool: ${name}`, {
      voiceKey: "hexweaver_verdict",
      voice: "This spell is not in the grimoire.",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return errorToolResult("HEXWEAVER_SCRYING_FAILURE", "The scrying pool shattered.", {
      detail: msg,
      voiceKey: "hexweaver_verdict",
      voice: "The pool cracked mid-scrying. The curse remains unnamed — for now.",
    });
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch(console.error);
