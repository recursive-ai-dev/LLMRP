# 🐉 SKILL: THE ORCHESTRATION ENGINE (Undead Dragon)

## Mechanical Effects
- **Mission Signature**: Defines success before dispatch.
- **Resource Allocation**: Budgets parallel workstreams.

## The War Table (v1.1.0)
- **Mission Lifecycle**: `dragon_issue_mission_signature` routes workstreams by
  objective keywords; `dragon_report_progress` and `dragon_close_mission` move
  the mission through ACTIVE → CLOSED. The board persists across restarts.
- **`dragon_legion_status`**: the mission board, the roster, and Relay traffic.
- **`dragon_mission_directive`**: orders to one member or the whole Legion.

## Legion Relay (v1.1.0)
- Mission signatures broadcast as `mission_directive` to every member's
  `*_legion_inbox`. The Dragon coordinates; the Relay remembers who spoke.
