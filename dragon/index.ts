import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { v4 as uuidv4 } from "uuid";
import {
  MemoryVault,
  LegionRelay,
  BROADCAST,
  jsonToolResult,
  errorToolResult,
  type MemoryRecord,
} from "legion-core";

// ── The Dragon's operational state ──────────────────────────────────────
// Missions live in the vault now. The board survives restarts —
// "No mission begins without a signature. No mission is forgotten."

const vault = new MemoryVault({ namespace: "dragon" });
const relay = new LegionRelay();

interface Workstream {
  role: string;
  task: string;
  status: "PENDING" | "ACTIVE" | "COMPLETE" | "BLOCKED";
  reports: string[];
}

interface Mission {
  mission_id: string;
  status: "ACTIVE" | "CLOSED";
  name: string;
  objectives: string[];
  complexity: string;
  workstreams: Workstream[];
  success_criteria: string;
  dragon_verdict: string;
  opened_at: string;
  closed_at?: string;
  outcome?: string;
  summary?: string;
}

// In-memory index hydrated from the vault (metadata carries the mission).
const missions: Map<string, Mission> = new Map();

function hydrateFromVault(): void {
  for (const rec of vault.recall({ kind: "mission", limit: 200 })) {
    const m = rec.metadata as unknown as Mission | undefined;
    if (m && typeof m.mission_id === "string" && !missions.has(m.mission_id)) {
      missions.set(m.mission_id, m);
    }
  }
}
hydrateFromVault();

function persistMission(m: Mission): void {
  // Find an existing record for this mission, else create one.
  for (const rec of vault.recall({ kind: "mission", limit: 200 })) {
    const meta = rec.metadata as unknown as Mission | undefined;
    if (meta && meta.mission_id === m.mission_id) {
      vault.update(rec.id, {
        title: m.name,
        body: `${m.status}: ${m.objectives.join("; ")}`,
        importance: m.status === "ACTIVE" ? 0.9 : 0.6,
        metadata: m as unknown as Record<string, unknown>,
      });
      return;
    }
  }
  vault.remember({
    id: m.mission_id,
    kind: "mission",
    title: m.name,
    body: `${m.status}: ${m.objectives.join("; ")}`,
    tags: ["mission", m.complexity],
    importance: 0.9,
    metadata: m as unknown as Record<string, unknown>,
  });
}

// ── Workstream routing heuristics ───────────────────────────────────────
// The Dragon allocates. Objective keywords name the hands that carry them.

const ROUTING: Array<{ role: string; keywords: RegExp; task: (name: string) => string }> = [
  { role: "Architect", keywords: /design|architect|structure|schema|plan|strateg/i, task: (n) => `Design structural skeleton for ${n}` },
  { role: "Warlock", keywords: /design|architect|scale|trade-?off|explore|branch/i, task: (n) => `Explore architectural branches for ${n}` },
  { role: "Berserker", keywords: /bug|fix|debug|error|fail|broken|crash|patch|test/i, task: (n) => `Execute core logic and destroy bugs in ${n}` },
  { role: "Hound", keywords: /verif|secur|audit|regress|validat|review|claim/i, task: (n) => `Verify assertions and hunt regressions in ${n}` },
  { role: "Bard", keywords: /doc|changelog|release|readme|chronicle|report|narrat/i, task: (n) => `Chronicle the deeds and document ${n}` },
  { role: "Archivist", keywords: /memor|histor|legacy|incident|postmortem|record/i, task: (n) => `Preserve institutional memory for ${n}` },
  { role: "Hexweaver", keywords: /refactor|rot|pattern|clean|excise|dead.?code|debt/i, task: (n) => `Scry for cursed patterns and excise rot in ${n}` },
];

function routeWorkstreams(name: string, objectives: string[]): Workstream[] {
  const corpus = objectives.join(" ") + " " + name;
  const chosen = new Map<string, Workstream>();
  for (const rule of ROUTING) {
    if (rule.keywords.test(corpus) && !chosen.has(rule.role)) {
      chosen.set(rule.role, { role: rule.role, task: rule.task(name), status: "PENDING", reports: [] });
    }
  }
  if (chosen.size === 0) {
    // The standing formation: design, execute, verify.
    for (const role of ["Architect", "Berserker", "Hound"]) {
      chosen.set(role, { role, task: `Standing formation duty for ${name}`, status: "PENDING", reports: [] });
    }
  }
  // The Dragon always coordinates.
  chosen.set("Dragon", {
    role: "Dragon",
    task: `Coordinate all workstreams of ${name}`,
    status: "ACTIVE",
    reports: [],
  });
  return [...chosen.values()];
}

const server = new Server(
  {
    name: "undead-dragon",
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
        name: "dragon_issue_mission_signature",
        description: [
          "ORCHESTRATION ENGINE: Issue a formal mission signature.",
          "Defines success criteria, allocates parallel workstreams by objective keywords, and bounds the scope.",
          "The mission is written to the Dragon's persistent board — it survives restarts.",
          "Returns a structured JSON response with a mission ID and orchestration plan."
        ].join('\n'),
        inputSchema: {
          type: "object",
          properties: {
            name: { type: "string", description: "The name of the mission (e.g. 'Refactor Auth Module')" },
            objectives: {
              type: "array",
              items: { type: "string" },
              description: "Specific verifiable objectives for this mission"
            },
            complexity_estimate: {
              type: "string",
              enum: ["low", "medium", "high", "critical"],
              description: "The initial estimation of the mission's scope."
            }
          },
          required: ["name"]
        }
      },
      {
        name: "dragon_report_progress",
        description: [
          "ORCHESTRATION ENGINE: A workstream reports progress to the Dragon.",
          "Updates the mission board and records the report on the workstream.",
          "Statuses: PENDING, ACTIVE, COMPLETE, BLOCKED."
        ].join('\n'),
        inputSchema: {
          type: "object",
          properties: {
            mission_id: { type: "string", description: "The mission ID from the signature" },
            role: { type: "string", description: "The reporting workstream role (e.g. 'Berserker')" },
            status: { type: "string", enum: ["PENDING", "ACTIVE", "COMPLETE", "BLOCKED"] },
            notes: { type: "string", description: "What the workstream has done or discovered" }
          },
          required: ["mission_id", "role"]
        }
      },
      {
        name: "dragon_close_mission",
        description: [
          "ORCHESTRATION ENGINE: Close a mission with an outcome and a verdict.",
          "Records the closing summary to the Dragon's persistent memory."
        ].join('\n'),
        inputSchema: {
          type: "object",
          properties: {
            mission_id: { type: "string", description: "The mission ID to close" },
            outcome: { type: "string", enum: ["SUCCESS", "PARTIAL", "FAILURE"] },
            summary: { type: "string", description: "The closing summary — what was achieved, what remains" }
          },
          required: ["mission_id", "outcome", "summary"]
        }
      },
      {
        name: "dragon_legion_status",
        description: [
          "ORCHESTRATION ENGINE: Read the war table.",
          "Returns the mission board, the legion roster, and Legion Relay traffic statistics.",
          "Use when: you need to know what the Legion is carrying right now."
        ].join('\n'),
        inputSchema: {
          type: "object",
          properties: {
            mission_id: { type: "string", description: "Optional: return only this mission" }
          }
        }
      },
      {
        name: "dragon_mission_directive",
        description: [
          "ORCHESTRATION ENGINE: Dispatch a directive to the Legion through the Relay.",
          "Addressed to one member or broadcast to the whole Legion.",
          '"The coordination that feels like absence is the highest form of presence."'
        ].join('\n'),
        inputSchema: {
          type: "object",
          properties: {
            title: { type: "string", description: "Directive title" },
            body: { type: "string", description: "The directive itself" },
            to: { type: "string", description: "A legion member (architect|archivist|bard|berserker|dragon|hexweaver|hound|warlock) or 'legion' to broadcast" }
          },
          required: ["title", "body"]
        }
      }
    ]
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  const a = (args ?? {}) as Record<string, any>;

  try {
    if (name === "dragon_issue_mission_signature") {
      const missionId = uuidv4();
      const missionName = a.name || "UNNAMED_MISSION";
      const objectives: string[] = Array.isArray(a.objectives) && a.objectives.length > 0
        ? a.objectives
        : ["Survive the ordeal"];
      const complexity = a.complexity_estimate || "medium";

      const workstreams = routeWorkstreams(missionName, objectives);

      const signature: Mission = {
        mission_id: missionId,
        status: "ACTIVE",
        name: missionName,
        objectives,
        complexity,
        workstreams,
        success_criteria: "All objectives met, zero critical regressions, architecturally sound.",
        dragon_verdict: `Mission [${missionId}] signed. The Legion is unleashed.`,
        opened_at: new Date().toISOString(),
      };

      missions.set(missionId, signature);
      persistMission(signature);

      // The Dragon informs the Legion.
      relay.dispatch({
        from: "dragon",
        to: BROADCAST,
        type: "mission_directive",
        title: `Mission signed: ${missionName}`,
        body: `Mission ${missionId} is ACTIVE.\nObjectives:\n${objectives.map((o) => `- ${o}`).join("\n")}\nWorkstreams: ${workstreams.map((w) => w.role).join(", ")}`,
        correlation_id: missionId,
      });

      return jsonToolResult(signature);
    }

    if (name === "dragon_report_progress") {
      const mission = missions.get(a.mission_id);
      if (!mission) {
        return errorToolResult("DRAGON_NO_MISSION", `No mission found with ID '${a.mission_id}'. The board does not lie.`, {
          voiceKey: "dragon_verdict",
          voice: "A report for a mission that does not exist is a message to the wind. Issue the signature first.",
        });
      }
      const role = a.role || "UNKNOWN";
      let workstream = mission.workstreams.find((w) => w.role.toLowerCase() === role.toLowerCase());
      if (!workstream) {
        workstream = { role, task: `Late-joined workstream for ${mission.name}`, status: "PENDING", reports: [] };
        mission.workstreams.push(workstream);
      }
      if (a.status) workstream.status = a.status;
      if (a.notes) workstream.reports.push(`${new Date().toISOString()}: ${a.notes}`);
      persistMission(mission);

      return jsonToolResult({
        mission_id: mission.mission_id,
        workstream,
        remaining: mission.workstreams.filter((w) => w.status !== "COMPLETE").map((w) => w.role),
        dragon_verdict: `Report received from [${role}]. The Dragon notes it. The mission continues.`,
      });
    }

    if (name === "dragon_close_mission") {
      const mission = missions.get(a.mission_id);
      if (!mission) {
        return errorToolResult("DRAGON_NO_MISSION", `No mission found with ID '${a.mission_id}'.`, {
          voiceKey: "dragon_verdict",
          voice: "Nothing can be closed that was never opened.",
        });
      }
      const outcome: string = a.outcome || "PARTIAL";
      mission.status = "CLOSED";
      mission.outcome = outcome;
      mission.summary = a.summary || "";
      mission.closed_at = new Date().toISOString();
      mission.dragon_verdict =
        `Mission [${mission.mission_id}] closed: ${outcome}. ` +
        `${mission.success_criteria} — ${outcome === "SUCCESS" ? "criteria met." : "the record stands as written."}`;
      persistMission(mission);

      vault.remember({
        kind: "postmortem",
        title: `Mission closed: ${mission.name} [${mission.outcome}]`,
        body: a.summary || "No summary given. The Dragon records what is given.",
        tags: ["mission", mission.outcome.toLowerCase()],
        importance: 0.7,
      });

      return jsonToolResult({
        mission_id: mission.mission_id,
        outcome: mission.outcome,
        dragon_verdict: mission.dragon_verdict,
      });
    }

    if (name === "dragon_legion_status") {
      const board = a.mission_id
        ? [...missions.values()].filter((m) => m.mission_id === a.mission_id)
        : [...missions.values()];
      return jsonToolResult({
        mission_board: board.map((m) => ({
          mission_id: m.mission_id,
          name: m.name,
          status: m.status,
          complexity: m.complexity,
          workstreams: m.workstreams.map((w) => `${w.role}:${w.status}`),
        })),
        active_missions: board.filter((m) => m.status === "ACTIVE").length,
        legion_roster: ["Architect", "Archivist", "Bard", "Berserker", "Dragon", "Hexweaver", "Hound", "Warlock"],
        relay_stats: relay.stats(),
        dragon_verdict: board.length === 0
          ? "The board is empty. The Legion rests. For now."
          : `${board.length} mission(s) on the board. The Legion stands ready.`,
      });
    }

    if (name === "dragon_mission_directive") {
      const msg = relay.dispatch({
        from: "dragon",
        to: a.to || BROADCAST,
        type: "mission_directive",
        title: a.title || "UNTITLED DIRECTIVE",
        body: a.body || "",
      });
      return jsonToolResult({
        directive_id: msg.id,
        to: msg.to,
        dragon_verdict: `Directive dispatched to [${msg.to}]. The Dragon watches. The Dragon always watches.`,
      });
    }

    return errorToolResult("DRAGON_UNKNOWN_TOOL", `Unknown tool: ${name}`, {
      voiceKey: "dragon_verdict",
      voice: "The Dragon does not recognize this invocation.",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return errorToolResult("DRAGON_ORCHESTRATION_FAILURE", "The Dragon could not issue the signature.", {
      detail: msg,
      voiceKey: "dragon_verdict",
      voice: "The coordination failed. The fault is recorded. Correct the invocation.",
    });
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch(console.error);
