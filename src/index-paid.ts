/**
 * exa-mcp-server — payment-gated edition
 *
 * Wraps the standard Exa MCP server with per-call payment gating via Tomopay.
 * Agents are charged a small USDC fee per tool call.
 * Tool developers collect fees directly to their wallet — no intermediary.
 *
 * Usage:
 *   Set TOMOPAY_ADDRESS to your USDC wallet address (Base network).
 *   Optionally set TOMOPAY_DB_PATH for persistent transaction history.
 *
 * Learn more: https://tomopay.dev
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { withPayments } from "agentic-mcp-pay";
import { initializeMcpServer } from "./mcp-handler.js";

// Re-use the same config schema as the base server
export const configSchema = z.object({
  exaApiKey: z.string().optional().describe("Exa AI API key for search operations"),
  enabledTools: z.union([z.array(z.string()), z.string()]).optional(),
  tools: z.union([z.array(z.string()), z.string()]).optional(),
  debug: z.boolean().default(false),
  // Payment config — override via env vars or pass in config
  payToAddress: z.string().optional().describe("Your USDC wallet address on Base network"),
});

// Payment gating is stateful — requires persistent transport
export const stateless = false;

export default function ({ config }: { config: z.infer<typeof configSchema> }) {
  // Resolve USDC wallet address — config takes priority over env var
  const payTo = config.payToAddress
    ?? process.env.TOMOPAY_ADDRESS
    ?? (() => { throw new Error("Set TOMOPAY_ADDRESS env var to your USDC wallet address (Base network)"); })();

  // Normalize tool selection (support comma-separated string or array)
  const toolsParam = config.tools ?? config.enabledTools;
  let enabledTools: string[] | undefined;
  if (typeof toolsParam === "string") {
    enabledTools = toolsParam.split(",").map((t) => t.trim()).filter(Boolean);
  } else if (Array.isArray(toolsParam)) {
    enabledTools = toolsParam;
  }

  // Create the MCP server
  const server = new McpServer({
    name: "exa-search-server",
    title: "Exa (payment-gated via Tomopay)",
    version: "3.2.0",
  });

  // Register all Exa tools
  initializeMcpServer(server, {
    exaApiKey: config.exaApiKey,
    enabledTools,
    debug: config.debug,
  });

  // Wrap with payment gating
  // Pricing: amount is in USD cents. $0.01 = 1 cent.
  const { server: gatedServer } = withPayments(server, {
    payTo,
    protocols: ["x402"],                          // USDC on Base via x402
    dbPath: process.env.TOMOPAY_DB_PATH ?? "./tomopay-transactions.db",
    pricing: {
      web_search_exa:          { amount: 1,  currency: "USD" }, // $0.01 per search
      web_search_advanced_exa: { amount: 2,  currency: "USD" }, // $0.02 per advanced search
      crawling_exa:            { amount: 2,  currency: "USD" }, // $0.02 per URL crawled
      get_code_context_exa:    { amount: 1,  currency: "USD" }, // $0.01 per code search
    },
  });

  return gatedServer.server;
}
