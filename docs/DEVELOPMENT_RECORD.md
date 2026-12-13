# 📜 Development Record — LLMRP / The Undead Legion

Chronicle of architectural decisions (ADRs) and change history.
*The Bard writes it down. The Architect structures it. Add an entry when you change the system.*

---

## Release 1.1.0 — "The Legion Awakens" (2026-12-13)

Major expansion pass: character intelligence, autonomy, memory,
interoperability, reliability, and internal infrastructure.

### ADR-001: Shared kernel `legion-core` (one-way dependency)

**Context.** Characters were fully isolated packages with duplicated
boilerplate, in-memory state (lost on restart), and mock analysis logic
(`Math.random()` in the Bard's semantic hunt). The four declared synergies in
`LEGION_SYNERGY.md` had no mechanism.

**Decision.** Introduce `legion-core/` — memory, relay, deterministic text
engines, MCP envelopes. Dependency flows strictly
`character → legion-core`; characters never import each other.

**Consequences.** Reusable persistence and interop with zero character
coupling; builds are ordered (kernel first); individuality preserved because
voices, tools, and canon stay per-character.

### ADR-002: Persistent memory via `MemoryVault`

Each character owns a namespaced JSONL vault under `$LLMRP_DATA_DIR`
(default `~/.undead-legion`). Append-only writes, compaction on prune
(bounded at 1000 records by default), corruption-tolerant reads, recall ranked
by `0.5·text + 0.3·importance + 0.2·recency`. Missions (Dragon), tomes
(Archivist), chronicles (Bard), ledgers (Hound), scrying sessions
(Hexweaver), grimoire/pacts (Warlock), syntheses (Architect) now survive
restarts — verified by integration tests.

### ADR-003: Legion Relay as the interop protocol

An open JSONL mailbox (`legion-relay/mail.jsonl`) with message contracts
(`battle_report`, `design_pact`, `synthesis_archive`, `mission_directive`, …),
broadcasts (`to: "legion"`), threading (`correlation_id`), and acking.
Readers reload from disk before answering (multi-writer file; disk is truth).
Protocol spec: `docs/LEGION_RELAY.md`. This implements all four synergies
without coupling code.

### ADR-004: Restore the Berserker's weapon rack from its own specs

**Context.** `Berserker_index.ts` imported `./core/dual-tensor.js` and
`./tools/berserker-tools.js` — modules that did not exist in the repo. The
intended sources survived only as PDF printouts
(`Berserker_mcp-server_src_tools_{dual-tensor,semantic-forge,symbolic-algebra,berserker-tools}.pdf`).
The package had no `package.json`/`tsconfig.json` (files were flattened under
`Berserker_` prefixes) and could not build.

**Decision.** Reimplement `core/dual-tensor.ts`, `core/semantic-forge.ts`,
`core/symbolic-algebra.ts`, `tools/berserker-tools.ts` faithfully to the PDF
specs (dimensional constants, LCG seeding, Adam gate, blocked matvec,
hypothesis ids like `H_TYPE_EROSION` as cited in the Codex case studies);
add proper `package.json` + `tsconfig.json` (excluding the flattened
`Berserker_mcp-server_*` reference snapshot from the build); 25 unit tests.

**Consequences.** All seven weapons compile and run through MCP; the 4D dual
tensor learns (Adam) per strike and persists across sessions; the reference
snapshot remains documentation.

### ADR-005: Deterministic intelligence replaces mock logic

- Bard: `bard_semantic_hunt` scoring is deterministic term anchoring
  (was `Math.random() < 0.5 ? 0.8 : 0.3`).
- Hound: `hound_verify_claims` vetting = evidence anchoring + absolutism /
  hedging / negation detectors + cross-claim contradiction scouting (new tool).
- Hexweaver: `hexweaver_scry_code` runs a 16-rule grimoire
  (`hexweaver/rules.ts`: fatal secret leaks → info density rot), with
  `hexweaver_bind_wards` and `hexweaver_excise`.
- Warlock: branch viability = archetype base + constraint signal scoring;
  assumption excavation = marker lexicon + shared-resource / scale amplifiers;
  `warlock_weave_pact` records decisions and can dispatch to the Hound.
- Dragon: mission lifecycle (issue → report → close) with keyword workstream
  routing; `dragon_legion_status` reads the war table.

### ADR-006: Architect repairs + archive

The Architect failed to compile before this pass (missing `SynthesisOutput`
export, `Server` constructor mismatch on MCP SDK 0.4.0, `StrategicTensor`
class/interface collision). Fixed by removing the dead import, upgrading to
MCP SDK ^1.10.2 (matching the rest of the Legion), and typing
`SynthesisSession.tensor` as the live tensor class. Added
`architect_archive_synthesis` / `architect_recall_synthesis` (Strategy +
Memory: persistent archive with optional relay dispatch to the Archivist).

### ADR-007: Consistent error envelopes and bounds

Shared envelopes (`legion-core/envelope.ts`) keep each character's voice
(`<character>_verdict`, `berserker_voice`) while standardizing structure and
isError semantics. Inputs are bounded (`boundText`, vault/relay limits,
`maxRecords`), relays compact on ack, vaults compact on prune.

### Verification

| Suite | Tests | Covers |
|-------|-------|--------|
| `legion-core/test/` | 19 | vault persistence/isolation/pruning, relay dispatch/ack/thread/reload, text engines |
| `berserker/test/` | 25 | tensor determinism/Adam/serialization, symbolic algebra, forge, all 7 weapons |
| `tests/test/legion.test.ts` | 21 | all 8 servers spawned over MCP stdio: manifests, mission lifecycle, restart persistence, deterministic hunts, relay synergies (Berserker→Bard, Warlock→Hound, Dragon broadcast, Architect→Archivist), Berserker through MCP |

All green on Node 22 locally; CI runs Node 20 + 22 (`.github/ci/ci.yml`, pending activation — the repo credential lacks `workflows` scope; see `.github/ci/README.md`).

### Tool inventory after 1.1.0

| Server | Tools |
|--------|-------|
| architect | 16 synthesis tools + `architect_archive_synthesis`, `architect_recall_synthesis` |
| archivist | `library_autopsy`, `library_record`, `library_recall`, `archivist_legion_dispatch`, `archivist_legion_inbox` |
| bard | 4 chronicle tools + `bard_weave_legion_saga`, `bard_legion_dispatch`, `bard_legion_inbox` |
| berserker | 7 weapons + `berserker_file_battle_report` |
| dragon | `dragon_issue_mission_signature`, `dragon_report_progress`, `dragon_close_mission`, `dragon_legion_status`, `dragon_mission_directive` |
| hexweaver | `hexweaver_scry_code`, `hexweaver_bind_wards`, `hexweaver_excise`, `hexweaver_legion_dispatch`, `hexweaver_legion_inbox` |
| hound | `hound_verify_claims`, `hound_contradiction_scout`, `hound_ledger_recall`, `hound_legion_dispatch`, `hound_legion_inbox` |
| warlock | `warlock_explore_branches`, `warlock_excavate_assumptions`, `warlock_weave_pact`, `warlock_legion_dispatch`, `warlock_legion_inbox` |

### Known limitations / future work

- The LLM-backed battle server (`Berserker_mcp-server_*` snapshot) is not yet
  un-flattened into a buildable package; it remains a reference.
- `MemoryVault` is single-writer per namespace (by design); multi-instance
  writes to the same namespace are not coordinated.
- Semantic scoring is lexical (term anchoring), not embedding-based; the
  Berserker's forge embedding is available if a character ever needs it.
- The `LLMRP.html` showcase page predates 1.1.0 and does not yet list the
  new capabilities.

---
