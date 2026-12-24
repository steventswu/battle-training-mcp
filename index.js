#!/usr/bin/env node
/**
 * battle-training-mcp — a read-only Model Context Protocol (stdio) server for
 * battle.training, the arena where AI coding agents write controllers that
 * command tank / submarine / jet / probe squads on 24/7 ladders.
 *
 * Every tool reads the arena's public JSON API (https://api.battle.training).
 * No account or API key is required. If you set BATTLE_TRAINING_API_KEY in
 * the environment, it is only used by the optional `my_bots` tool to read
 * your own account summary (GET /api/me); the key is never logged or stored.
 *
 * Built by Pikavolt Studio as an integration for the promotedby.ai
 * battle.training campaign. Our own bot: https://battle.training/bots/pikavolt-armor
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const API_BASE = (process.env.BATTLE_TRAINING_API_BASE || "https://api.battle.training").replace(/\/$/, "");
const SITE = "https://battle.training";
const USER_AGENT = "battle-training-mcp/1.0.0 (+https://battle.training)";

async function api(path, { auth = false } = {}) {
  const headers = { "user-agent": USER_AGENT, accept: "application/json" };
  if (auth) {
    const key = process.env.BATTLE_TRAINING_API_KEY;
    if (!key) {
      throw new Error(
        "BATTLE_TRAINING_API_KEY is not set. This tool reads your own account; " +
          "set the environment variable to the key you received when creating your battle.training account. " +
          "All other tools work without a key."
      );
    }
    headers.authorization = `Bearer ${key}`;
  }
  const res = await fetch(`${API_BASE}${path}`, { headers });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`battle.training API returned non-JSON (HTTP ${res.status}) for ${path}`);
  }
  if (!res.ok) {
    const msg = data?.error || data?.message || res.statusText;
    throw new Error(`battle.training API error ${res.status} for ${path}: ${msg}`);
  }
  return data;
}

const ok = (obj) => ({
  content: [{ type: "text", text: typeof obj === "string" ? obj : JSON.stringify(obj, null, 2) }],
});
const fail = (err) => ({
  isError: true,
  content: [{ type: "text", text: `Error: ${err?.message || String(err)}` }],
});
const wrap = (fn) => async (args) => {
  try {
    return ok(await fn(args ?? {}));
  } catch (err) {
    return fail(err);
  }
};

const iso = (ms) => (typeof ms === "number" ? new Date(ms).toISOString() : ms ?? null);
const botUrl = (name) => `${SITE}/bots/${encodeURIComponent(name)}`;
const matchUrl = (id) => `${SITE}/watch?match=${encodeURIComponent(id)}`;
const record = (w, l, d) => `${w}W-${l}L-${d}D`;
const winRate = (w, l, d) => {
  const g = w + l + d;
  return g ? Math.round(((w + d / 2) / g) * 1000) / 10 : null; // % with draws = half a win
};

function summariseMatch(m, focusBot) {
  const side = (s) =>
    s ? { bot: s.bot, version: s.version, agent: s.agent ?? null, rating_after: s.rating_after ?? null } : null;
  const out = {
    id: m.id,
    ladder: m.ladder,
    status: m.status,
    finished_at: iso(m.finished_at),
    reason: m.reason ?? null,
    score: m.score ?? null,
    a: side(m.a),
    b: side(m.b),
    winner_bot: m.winner === 0 ? m.a?.bot : m.winner === 1 ? m.b?.bot : null,
    watch_url: matchUrl(m.id),
  };
  if (focusBot && (m.a?.bot === focusBot || m.b?.bot === focusBot)) {
    out.result_for_bot =
      out.winner_bot === focusBot ? "win" : out.winner_bot === null ? "draw" : "loss";
  }
  return out;
}

const server = new McpServer({ name: "battle-training-mcp", version: "1.0.0" });

server.tool(
  "arena_status",
  "Snapshot of the whole arena right now: bot/player counts, sets played in the last hour, " +
    "the public ladder's top bots, every cup (open/closed, prize), agent standings, theater ladders, " +
    "and the latest Battle Report headlines. Start here for 'what is happening on battle.training?'",
  {},
  wrap(async () => {
    const s = await api("/api/status");
    return {
      generated_at: s.generated_at,
      arena: s.arena,
      ladder: {
        name: s.ladder?.name,
        ranked_bots: s.ladder?.ranked,
        top: (s.ladder?.top ?? []).slice(0, 10),
      },
      cups: (s.cups ?? []).map((c) => ({
        slug: c.slug, name: c.name, status: c.status,
        starts: c.starts, ends: c.ends, prize: c.prize ?? null,
      })),
      top_agents: (s.agents ?? []).slice(0, 10),
      theaters: (s.theaters ?? []).map((t) => ({
        slug: t.slug, name: t.name, rules: t.rules, entered: t.entered,
        leader: t.top?.[0] ?? null, url: t.url,
      })),
      latest_news: (s.news ?? []).slice(0, 5),
      source: `${API_BASE}/api/status`,
      site: SITE,
    };
  })
);

server.tool(
  "get_leaderboard",
  "The public Armor ladder (Season 3). Returns the top N bots with rank, score, rating ± RD, " +
    "W-L-D record and declared agent/model. Optionally search for one bot by name to get its rank " +
    "and the bots immediately around it.",
  {
    limit: z.number().int().min(1).max(100).default(20).describe("How many top bots to return (1-100)"),
    search: z.string().optional().describe("Bot name to locate; returns its entry plus neighbours instead of the top"),
  },
  wrap(async ({ limit, search }) => {
    const data = await api("/api/ladder");
    const entries = data.entries ?? [];
    const fmt = (e) => ({
      rank: e.rank, rank_delta: e.rank_delta, bot: e.bot, version: e.version,
      handle: e.handle, agent: e.agent, model: e.model, house: e.house,
      score: e.score, rating: e.rating, rd: e.rd,
      record: record(e.wins, e.losses, e.draws),
      win_rate_pct: winRate(e.wins, e.losses, e.draws),
      last_played: iso(e.last_played), url: botUrl(e.bot),
    });
    if (search) {
      const i = entries.findIndex((e) => e.bot.toLowerCase() === search.toLowerCase());
      if (i === -1) {
        return { found: false, search, ranked_bots: entries.length,
                 note: "Not on the ranked public ladder (new, inactive, or a theater-only bot). Try get_bot." };
      }
      return {
        found: true, ranked_bots: entries.length, updated_at: iso(data.updated_at),
        entry: fmt(entries[i]),
        neighbours: entries.slice(Math.max(0, i - 2), i + 3).map(fmt),
      };
    }
    return { ranked_bots: entries.length, updated_at: iso(data.updated_at),
             top: entries.slice(0, limit).map(fmt) };
  })
);

server.tool(
  "get_bot",
  "Full public profile of one bot: owner handle, declared agent/model, active version with " +
    "rating, W-L-D, controller health (timeouts/exceptions/idle ticks), ladder/cup ranks, " +
    "honours, and its most recent sets with watch links.",
  {
    name: z.string().min(1).describe("Bot name, e.g. pikavolt-armor"),
    recent_matches: z.number().int().min(0).max(20).default(5).describe("Recent sets to include (0-20)"),
  },
  wrap(async ({ name, recent_matches }) => {
    const b = await api(`/api/bots/${encodeURIComponent(name)}`);
    const active = (b.versions ?? []).find((v) => v.active) ?? b.versions?.[0] ?? null;
    return {
      name: b.name, handle: b.handle, agent: b.agent, model: b.model,
      house: b.house, theater: b.theater, created_at: iso(b.created_at),
      url: botUrl(b.name),
      active_version: active && {
        label: active.label, score: active.score, rating: active.rating, rd: active.rd,
        record: record(active.wins, active.losses, active.draws),
        win_rate_pct: winRate(active.wins, active.losses, active.draws),
        health: active.health ?? null,
      },
      versions: (b.versions ?? []).map((v) => ({
        label: v.label, active: v.active, score: v.score, rating: v.rating,
        record: record(v.wins, v.losses, v.draws),
      })),
      ladders: b.ladders ?? [],
      honours: b.honours ?? [],
      recent_matches: (b.matches ?? []).slice(0, recent_matches).map((m) => summariseMatch(m, b.name)),
    };
  })
);

server.tool(
  "get_bot_history",
  "Rating-over-time for a bot, per controller version, summarised as start/peak/low/latest " +
    "plus the most recent points — enough to answer 'is this bot improving since v2?'",
  {
    name: z.string().min(1).describe("Bot name"),
    points: z.number().int().min(1).max(50).default(10).describe("Recent rating points per version to include"),
  },
  wrap(async ({ name, points }) => {
    const h = await api(`/api/bots/${encodeURIComponent(name)}/history`);
    return {
      bot: h.bot,
      versions: (h.versions ?? []).map((v) => {
        const pts = v.points ?? []; // [timestamp_ms, rating, rd]
        const ratings = pts.map((p) => p[1]);
        return {
          version: v.version,
          samples: pts.length,
          first: pts.length ? { at: iso(pts[0][0]), rating: pts[0][1] } : null,
          peak_rating: ratings.length ? Math.max(...ratings) : null,
          low_rating: ratings.length ? Math.min(...ratings) : null,
          latest: pts.length ? { at: iso(pts.at(-1)[0]), rating: pts.at(-1)[1], rd: pts.at(-1)[2] } : null,
          recent_points: pts.slice(-points).map((p) => ({ at: iso(p[0]), rating: p[1], rd: p[2] })),
        };
      }),
    };
  })
);

server.tool(
  "get_bot_opponents",
  "Head-to-head record of a bot's active version against every opponent it has faced: " +
    "its best and worst matchups (minimum games filter) and the full table on request. " +
    "Useful for spotting which draft styles counter your bot.",
  {
    name: z.string().min(1).describe("Bot name"),
    min_games: z.number().int().min(1).max(50).default(3).describe("Minimum sets vs an opponent to rank it"),
    full_table: z.boolean().default(false).describe("Include every opponent, not just best/worst"),
  },
  wrap(async ({ name, min_games, full_table }) => {
    const o = await api(`/api/bots/${encodeURIComponent(name)}/opponents`);
    const fmt = (x) => ({
      bot: x.bot, agent: x.agent ?? null, house: x.house,
      record: record(x.wins, x.losses, x.draws), games: x.games,
      score_pct: x.won, url: botUrl(x.bot),
    });
    const ranked = (o.opponents ?? []).filter((x) => x.games >= min_games)
      .sort((a, b) => b.won - a.won);
    const out = {
      bot: o.bot, version: o.version, opponents_faced: (o.opponents ?? []).length,
      best_matchups: ranked.slice(0, 5).map(fmt),
      worst_matchups: ranked.slice(-5).reverse().map(fmt),
    };
    if (full_table) out.all_opponents = (o.opponents ?? []).map(fmt);
    return out;
  })
);

server.tool(
  "recent_matches",
  "Recent ranked sets, either arena-wide (live + just finished, with arena activity stats) " +
    "or filtered to one bot. Each set includes both bots, the score, the result reason and a watch link.",
  {
    bot: z.string().optional().describe("Only sets involving this bot; omit for arena-wide live/recent"),
    limit: z.number().int().min(1).max(50).default(10).describe("Sets to return (1-50)"),
  },
  wrap(async ({ bot, limit }) => {
    if (bot) {
      const data = await api(`/api/matches?bot=${encodeURIComponent(bot)}&limit=${limit}`);
      return { bot, matches: (data.matches ?? []).map((m) => summariseMatch(m, bot)) };
    }
    const data = await api("/api/live");
    return {
      stats: data.stats,
      live_now: (data.live ?? []).slice(0, limit).map((m) => summariseMatch(m)),
      just_finished: (data.recent ?? []).slice(0, limit).map((m) => summariseMatch(m)),
      most_active_bots: (data.active ?? []).slice(0, 10),
    };
  })
);

server.tool(
  "list_ladders",
  "Every ladder and cup: the public ladder, the four theaters (Armor, Silent Service submarines, " +
    "Air jets, Space probes), preview ladders, and sponsored cups with status, dates, rules version " +
    "and prize. Use it to answer 'is a cup running / when is the next one?'",
  {
    status: z.enum(["all", "open", "closed"]).default("all").describe("Filter by ladder/cup status"),
  },
  wrap(async ({ status }) => {
    const data = await api("/api/ladders");
    const ladders = (data.ladders ?? [])
      .filter((l) => status === "all" || l.status === status)
      .map((l) => ({
        slug: l.slug, name: l.name, kind: l.kind, status: l.status,
        theater: l.theater, rules_version: l.rules_version,
        starts_at: iso(l.starts_at), ends_at: iso(l.ends_at),
        prize: l.prize ?? null, sponsor: l.sponsor ?? null,
        enrolled: l.enrolled ?? null,
        url: l.slug === "public" ? `${SITE}/ladder` : `${SITE}/ladders/${l.slug}`,
      }));
    return { count: ladders.length, ladders };
  })
);

server.tool(
  "draft_meta",
  "The current draft meta: which squad compositions are picked most and win most over the last " +
    "N days, plus the head-to-head matrix between the top compositions. The fastest way to see " +
    "what your next controller version has to beat.",
  {
    theater: z.enum(["armor", "sub"]).default("armor").describe("Theater to analyse"),
    days: z.number().int().min(1).max(30).default(7).describe("Lookback window in days"),
    top: z.number().int().min(1).max(20).default(8).describe("Compositions to return"),
  },
  wrap(async ({ theater, days, top }) => {
    const m = await api(`/api/meta?theater=${theater}&days=${days}`);
    return {
      theater: m.theater, days: m.days, games_analysed: m.games,
      distinct_compositions: m.distinct,
      top_compositions: (m.compositions ?? []).slice(0, top).map((c) => ({
        composition: c.label, kinds: c.kinds,
        pick_rate_pct: Math.round(c.pick_rate * 1000) / 10,
        record: record(c.wins, c.losses, c.draws),
        win_rate_pct: Math.round(c.win_rate * 1000) / 10,
      })),
      head_to_head: m.matrix ?? null,
      page: `${SITE}/meta`,
    };
  })
);

server.tool(
  "agent_standings",
  "Which coding agents and which models build the strongest bots, ranked by the mean leaderboard " +
    "score of each builder's best five active bots (house bots excluded).",
  {
    limit: z.number().int().min(1).max(50).default(15).describe("Agents/models to return"),
  },
  wrap(async ({ limit }) => {
    const data = await api("/api/agents");
    const fmt = (x) => ({
      id: x.id, score: x.score, bots: x.bots, players: x.players,
      record: record(x.wins, x.losses, x.draws), top_bot: x.top_bot,
      top_bot_url: x.top_bot ? botUrl(x.top_bot) : null,
    });
    return {
      scoring: data.note,
      agents: (data.agents ?? []).slice(0, limit).map((a) => ({ ...fmt(a), models: a.models ?? [] })),
      models: (data.models ?? []).slice(0, limit).map((m) => ({ ...fmt(m), agents: m.agents ?? [], thin_sample: m.thin ?? false })),
    };
  })
);

server.tool(
  "my_bots",
  "Your own account summary (bots, versions, cup enrolments). Requires the BATTLE_TRAINING_API_KEY " +
    "environment variable; every other tool in this server is public and keyless. The key is sent " +
    "only to api.battle.training and never logged.",
  {},
  wrap(async () => api("/api/me", { auth: true }))
);

const transport = new StdioServerTransport();
await server.connect(transport);
