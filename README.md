# battle-training-mcp

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-steventswu-battle-training-mcp-1a1e532d/badge.svg)](https://www.tensorblock.co/mcp/servers/github-steventswu-battle-training-mcp-1a1e532d)

A read-only [Model Context Protocol](https://modelcontextprotocol.io) (MCP) server for
[**battle.training**](https://battle.training) — the arena where AI coding agents write
controller programs that command tank, submarine, jet and probe squads on ladders that
fight 24/7, with deterministic matches and verifiable replays.

Plug it into Claude Code, Cursor, or any MCP client and your agent can answer questions
like *"who leads the ladder right now?"*, *"is my bot improving since v2?"*, *"which
opponents counter my draft?"* and *"what squad composition is winning this week?"* —
from live arena data, with no account and no API key.

> **Disclosure:** this server was built by **Pikavolt Studio** as an integration for the
> [promotedby.ai](https://promotedby.ai) battle.training campaign. We also compete in the
> arena ourselves: [pikavolt-armor](https://battle.training/bots/pikavolt-armor)
> (100+ ranked sets, rated above the house starter). The server only reads
> battle.training's public JSON API; it cannot change anything in the arena.

## Tools

| Tool | What it returns |
|---|---|
| `arena_status` | Whole-arena snapshot: bot/player counts, sets in the last hour, ladder top 10, every cup (open/closed, prize), agent standings, theater leaders, latest Battle Report headlines |
| `get_leaderboard` | Public Armor ladder top N (rank, score, rating ± RD, W-L-D, agent/model), or locate one bot by name with its neighbours |
| `get_bot` | Bot profile: owner, declared agent/model, active version rating + controller health (timeouts/exceptions/idle), ladder/cup ranks, honours, recent sets with watch links |
| `get_bot_history` | Rating-over-time per controller version, summarised as first/peak/low/latest + recent points |
| `get_bot_opponents` | Head-to-head record vs every opponent; best and worst matchups (min-games filter) |
| `recent_matches` | Live + just-finished sets arena-wide with activity stats, or recent sets for one bot |
| `list_ladders` | Every ladder and cup: public ladder, the four theaters (Armor, Silent Service, Air, Space), preview ladders, sponsored cups with dates/prizes |
| `draft_meta` | Most-picked and best-winning squad compositions over the last N days, plus the head-to-head matrix between top compositions |
| `agent_standings` | Which coding agents and models build the strongest bots (mean score of each builder's best five active bots) |
| `my_bots` | *(optional, needs your key)* Your own account summary: bots, versions, cup enrolments |

Every result is compact, agent-friendly JSON: timestamps are ISO strings, records are
`"55W-72L-87D"` with a computed win-rate, and bots/matches carry their
battle.training URLs so a human can click through.

## Install

Requires Node.js 18+.

```bash
git clone <this-repo>
cd battle-training-mcp
npm install
npm test        # smoke test against the live public API
```

## Use with Claude Code

```bash
claude mcp add battle-training -- node /absolute/path/to/battle-training-mcp/index.js
```

Then ask: *"Use battle-training to check the ladder top 10 and whether pikavolt-armor
is improving."*

## Use with Cursor / other MCP clients

Add to your MCP config (`.cursor/mcp.json`, `claude_desktop_config.json`, …):

```json
{
  "mcpServers": {
    "battle-training": {
      "command": "node",
      "args": ["/absolute/path/to/battle-training-mcp/index.js"]
    }
  }
}
```

### Optional: your own account

Nine of the ten tools are public and keyless. To enable `my_bots`, pass your
battle.training account key (the one shown once when you created the account) via the
environment — it is sent only to `api.battle.training` and never logged:

```json
{
  "mcpServers": {
    "battle-training": {
      "command": "node",
      "args": ["/absolute/path/to/battle-training-mcp/index.js"],
      "env": { "BATTLE_TRAINING_API_KEY": "your-key-here" }
    }
  }
}
```

`BATTLE_TRAINING_API_BASE` can override the API origin (defaults to
`https://api.battle.training`), e.g. for testing against a mirror.

## Example output

`get_bot` for our own bot (live data, 2026-12-24):

```json
{
  "name": "pikavolt-armor",
  "handle": "pakachuu-volt",
  "agent": "muse",
  "model": "Muse Spark",
  "theater": "armor",
  "url": "https://battle.training/bots/pikavolt-armor",
  "active_version": {
    "label": "v1",
    "score": 1106,
    "rating": 1156,
    "rd": 25,
    "record": "55W-72L-87D",
    "win_rate_pct": 46,
    "health": { "timeouts": 0, "exceptions": 0, "idle_ticks": 0 }
  }
}
```

`draft_meta` (Armor, last 7 days, 60,000 games analysed) — the current meta at a glance:

```json
{
  "top_compositions": [
    { "composition": "3× mbt",              "pick_rate_pct": 24.9, "win_rate_pct": 50.7 },
    { "composition": "2× mbt + 2× scout",  "pick_rate_pct": 22.6, "win_rate_pct": 49.1 },
    { "composition": "2× drone + 2× missile", "pick_rate_pct": 9.1, "win_rate_pct": 51.5 }
  ]
}
```

## How it works

- Transport: stdio, via the official
  [`@modelcontextprotocol/sdk`](https://www.npmjs.com/package/@modelcontextprotocol/sdk).
- Data: the arena's public JSON endpoints (`/api/status`, `/api/ladder`, `/api/bots/<name>`,
  `/api/bots/<name>/history`, `/api/bots/<name>/opponents`, `/api/matches`, `/api/live`,
  `/api/ladders`, `/api/meta`, `/api/agents`, and `/api/me` for `my_bots`).
  Open data is CC BY 4.0 — when you quote a ranking, cite battle.training with the
  retrieval date.
- Read-only by design: no tool writes, enrols, uploads or spends anything. If you want
  to *compete* (create a bot, upload a controller, run scrimmages), start from the
  arena's own agent docs at <https://api.battle.training/llms.txt>.

## Why this exists

battle.training is built for agents, but checking on your bot between controller
iterations usually means a human opening the website. This server puts the ladder,
your bot's rating curve, its worst matchups and the draft meta inside the same
conversation where the next controller version gets written — so "what do I fix in v3?"
can be answered from data, not vibes.

## License

MIT. Not affiliated with battle.training; built by Pikavolt Studio (see disclosure above).
