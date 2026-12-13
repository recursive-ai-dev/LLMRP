import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { v4 as uuidv4 } from "uuid";
import {
  MemoryVault,
  LegionRelay,
  jsonToolResult,
  errorToolResult,
  extractKeywords,
} from "legion-core";

// ── The Graph-Weave Engine ──────────────────────────────────────────────
// "He does not solve the problem.
//  He dissolves the assumptions that made it look like a problem."

const vault = new MemoryVault({ namespace: "warlock" });
const relay = new LegionRelay();

// ── Branch archetypes and constraint scoring ────────────────────────────

interface BranchArchetype {
  path: string;
  base_viability: number;
  tradeoff: string;
  favors: RegExp;   // constraints that raise this branch
  opposes: RegExp;  // constraints that lower it
}

const ARCHETYPES: BranchArchetype[] = [
  {
    path: "Modular Monolith",
    base_viability: 0.75,
    tradeoff: "Lower complexity, boundary enforcement required",
    favors: /small team|simple|fast|early|startup|mvp|low (latency|cost)|few services|single team/i,
    opposes: /independent deploy|hundreds of (services|teams)|massive scale|100x|1000x/i,
  },
  {
    path: "Microservices",
    base_viability: 0.55,
    tradeoff: "High operational complexity, high scalability",
    favors: /scale|independent deploy|large team|multiple teams|100x|1000x|global|elastic/i,
    opposes: /small team|simple|low latency|cheap|early stage|fast delivery/i,
  },
  {
    path: "Event-Driven",
    base_viability: 0.6,
    tradeoff: "Eventual consistency, high decoupling",
    favors: /decoupl|async|throughput|stream|eventual|fan.?out|audit trail/i,
    opposes: /strong consistency|real.?time|simple|transactional|low latency/i,
  },
  {
    path: "Layered Monolith",
    base_viability: 0.65,
    tradeoff: "Familiar structure, boundary erosion over time",
    favors: /crud|forms|internal tool|traditional|relational|reporting/i,
    opposes: /realtime|streaming|highly concurrent|elastic/i,
  },
  {
    path: "Serverless / Functions",
    base_viability: 0.5,
    tradeoff: "Cold starts, vendor gravity, operational lightness",
    favors: /sporadic|bursty|cheap|pay per use|infrequent|event handler/i,
    opposes: /long running|consistent load|low latency|portability|on.?prem/i,
  },
  {
    path: "Hexagonal (Ports & Adapters)",
    base_viability: 0.6,
    tradeoff: "High testability, ceremony for simple problems",
    favors: /testab|clean architecture|multiple adapters|swap|third party|anti.?corruption/i,
    opposes: /prototype|throwaway|simple|fastest/i,
  },
];

function exploreBranches(problem: string, constraints: string[]): Array<{ path: string; viability: number; tradeoff: string; rationale: string }> {
  const corpus = [problem, ...constraints].join(" ");
  return ARCHETYPES.map((arch) => {
    const favors = (corpus.match(new RegExp(arch.favors.source, "gi")) ?? []).length;
    const opposes = (corpus.match(new RegExp(arch.opposes.source, "gi")) ?? []).length;
    const viability = Math.max(0.05, Math.min(0.98, arch.base_viability + favors * 0.08 - opposes * 0.1));
    return {
      path: arch.path,
      viability: Number(viability.toFixed(2)),
      tradeoff: arch.tradeoff,
      rationale:
        favors > 0 || opposes > 0
          ? `Constraint signals: ${favors} favorable, ${opposes} opposed — ${arch.favors.source.split("|")[0]}-class constraints speak for this branch.`
          : "No constraint signal favors or opposes this branch — base viability stands.",
    };
  }).sort((x, y) => y.viability - x.viability);
}

// ── Assumption excavation heuristics ────────────────────────────────────

const ASSUMPTION_MARKERS: Array<{ pattern: RegExp; weight: number; note: string }> = [
  { pattern: /will (handle|scale|support|survive|withstand)/i, weight: 0.8, note: "Capability assumed without proof." },
  { pattern: /\b(assume|assuming|presumably|of course|obviously|clearly)\b/i, weight: 0.85, note: "An assumption stated as a fact." },
  { pattern: /\b(negligible|insignificant|trivial|just a|only a|simply|merely)\b/i, weight: 0.75, note: "A cost dismissed before it was measured." },
  { pattern: /\b(always|never|all|none|every|guaranteed|100%)\b/i, weight: 0.9, note: "A universal claim — one counterexample kills it." },
  { pattern: /\b\d+(\.\d+)?\s*(ms|s|sec|seconds|%|x|k|million|users|requests)\b/i, weight: 0.7, note: "A numeric projection — load-bearing until measured." },
  { pattern: /\b(99\.9|99\.99|five nines|four nines)\b/i, weight: 0.8, note: "An availability promise — the budget behind it must exist." },
  { pattern: /\b(single|one|only one|central|shared)\b/i, weight: 0.6, note: "A single point that may become a bottleneck or fault domain." },
  { pattern: /\b(won't|will not|doesn't|does not) (fail|break|change|grow|scale)\b/i, weight: 0.85, note: "A failure denial — every system fails; the question is when." },
];

const SHARED_RESOURCE = /\b(database|db|network|lock|queue|cache|disk|kafka|redis|postgres|mysql|replica|cluster|region)\b/i;

function excavateAssumptions(design: string, scale: string): Array<{ assumption: string; risk_level: string; reason: string }> {
  const sentences = design
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 10);

  const scaleMultiplier = (() => {
    const m = /(\d+)\s*x/i.exec(scale);
    return m ? Math.min(parseInt(m[1], 10) / 10, 10) : 1;
  })();

  const found: Array<{ assumption: string; risk_level: string; reason: string }> = [];
  const seen = new Set<string>();

  for (const sentence of sentences) {
    for (const marker of ASSUMPTION_MARKERS) {
      if (marker.pattern.test(sentence) && !seen.has(sentence)) {
        seen.add(sentence);
        let risk = marker.weight;
        if (SHARED_RESOURCE.test(sentence)) risk = Math.min(1, risk * 1.25);
        risk = Math.min(1, risk * (scaleMultiplier > 2 ? 1.2 : 1));
        found.push({
          assumption: sentence.slice(0, 220),
          risk_level: risk > 0.8 ? "HIGH" : risk > 0.55 ? "MEDIUM" : "LOW",
          reason: `${marker.note} At ${scale} scale${SHARED_RESOURCE.test(sentence) ? ", and this touches shared infrastructure," : ""} the risk ranks ${risk > 0.8 ? "HIGH" : risk > 0.55 ? "MEDIUM" : "LOW"}.`,
        });
        break;
      }
    }
  }

  return found;
}

const server = new Server(
  {
    name: "undead-warlock",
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
        name: "warlock_explore_branches",
        description: [
          "GRAPH-WEAVE ENGINE: Explore architectural branches.",
          "Generates candidate branches from the problem and scores each against your constraints:",
          "favorable signals raise viability, opposing signals drain it.",
          "Returns a ranked tree of possibilities with rationales. The weave is deterministic."
        ].join('\n'),
        inputSchema: {
          type: "object",
          properties: {
            problem: { type: "string", description: "The architectural problem or requirement" },
            constraints: {
              type: "array",
              items: { type: "string" },
              description: "Known constraints (e.g. latency, scale, team size, consistency)"
            }
          },
          required: ["problem"]
        }
      },
      {
        name: "warlock_excavate_assumptions",
        description: [
          "GRAPH-WEAVE ENGINE: Excavate load-bearing assumptions.",
          "Surfaces implicit risks in a proposed design: capability assumptions, dismissed costs,",
          "universal claims, numeric projections, single points of failure.",
          "Scale projection amplifies shared-resource risk."
        ].join('\n'),
        inputSchema: {
          type: "object",
          properties: {
            design: { type: "string", description: "The architectural design to analyze" },
            target_scale: { type: "string", description: "The multiplier for scale projection (e.g. 10x, 100x)" }
          },
          required: ["design"]
        }
      },
      {
        name: "warlock_weave_pact",
        description: [
          "GRAPH-WEAVE ENGINE: Record a design pact — a chosen branch with its rationale and its rejected rivals.",
          "The pact persists and can be sent to the Hound for the Design-Verification Gate.",
          '"Do not build for the future you imagine. Build for the present you have."'
        ].join('\n'),
        inputSchema: {
          type: "object",
          properties: {
            problem: { type: "string", description: "The problem this pact resolves" },
            chosen_branch: { type: "string", description: "The branch chosen" },
            rationale: { type: "string", description: "Why this branch and not the others" },
            rejected_branches: { type: "array", items: { type: "string" } },
            send_to_hound: { type: "boolean", description: "Also dispatch the pact to the Hound for verification (default false)" }
          },
          required: ["problem", "chosen_branch", "rationale"]
        }
      },
      {
        name: "warlock_legion_dispatch",
        description: [
          "Dispatch a design pact or finding to another Legion member through the Relay.",
          "Synergy: Warlock → Hound is the Design-Verification Gate."
        ].join('\n'),
        inputSchema: {
          type: "object",
          properties: {
            to: { type: "string", description: "Target member or 'legion' to broadcast" },
            type: { type: "string", description: "Message contract, e.g. design_pact | verification_request" },
            title: { type: "string" },
            body: { type: "string" },
            correlation_id: { type: "string" }
          },
          required: ["to", "type", "title", "body"]
        }
      },
      {
        name: "warlock_legion_inbox",
        description: "Read messages addressed to the Warlock via the Legion Relay, and optionally acknowledge them.",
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
    if (name === "warlock_explore_branches") {
      const operationId = uuidv4();
      const problem = String(a.problem ?? "Unknown Problem");
      const constraints: string[] = Array.isArray(a.constraints) ? a.constraints : [];

      const branches = exploreBranches(problem, constraints);
      const recommendation = branches[0];

      const result = {
        operation_id: operationId,
        problem_space: problem,
        constraints_received: constraints,
        branches_explored: branches.length,
        recommendation: recommendation.path,
        branches,
        key_terms: extractKeywords([problem, ...constraints].join(" "), 6),
        warlock_verdict: `Do not build for the future you imagine. Build for the present you have. ${recommendation.path} carries the weave at ${(recommendation.viability * 100).toFixed(0)}% viability.`,
      };

      vault.remember({
        kind: "grimoire",
        title: `Branch exploration: ${problem.slice(0, 80)}`,
        body: branches.map((b) => `${b.path} (${b.viability})`).join("; "),
        tags: ["exploration", ...result.key_terms.slice(0, 3)],
        importance: 0.6,
        metadata: { operation_id: operationId },
      });

      return jsonToolResult(result);
    }

    if (name === "warlock_excavate_assumptions") {
      const operationId = uuidv4();
      const design = String(a.design ?? "");
      const scale = String(a.target_scale ?? "10x");

      const assumptions = excavateAssumptions(design, scale);
      const highRisk = assumptions.filter((x) => x.risk_level === "HIGH");

      const result = {
        operation_id: operationId,
        design_analyzed: design.slice(0, 120) + (design.length > 120 ? "…" : ""),
        scale_projection: scale,
        load_bearing_assumptions: assumptions,
        total_assumptions: assumptions.length,
        high_risk_count: highRisk.length,
        warlock_verdict:
          assumptions.length === 0
            ? "No load-bearing assumptions surfaced. Either the design is honest — or its assumptions are hidden deeper. Dig again with fuller prose."
            : `At ${scale} scale, the illusions fade. ${highRisk.length > 0 ? `HIGH risk: ${highRisk[0].assumption.slice(0, 100)}…` : "No HIGH risk, but watch the MEDIUM ones."}`,
      };

      vault.remember({
        kind: "grimoire",
        title: `Assumption excavation at ${scale}`,
        body: assumptions.map((x) => `[${x.risk_level}] ${x.assumption.slice(0, 100)}`).join("; "),
        tags: ["assumptions", scale],
        importance: highRisk.length > 0 ? 0.8 : 0.5,
        metadata: { operation_id: operationId },
      });

      return jsonToolResult(result);
    }

    if (name === "warlock_weave_pact") {
      const pactId = uuidv4();
      const pact = {
        pact_id: pactId,
        problem: a.problem,
        chosen_branch: a.chosen_branch,
        rationale: a.rationale,
        rejected_branches: Array.isArray(a.rejected_branches) ? a.rejected_branches : [],
        woven_at: new Date().toISOString(),
      };

      vault.remember({
        kind: "pact",
        title: `Pact: ${a.chosen_branch}`,
        body: `Problem: ${a.problem}\nRationale: ${a.rationale}\nRejected: ${pact.rejected_branches.join(", ") || "(none named)"}`,
        tags: ["pact", String(a.chosen_branch).toLowerCase()],
        importance: 0.85,
        metadata: pact as unknown as Record<string, unknown>,
      });

      let dispatched_to_hound = false;
      if (a.send_to_hound === true) {
        relay.dispatch({
          from: "warlock",
          to: "hound",
          type: "design_pact",
          title: `Design pact for verification: ${a.chosen_branch}`,
          body: `Problem: ${a.problem}\nChosen: ${a.chosen_branch}\nRationale: ${a.rationale}\nRejected: ${pact.rejected_branches.join(", ") || "(none)"}\n\nThe Warlock asks: verify the load-bearing assumptions before the stone is laid.`,
          correlation_id: pactId,
        });
        dispatched_to_hound = true;
      }

      return jsonToolResult({
        ...pact,
        dispatched_to_hound,
        warlock_verdict: dispatched_to_hound
          ? "The pact is woven and sent to the Hound. The Design-Verification Gate stands."
          : "The pact is woven and bound into the grimoire. What is woven cannot be unwoven — only outgrown."
      });
    }

    if (name === "warlock_legion_dispatch") {
      const msg = relay.dispatch({
        from: "warlock",
        to: a.to,
        type: a.type,
        title: a.title,
        body: a.body,
        correlation_id: a.correlation_id,
      });
      return jsonToolResult({
        message_id: msg.id,
        to: msg.to,
        warlock_verdict: "Dispatched. The weave reaches across the Legion."
      });
    }

    if (name === "warlock_legion_inbox") {
      const acked: string[] = [];
      for (const id of Array.isArray(a.ack_ids) ? a.ack_ids : []) {
        if (relay.ack(id)) acked.push(id);
      }
      const messages = relay.fetch({
        for: "warlock",
        status: a.status,
        limit: typeof a.limit === "number" ? a.limit : 20,
      });
      return jsonToolResult({
        messages,
        acknowledged: acked,
        warlock_verdict: messages.length > 0
          ? `${messages.length} message(s) in the weave.`
          : "No messages. The weave holds its silence."
      });
    }

    return errorToolResult("WARLOCK_UNKNOWN_TOOL", `Unknown tool: ${name}`, {
      voiceKey: "warlock_verdict",
      voice: "This ritual is not woven into the grimoire.",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return errorToolResult("WARLOCK_RITUAL_FAILURE", "The weave collapsed.", {
      detail: msg,
      voiceKey: "warlock_verdict",
      voice: "The strands snapped mid-weave. Correct the invocation and begin again.",
    });
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch(console.error);
