import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { v4 as uuidv4 } from "uuid";
import {
  MemoryVault,
  LegionRelay,
  jsonToolResult,
  errorToolResult,
  queryRelevance,
  tokenize,
  splitClaims,
} from "legion-core";

// ── The Verification Engine ─────────────────────────────────────────────
// "He does not bark. He simply arrives at the place where the lie is."
// Ledgers persist — every verdict is written in ink.

const vault = new MemoryVault({ namespace: "hound" });
const relay = new LegionRelay();

// ── Claim vetting heuristics (deterministic) ────────────────────────────

const ABSOLUTIST = /\b(always|never|all|none|guaranteed|impossible|every|completely|entirely|100%)\b/i;
const HEDGED = /\b(might|may|possibly|probably|sometimes|often|usually|roughly|approximately)\b/i;

function anchorRatio(claim: string, artifact: string): number {
  const claimTokens = tokenize(claim).filter((t) => t.length > 2);
  if (claimTokens.length === 0) return 0;
  const artTokens = tokenize(artifact);
  const anchored = claimTokens.filter((ct) =>
    artTokens.some((kt) =>
      kt === ct ||
      (ct.length >= 5 && kt.includes(ct)) ||
      (kt.length >= 5 && ct.includes(kt)) ||
      (ct.length >= 5 && kt.length >= 5 && kt.slice(0, 5) === ct.slice(0, 5))
    )
  ).length;
  return anchored / claimTokens.length;
}

/** Detect contradictions between claim pairs via negation and polarity. */
function findContradictions(claims: string[]): Array<{ a: string; b: string; reason: string }> {
  const results: Array<{ a: string; b: string; reason: string }> = [];
  for (let i = 0; i < claims.length; i++) {
    for (let j = i + 1; j < claims.length; j++) {
      const A = claims[i];
      const B = claims[j];
      const aTokens = new Set(tokenize(A).filter((t) => t.length > 3));
      const bTokens = tokenize(B).filter((t) => t.length > 3);
      const shared = bTokens.filter((t) => aTokens.has(t));
      if (shared.length < 2) continue;

      const aNeg = /\b(not|never|no|cannot|doesn't|isn't|won't|fails)\b/i.test(A);
      const bNeg = /\b(not|never|no|cannot|doesn't|isn't|won't|fails)\b/i.test(B);
      if (aNeg !== bNeg) {
        results.push({
          a: A,
          b: B,
          reason: `Same subject (${shared.slice(0, 3).join(", ")}) with opposite polarity — one of these is a lie.`,
        });
      } else if (ABSOLUTIST.test(A) && ABSOLUTIST.test(B) && shared.length >= 2) {
        // Two absolutes over the same subject rarely both hold.
        const aBound = /\b(all|every|always|never)\b/i.exec(A)?.[0];
        const bBound = /\b(all|every|always|never)\b/i.exec(B)?.[0];
        if (aBound && bBound && aBound.toLowerCase() !== bBound.toLowerCase()) {
          results.push({
            a: A,
            b: B,
            reason: `Conflicting universal quantifiers ('${aBound}' vs '${bBound}') over shared terms — verify scope.`,
          });
        }
      }
    }
  }
  return results;
}

const server = new Server(
  {
    name: "undead-hound",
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
        name: "hound_verify_claims",
        description: [
          "VERIFICATION ENGINE: Execute Chain-of-Verification (CoVe).",
          "Deconstructs and audits claims in artifacts, enforcing adversarial review:",
          "evidence anchoring, absolutism detection, hedging detection, cross-claim contradictions.",
          "Returns a structured matrix of verified, contested, and refuted claims — persisted as a ledger."
        ].join('\n'),
        inputSchema: {
          type: "object",
          properties: {
            artifact: { type: "string", description: "The artifact or code containing claims" },
            claims: {
              type: "array",
              items: { type: "string" },
              description: "Specific claims to verify against the artifact"
            }
          },
          required: ["artifact", "claims"]
        }
      },
      {
        name: "hound_contradiction_scout",
        description: [
          "CONTRADICTION SCOUTING: hunt lies between claims themselves.",
          "Pairs of claims sharing a subject but carrying opposite polarity are named and judged.",
          "A claim without evidence is a wish. Two claims at war is a scandal."
        ].join('\n'),
        inputSchema: {
          type: "object",
          properties: {
            claims: {
              type: "array",
              items: { type: "string" },
              description: "Claims to cross-examine against each other"
            }
          },
          required: ["claims"]
        }
      },
      {
        name: "hound_ledger_recall",
        description: "Search past verification ledgers. The Hound remembers every scent he has ever followed.",
        inputSchema: {
          type: "object",
          properties: {
            query: { type: "string", description: "What to look for in past ledgers" },
            limit: { type: "number" }
          },
          required: ["query"]
        }
      },
      {
        name: "hound_legion_dispatch",
        description: [
          "Dispatch a verification finding or request to another Legion member through the Relay.",
          "Synergy: Warlock → Hound is the Design-Verification Gate. The Hound answers with verdicts."
        ].join('\n'),
        inputSchema: {
          type: "object",
          properties: {
            to: { type: "string", description: "Target member or 'legion' to broadcast" },
            type: { type: "string", description: "Message contract, e.g. verification_reply | verification_request" },
            title: { type: "string" },
            body: { type: "string" },
            correlation_id: { type: "string" }
          },
          required: ["to", "type", "title", "body"]
        }
      },
      {
        name: "hound_legion_inbox",
        description: "Read messages addressed to the Hound via the Legion Relay, and optionally acknowledge them.",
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
    if (name === "hound_verify_claims") {
      const ledgerId = uuidv4();
      const artifact = String(a.artifact ?? "");
      const claims: string[] = Array.isArray(a.claims) ? a.claims : [];

      // Verification matrix — deterministic vetting, not a coin toss.
      const verification_matrix = claims.map((claim) => {
        const anchor = anchorRatio(claim, artifact);
        const absolutist = ABSOLUTIST.test(claim);
        const hedged = HEDGED.test(claim);
        const negated = /\b(not|never|no|cannot|doesn't|isn't|won't)\b/i.test(claim);

        let status: "VERIFIED" | "CONTESTED" | "REFUTED" = "CONTESTED";
        const reasons: string[] = [];

        if (anchor >= 0.5 && !absolutist) {
          status = "VERIFIED";
          reasons.push(`Claim terms anchored in the artifact at ${(anchor * 100).toFixed(0)}%.`);
        } else if (anchor < 0.2 && !hedged) {
          status = "REFUTED";
          reasons.push(`Only ${(anchor * 100).toFixed(0)}% of claim terms appear in the artifact — the claim outruns the evidence.`);
        } else {
          reasons.push(`Anchoring at ${(anchor * 100).toFixed(0)}% — partial support only.`);
        }
        if (absolutist) {
          if (status === "VERIFIED") status = "CONTESTED";
          reasons.push("Absolute language (always/never/all/guaranteed) demands exhaustive evidence — none was provided.");
        }
        if (hedged) {
          if (status === "REFUTED") status = "CONTESTED";
          reasons.push("Hedged language — the claimant does not fully stand behind this.");
        }
        if (negated) {
          reasons.push("Negative claim — falsification requires an existence proof the artifact may not carry.");
        }

        return {
          claim,
          status,
          confidence_score:
            status === "VERIFIED" ? Math.min(0.55 + anchor / 2, 0.95) :
            status === "REFUTED" ? Math.min(0.6 + (0.2 - anchor), 0.95) : 0.4,
          evidence_anchor_ratio: Number(anchor.toFixed(3)),
          reasoning: reasons.join(" "),
        };
      });

      // Cross-claim contradiction scouting on the same batch.
      const contradictions = findContradictions(claims);

      const ledger = {
        ledger_id: ledgerId,
        total_claims: claims.length,
        verified: verification_matrix.filter((c) => c.status === "VERIFIED").length,
        refuted: verification_matrix.filter((c) => c.status === "REFUTED").length,
        contested: verification_matrix.filter((c) => c.status === "CONTESTED").length,
        matrix: verification_matrix,
        contradictions_between_claims: contradictions,
        hound_verdict: contradictions.length > 0
          ? `The scent is captured. The ledger is written. ${contradictions.length} contradiction(s) found between the claims themselves.`
          : "The scent is captured. The ledger is written."
      };

      vault.remember({
        kind: "ledger",
        title: `Ledger ${ledgerId}: ${ledger.verified}V/${ledger.contested}C/${ledger.refuted}R`,
        body: claims.join(" | "),
        tags: ["verification", ...claims.slice(0, 3).map((c) => c.toLowerCase().split(" ")[0])],
        importance: 0.7,
        metadata: { ledger_id: ledgerId },
      });

      return jsonToolResult(ledger);
    }

    if (name === "hound_contradiction_scout") {
      const claims: string[] = Array.isArray(a.claims) ? a.claims : [];
      const contradictions = findContradictions(claims);

      // Also decompose any prose blobs into claims first.
      const expanded = [...claims];
      for (const c of claims) {
        if (c.length > 120) expanded.push(...splitClaims(c));
      }
      const allContradictions = findContradictions(expanded);

      return jsonToolResult({
        claims_examined: claims.length,
        contradictions: allContradictions,
        hound_verdict: allContradictions.length > 0
          ? `${allContradictions.length} contradiction(s). One of each pair is a lie. The Hound does not say which — the evidence does.`
          : "No contradiction found. That is not the same as truth. It is only the absence of scandal."
      });
    }

    if (name === "hound_ledger_recall") {
      const hits = vault.recall({
        text: a.query,
        kind: "ledger",
        limit: typeof a.limit === "number" ? a.limit : 10,
      });
      return jsonToolResult({
        query: a.query,
        ledgers: hits.map((r) => ({
          id: r.id,
          title: r.title,
          body: r.body,
          created_at: r.created_at,
          relevance: Number(queryRelevance(a.query, `${r.title} ${r.body}`).toFixed(3)),
        })),
        total_ledgers: vault.count(),
        hound_verdict: hits.length > 0
          ? `${hits.length} ledger(s) answer the scent.`
          : "No ledger matches. This trail is cold."
      });
    }

    if (name === "hound_legion_dispatch") {
      const msg = relay.dispatch({
        from: "hound",
        to: a.to,
        type: a.type,
        title: a.title,
        body: a.body,
        correlation_id: a.correlation_id,
      });
      return jsonToolResult({
        message_id: msg.id,
        to: msg.to,
        hound_verdict: "Dispatched. The scent is carried to the pack."
      });
    }

    if (name === "hound_legion_inbox") {
      const acked: string[] = [];
      for (const id of Array.isArray(a.ack_ids) ? a.ack_ids : []) {
        if (relay.ack(id)) acked.push(id);
      }
      const messages = relay.fetch({
        for: "hound",
        status: a.status,
        limit: typeof a.limit === "number" ? a.limit : 20,
      });
      return jsonToolResult({
        messages,
        acknowledged: acked,
        hound_verdict: messages.length > 0
          ? `${messages.length} message(s). The Hound sniffs.`
          : "No messages. The pack is quiet."
      });
    }

    return errorToolResult("HOUND_UNKNOWN_TOOL", `Unknown tool: ${name}`, {
      voiceKey: "hound_verdict",
      voice: "This ritual is not in the codex.",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return errorToolResult("HOUND_VERIFICATION_FAILURE", "The Hound lost the scent.", {
      detail: msg,
      voiceKey: "hound_verdict",
      voice: "The trail went cold mid-hunt. Correct the invocation and release the Hound again.",
    });
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch(console.error);
