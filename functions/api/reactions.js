// Reactions API for Mitchelle's Graduation Wall. Likes + emoji, no login.
// One reaction per visitor per post, enforced by a random visitor id the
// browser keeps in localStorage. Counts are shared for everyone.
const EMOJIS = ["👍🏾", "❤️", "🥰", "😂", "😮", "🥲", "🎉", "👎🏾"];

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

async function ensureTable(db) {
  await db.prepare(
    `CREATE TABLE IF NOT EXISTS reactions (
      post_id TEXT NOT NULL,
      visitor_id TEXT NOT NULL,
      emoji TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (post_id, visitor_id)
    )`
  ).run();
}

async function counts(db) {
  const { results } = await db.prepare(
    "SELECT post_id, emoji, COUNT(*) AS n FROM reactions GROUP BY post_id, emoji"
  ).all();
  const out = {};
  for (const r of results || []) {
    if (!out[r.post_id]) out[r.post_id] = {};
    out[r.post_id][r.emoji] = r.n;
  }
  return out;
}

export async function onRequest(context) {
  const { request, env } = context;
  if (!env.DB) return json({ error: "Database not bound" }, 503);
  await ensureTable(env.DB);

  if (request.method === "GET") {
    return json({ reactions: await counts(env.DB) });
  }

  if (request.method === "POST") {
    const origin = request.headers.get("Origin");
    if (origin && new URL(origin).host !== new URL(request.url).host) {
      return json({ error: "Cross-origin writes not allowed" }, 403);
    }
    if (!(request.headers.get("Content-Type") || "").includes("application/json")) {
      return json({ error: "JSON required" }, 415);
    }
    let body;
    try { body = await request.json(); } catch { return json({ error: "Bad JSON" }, 400); }
    const postId = String(body.post_id || "").trim().slice(0, 80);
    const visitorId = String(body.visitor_id || "").trim().slice(0, 80);
    const emoji = String(body.emoji || "");
    if (!postId || !visitorId) return json({ error: "Missing post or visitor" }, 400);
    if (emoji && !EMOJIS.includes(emoji)) return json({ error: "Unknown reaction" }, 400);

    const existing = await env.DB.prepare(
      "SELECT emoji FROM reactions WHERE post_id = ? AND visitor_id = ?"
    ).bind(postId, visitorId).first();

    let mine = null;
    if (!emoji || (existing && existing.emoji === emoji)) {
      // Tap same reaction again (or clear) removes it.
      await env.DB.prepare(
        "DELETE FROM reactions WHERE post_id = ? AND visitor_id = ?"
      ).bind(postId, visitorId).run();
    } else {
      await env.DB.prepare(
        `INSERT INTO reactions (post_id, visitor_id, emoji, created_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(post_id, visitor_id) DO UPDATE SET emoji = excluded.emoji, created_at = excluded.created_at`
      ).bind(postId, visitorId, emoji, Date.now()).run();
      mine = emoji;
    }
    return json({ ok: true, mine, reactions: await counts(env.DB) });
  }

  return json({ error: "Method not allowed" }, 405);
}
