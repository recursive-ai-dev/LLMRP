# 🏛 Architecture — LLMRP / The Undead Legion

This document describes how the repository is structured and why. For the
relay protocol see [LEGION_RELAY.md](LEGION_RELAY.md); for decision history see
[DEVELOPMENT_RECORD.md](DEVELOPMENT_RECORD.md).

## The unit of extension: the character package

Each character directory is an **independently extensible system**:

```
<character>/
├── *_CODEX.md          Black Codex — canon: lore, skill tree, dialogs, ritual laws
├── SKILL_*.md          Agent skill definition (Kilo Code / Claude project knowledge)
├── index.ts            MCP server (stdio), tools in the character's own voice
├── package.json        Standalone npm package (build → dist/, node dist/index.js)
└── …                   Prompt chains, workflows, role prompts (character-specific)
```

Characters may grow new tools, skills, workflows, and prompt chains freely.
They must not import each other's code. Cross-character exchange happens only
through the Legion Relay protocol and the shared kernel.

## The shared kernel: `legion-core/`

One small package provides the reusable infrastructure every character needs:

| Module | Provides |
|--------|----------|
| `memory.ts` | `MemoryVault` — persistent, bounded, tag-indexed JSONL memory (namespaced per character) |
| `relay.ts` | `LegionRelay` — the shared mailbox (dispatch / fetch / ack / thread) |
| `text.ts` | Deterministic text engines: tokenization, relevance, keyword extraction, rule engine |
| `envelope.ts` | MCP response envelopes + the Legion error convention |

Dependencies flow one way: `character → legion-core`. Never the reverse.

### Persistence model

- Data root: `$LLMRP_DATA_DIR` or `~/.undead-legion`
- Per character: `<root>/<character>/memory.jsonl` (only that character writes it)
- Shared: `<root>/legion-relay/mail.jsonl` (all write; readers reload before use)
- `MemoryVault` is append-only with compaction on prune; corrupted lines are
  skipped, never fatal. Default retention: 1000 records, pruned by
  importance × recency.

## The Berserker's analytical core

`berserker/core/` implements the mathematics documented in
`Berserker_mcp-server_src_tools_*.pdf` (source printouts shipped with the repo):

- `dual-tensor.ts` — 4D dual tensor `T ∈ ℝ^{64×5×4×4×2}` with Adam-gated
  backward fusion, blocked matrix-vector products, seeded LCG initialization,
  serialization for cross-session persistence.
- `semantic-forge.ts` — code feature extraction → semantic embedding →
  hypothesis generation → forge analysis; Adam feedback loop.
- `symbolic-algebra.ts` — priority-weighted token compression into synonym
  triads, domain detection.
- `tools/berserker-tools.ts` — the seven weapons (direct strike, exception
  harvest, temporal backtrack, dependency severance, council of blades,
  chain verify, forge semantic), each deterministic and fully structured.

`berserker/Berserker_index.ts` is the stdio MCP server exposing the rack.
The flattened `Berserker_mcp-server_*` files are a reference snapshot of the
LLM-backed battle server (Claude API); they are preserved as documentation and
are excluded from the TypeScript build.

## Character intelligence patterns

All analysis tools are **deterministic** so behavior is testable and consistent:

- **Evidence anchoring** (Hound, Berserker chain-verify): claim terms must be
  grounded in the artifact (exact / substring / ≥5-char stem match), with
  absolutism and hedging detectors.
- **Rule tables** (Hexweaver, Berserker temporal backtrack): named curse
  patterns with severity + ward, applied line-based with de-duplication.
- **Constraint scoring** (Warlock): branch archetypes scored by favorable /
  opposing constraint signals in the problem corpus.
- **Keyword routing** (Dragon): objectives → workstreams via role keyword rules.
- **Tensor scoring** (Berserker): seeded forward/backward fusion; the tensor
  refines (Adam) on every strike and persists to `~/.berserker-tensor-state.json`.

Mock randomness was deliberately removed; where a heuristic is imperfect it is
explicitly conservative (e.g. `CONTESTED` instead of a coin-flip verdict).

## Error & verdict conventions

Every tool result is JSON with an in-character verdict field
(`<character>_verdict` / `berserker_voice` / …). Failures use
`{ error, message, detail?, <character>_voice }` with `isError: true`.
This shape is enforced by `legion-core/src/envelope.ts` and preserved from the
original servers.

## Build & test topology

```
legion-core  →  characters (archivist, bard, dragon, hexweaver, hound,
                warlock, architect, berserker)  →  tests (integration)
```

- `scripts/build-all.sh` — npm install + `tsc` per package, in order
- `scripts/test-all.sh` — unit suites (legion-core, berserker) + integration
  harness (`tests/` spawns all 8 servers over MCP stdio)
- `.github/ci/ci.yml` — build + test on Node 20 and 22 (copy into `.github/workflows/` to activate)

## Extension guide (for future hands)

1. New capability for a character → its `index.ts` + `SKILL_*.md` + Codex
   entry if the identity grows. Keep the voice.
2. New cross-character flow → a message contract in `LEGION_RELAY.md` +
   dispatch/inbox usage. Do not couple the code.
3. New shared primitive → `legion-core` + unit tests + a note in
   `DEVELOPMENT_RECORD.md`.
4. Everything ships with tests. The sequence does not fail; it is only
   abandoned.
