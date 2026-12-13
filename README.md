# ⚔ LLMRP — The Undead Legion

*Dark medieval fantasy character packs for LLM roleplay and AI coding agents.*

**LLMRP** forges architecturally-complete character systems: each character is an
independently extensible package with its own identity (Black Codex), skills
(SKILL files), MCP server, prompt chains, workflows — and now **persistent
memory** and **cross-character interoperability** through the Legion Relay.

Five characters per pack, bound in code and shadow. Eight walk this plane.

---

## The Legion

| Character | Identity | MCP Server | Specialty |
|-----------|----------|------------|-----------|
| ⚡ **Architect** | Strategic intelligence synthesis | `architect/` | 5D strategic tensor, CO-STAR-A-RISEN fusion, ReAct synthesis, persistent synthesis archive |
| 📚 **Archivist** | "The ink remembers what the flesh forgets" | `archivist/` | Institutional memory vault, historical autopsies |
| 🎙️ **Bard** | Chronicle engine | `bard/` | Documentation, deterministic Semantic Loom, release chronicles, Legion sagas |
| ⚔ **Berserker** | The debugger who does not greet you | `berserker/` | 7-weapon rack (shard sequences, exception harvest, council of blades...), 4D dual tensor, semantic forge |
| 🐉 **Dragon** | Orchestration | `dragon/` | Mission lifecycle board, workstream routing, legion directives |
| 🗡️ **Hexweaver** | Pattern excision | `hexweaver/` | Grimoire of cursed patterns (16 rules), ward binding, excision planning |
| 🦴 **Hound** | Verification | `hound/` | Chain-of-Verification, contradiction scouting, persistent ledgers |
| 🌀 **Warlock** | Architectural exploration | `warlock/` | Branch exploration with constraint scoring, assumption excavation, design pacts |

Synergies between characters are implemented over the **Legion Relay** —
see [LEGION_SYNERGY.md](LEGION_SYNERGY.md) and [docs/LEGION_RELAY.md](docs/LEGION_RELAY.md).

---

## Architecture at a glance

```
LLMRP/
├── legion-core/        Shared kernel: MemoryVault, LegionRelay, text engines, MCP envelopes
├── architect/          Synthesis engine (tensor.ts, engine.ts, react_agent.ts, synthesizer.ts)
├── archivist/          Institutional memory MCP server
├── bard/               Chronicle MCP server
├── berserker/          Debugger MCP server + core/ (dual-tensor, semantic-forge, symbolic-algebra)
│   ├── Berserker_index.ts        The weapon rack server (7 tools + battle reports)
│   └── Berserker_mcp-server_*    Reference snapshot of the LLM-backed battle server
├── dragon/             Orchestration MCP server (mission board)
├── hexweaver/          Pattern rule engine (rules.ts) + scrying MCP server
├── hound/              Verification MCP server
├── warlock/            Exploration MCP server
├── tests/              Integration harness — spawns every server, tests the Legion end-to-end
├── scripts/            build-all.sh, test-all.sh
└── docs/               ARCHITECTURE, DEVELOPMENT_RECORD (ADRs), LEGION_RELAY protocol
```

**Design philosophy** — every character is an *independently extensible system*:

- **Own codebase, own voice.** Characters share only the `legion-core` protocol
  layer (memory, relay, text analysis, response envelopes). No character imports
  another character's code. Errors, verdicts, and prose stay in-character.
- **Persistent context.** Every character owns a namespaced `MemoryVault`
  (JSONL, bounded, tag-indexed) under a shared data root. State survives
  restarts. `$LLMRP_DATA_DIR` overrides the default `~/.undead-legion`.
- **Deterministic intelligence.** Analysis tools are real (token anchoring,
  rule tables, tensor scoring, constraint heuristics) — no `Math.random()`
  where judgment belongs.
- **Lore preserved.** Codexes, skill trees, dialog trees, ritual laws, and
  prompt chains are canon. New capabilities reinforce each character's
  established identity.

---

## Quick start

```bash
# Build everything (legion-core first, then characters, then tests)
bash scripts/build-all.sh

# Run all test suites (unit + cross-character integration)
bash scripts/test-all.sh

# Run a character's MCP server (stdio)
node archivist/dist/index.js
node berserker/dist/Berserker_index.js

# Point the data root somewhere specific (tests, CI, sandboxes)
LLMRP_DATA_DIR=/var/tmp/legion node hound/dist/index.js
```

### Install as MCP servers (Kilo Code / Claude Desktop)

Each character package builds to a standalone stdio MCP server:

```json
{
  "mcpServers": {
    "undead-berserker": {
      "command": "node",
      "args": ["/path/to/LLMRP/berserker/dist/Berserker_index.js"]
    },
    "undead-dragon": {
      "command": "node",
      "args": ["/path/to/LLMRP/dragon/dist/index.js"]
    }
  }
}
```

---

## Character packages

Each directory contains:

- `*_CODEX.md` — the Black Codex entry: lore sheet, skill tree, dialog trees,
  case studies, ritual laws (character canon — treat as identity, not docs).
- `SKILL_*.md` — the agent skill definition (for Kilo Code / Claude projects).
- `index.ts` — the character's MCP server.
- Optional: prompt chains, workflows, role prompts (`.md` / `.txt`).

The **Berserker** additionally carries the full analytical core in
`berserker/core/` (4D dual tensor with Adam refinement, semantic forge,
symbolic algebra compression) — documented in `Berserker_mcp-server_src_tools_*.pdf`
and implemented in `core/` + `tools/berserker-tools.ts`.

---

## Testing

- `legion-core/test/` — memory vault, relay, text engine units (19 tests).
- `berserker/test/` — tensor, forge, and all seven weapons (25 tests).
- `tests/test/legion.test.ts` — integration: spawns all 8 servers over MCP
  stdio, exercises every tool family, verifies persistence across restarts and
  cross-character relay flows (21 tests).

CI runs build + all suites on Node 20 and 22 (`.github/ci/ci.yml` — copy into `.github/workflows/` to activate; see `.github/ci/README.md`).

---

## Development records

Architectural decisions, change logs, and the relay protocol live in
[docs/DEVELOPMENT_RECORD.md](docs/DEVELOPMENT_RECORD.md). Read before
extending a character; add an entry when you do.

---

*"Test thrice. Patch once. Survey before you charge."*
