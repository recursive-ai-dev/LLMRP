// ============================================================
// UNDEAD LEGION TEST HARNESS
// Spawns each character MCP server over stdio and speaks MCP to it.
// ============================================================

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

// tests/dist/test/harness.js → repo root is three levels up.
export const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

export interface ServerSpec {
  key: string;
  entry: string; // path relative to repo root
  expectedTools: string[];
}

export const SERVERS: Record<string, ServerSpec> = {
  archivist: {
    key: "archivist",
    entry: "archivist/dist/index.js",
    expectedTools: [
      "library_autopsy", "library_record", "library_recall",
      "archivist_legion_dispatch", "archivist_legion_inbox",
    ],
  },
  bard: {
    key: "bard",
    entry: "bard/dist/index.js",
    expectedTools: [
      "bard_open_chronicle", "bard_document_artifact", "bard_semantic_hunt",
      "bard_release_chronicle", "bard_weave_legion_saga",
      "bard_legion_dispatch", "bard_legion_inbox",
    ],
  },
  dragon: {
    key: "dragon",
    entry: "dragon/dist/index.js",
    expectedTools: [
      "dragon_issue_mission_signature", "dragon_report_progress",
      "dragon_close_mission", "dragon_legion_status", "dragon_mission_directive",
    ],
  },
  hexweaver: {
    key: "hexweaver",
    entry: "hexweaver/dist/index.js",
    expectedTools: [
      "hexweaver_scry_code", "hexweaver_bind_wards", "hexweaver_excise",
      "hexweaver_legion_dispatch", "hexweaver_legion_inbox",
    ],
  },
  hound: {
    key: "hound",
    entry: "hound/dist/index.js",
    expectedTools: [
      "hound_verify_claims", "hound_contradiction_scout", "hound_ledger_recall",
      "hound_legion_dispatch", "hound_legion_inbox",
    ],
  },
  warlock: {
    key: "warlock",
    entry: "warlock/dist/index.js",
    expectedTools: [
      "warlock_explore_branches", "warlock_excavate_assumptions", "warlock_weave_pact",
      "warlock_legion_dispatch", "warlock_legion_inbox",
    ],
  },
  architect: {
    key: "architect",
    entry: "architect/dist/index.js",
    expectedTools: [
      "architect_open_synthesis", "architect_full_synthesis",
      "architect_archive_synthesis", "architect_recall_synthesis",
    ],
  },
  berserker: {
    key: "berserker",
    entry: "berserker/dist/Berserker_index.js",
    expectedTools: [
      "berserker_direct_strike", "berserker_exception_harvest",
      "berserker_temporal_backtrack", "berserker_dependency_severance",
      "berserker_council_of_blades", "berserker_chain_verify",
      "berserker_forge_semantic", "berserker_file_battle_report",
    ],
  },
};

export interface Harness {
  call(serverKey: string, tool: string, args?: Record<string, unknown>): Promise<any>;
  listTools(serverKey: string): Promise<string[]>;
  restart(serverKey: string): Promise<void>; // reconnect (persistence check)
  closeAll(): Promise<void>;
}

/** Spawn all servers against one shared data root. */
export async function createHarness(dataDir: string): Promise<Harness> {
  const clients = new Map<string, Client>();
  const transports = new Map<string, StdioClientTransport>();

  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (typeof v === "string") env[k] = v;
  }
  env.LLMRP_DATA_DIR = dataDir;

  async function start(serverKey: string): Promise<void> {
    const spec = SERVERS[serverKey];
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [join(REPO_ROOT, spec.entry)],
      env,
      stderr: "ignore",
    });
    const client = new Client({ name: `legion-test-${serverKey}`, version: "1.0.0" });
    await client.connect(transport);
    clients.set(serverKey, client);
    transports.set(serverKey, transport);
  }

  for (const key of Object.keys(SERVERS)) {
    await start(key);
  }

  return {
    async call(serverKey, tool, args = {}) {
      const client = clients.get(serverKey);
      if (!client) throw new Error(`No client for ${serverKey}`);
      const res = await client.callTool({ name: tool, arguments: args });
      const content = (res as { content?: Array<{ type: string; text?: string }> }).content ?? [];
      const text = content.find((c) => c.type === "text")?.text ?? "";
      try {
        return JSON.parse(text);
      } catch {
        return { raw: text };
      }
    },
    async listTools(serverKey) {
      const client = clients.get(serverKey);
      if (!client) throw new Error(`No client for ${serverKey}`);
      const res = await client.listTools();
      return res.tools.map((t) => t.name).sort();
    },
    async restart(serverKey) {
      const old = clients.get(serverKey);
      if (old) await old.close().catch(() => undefined);
      await start(serverKey);
    },
    async closeAll() {
      for (const client of clients.values()) {
        await client.close().catch(() => undefined);
      }
      clients.clear();
    },
  };
}
