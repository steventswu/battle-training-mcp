// Smoke test: spawn the server over stdio with the official MCP client,
// list tools, and call several of them against the live public API.
// Usage: npm test   (requires network access to api.battle.training)
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

// Pass the parent environment through so proxy settings (HTTPS_PROXY etc.)
// reach the server process in sandboxed/CI networks.
const transport = new StdioClientTransport({
  command: "node",
  args: ["index.js"],
  env: { ...process.env },
});
const client = new Client({ name: "battle-training-mcp-smoke", version: "1.0.0" });
await client.connect(transport);

const { tools } = await client.listTools();
console.log(`tools/list -> ${tools.length} tools: ${tools.map((t) => t.name).join(", ")}`);

async function call(name, args) {
  const res = await client.callTool({ name, arguments: args });
  const text = res.content?.[0]?.text ?? "";
  console.log(`\n=== ${name} ${JSON.stringify(args)} ${res.isError ? "(ERROR)" : "(ok)"} ===`);
  console.log(text.slice(0, 1200));
  if (res.isError) process.exitCode = 1;
  return text;
}

await call("arena_status", {});
await call("get_leaderboard", { limit: 5 });
await call("get_leaderboard", { search: "pikavolt-armor" });
await call("get_bot", { name: "pikavolt-armor", recent_matches: 3 });
await call("get_bot_opponents", { name: "pikavolt-armor", min_games: 3 });
await call("draft_meta", { theater: "armor", days: 7, top: 5 });
await call("list_ladders", { status: "open" });

await client.close();
console.log("\nsmoke test done");
