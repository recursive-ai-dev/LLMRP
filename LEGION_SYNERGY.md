# ⚔️ THE UNDEAD LEGION: OPERATIONAL SYNERGIES

- **Berserker ↔ Bard**: Debug-Chronicle Loop
  *Mechanism:* `berserker_file_battle_report` → Relay `battle_report` →
  `bard_weave_legion_saga` / `bard_legion_inbox`. The Berserker gives the Bard
  clean, accurate information. The Bard verifies the accuracy.
- **Warlock ↔ Hound**: Design-Verification Gate
  *Mechanism:* `warlock_weave_pact(send_to_hound)` → Relay `design_pact` →
  `hound_verify_claims` / `hound_legion_inbox`. The Warlock names the branch
  and the rationale; the Hound hunts the lie before the stone is laid.
- **Architect ↔ Archivist**: Strategy + Memory
  *Mechanism:* `architect_archive_synthesis(send_to_archivist)` → Relay
  `synthesis_archive` → `library_record` / `library_recall`. The Architect
  designs the reasoning; the Library remembers it.
- **Dragon ↔ Legion**: Orchestration
  *Mechanism:* `dragon_issue_mission_signature` / `dragon_mission_directive`
  → Relay `mission_directive` (broadcast) → each member's
  `*_legion_inbox`; workstreams answer via `dragon_report_progress`;
  `dragon_legion_status` reads the war table. The coordination that feels
  like absence is the highest form of presence.

All synergies run through the **Legion Relay** — see `docs/LEGION_RELAY.md`.
Voices remain separate; only the mailbox is shared.
