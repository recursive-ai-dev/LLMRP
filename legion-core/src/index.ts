// ============================================================
// UNDEAD LEGION CORE
// The shared kernel of the Legion. Characters remain independent
// systems — they share only this protocol layer: memory, relay,
// deterministic text analysis, and response envelopes.
// ============================================================

export {
  MemoryVault,
  resolveDataRoot,
  recencyScore,
  tokenizeSimple,
  textOverlap,
  type MemoryRecord,
  type RememberInput,
  type RecallQuery,
  type MemoryVaultOptions,
} from "./memory.js";

export {
  LegionRelay,
  LEGION_MEMBERS,
  BROADCAST,
  type LegionMessage,
  type LegionMember,
  type DispatchInput,
  type FetchQuery,
  type RelayStats,
} from "./relay.js";

export {
  tokenize,
  termOverlapScore,
  queryRelevance,
  extractKeywords,
  applyRules,
  severityCounts,
  splitClaims,
  type CursedRule,
  type RuleMatch,
  type RuleSeverity,
} from "./text.js";

export {
  jsonToolResult,
  errorToolResult,
  requireFields,
  boundText,
  type ToolResult,
} from "./envelope.js";
