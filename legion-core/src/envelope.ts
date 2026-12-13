// ============================================================
// UNDEAD LEGION CORE — MCP RESPONSE ENVELOPES
// Shared conventions, character-specific voices.
// ============================================================

export interface ToolResult {
  // Index signature keeps the envelope assignable to MCP `CallToolResult`
  // across SDK versions (the SDK's inferred type carries one).
  [x: string]: unknown;
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
}

/** Wrap a payload as a successful MCP tool result. */
export function jsonToolResult(payload: unknown): ToolResult {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
}

/**
 * Wrap a failure in the Legion's error convention:
 * `{ error, message, detail?, <character>_voice }`.
 */
export function errorToolResult(
  code: string,
  message: string,
  opts: { detail?: string; voiceKey?: string; voice?: string } = {}
): ToolResult {
  const voiceKey = opts.voiceKey ?? "legion_voice";
  const payload: Record<string, unknown> = {
    error: code,
    message,
  };
  if (opts.detail !== undefined) payload.detail = opts.detail;
  payload[voiceKey] =
    opts.voice ??
    "The ritual failed before it could begin. Correct the invocation and return.";
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(payload, null, 2),
      },
    ],
    isError: true,
  };
}

/** Validate that required string fields are present in an arguments object. */
export function requireFields(
  args: Record<string, unknown>,
  fields: string[]
): string | null {
  const missing = fields.filter(
    (f) => typeof args[f] !== "string" || (args[f] as string).trim().length === 0
  );
  if (missing.length > 0) return missing.join(", ");
  return null;
}

/** Bound a string to a maximum length, appending an ellipsis when cut. */
export function boundText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return text.slice(0, maxChars - 1) + "…";
}
