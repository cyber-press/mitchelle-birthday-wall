// Mitchelle Graduation Messages API. Shared wishes in D1.
function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

async function ensureTable(db) {
  await db.prepare(
    `CREATE TABLE IF NOT EXISTS wishes (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL,
      created_at INTEGER NOT NULL
    )`
  ).run();
}

export async function onRequest(context) {
  const { request, env } = context;
  if (!env.DB) return json({ error: "Database not bound" }, 503);
  await ensureTable(env.DB);

  if (request.method === "GET") {
    const { results } = await env.DB.prepare(
      "SELECT id, name, message, created_at FROM wishes ORDER BY created_at DESC LIMIT 200"
    ).all();
    return json({ wishes: results || [] });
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
    const clean = (v, max) => String(v || "").trim().slice(0, max).replace(/[\u0000-\u001f\u007f]/g, "");
    const name = clean(body.name, 60);
    const message = clean(body.message, 500);
    if (!message) return json({ error: "Write a congratulation message first" }, 400);
    const id = crypto.randomUUID();
    const created = Date.now();
    await env.DB.prepare(
      "INSERT INTO wishes (id, name, message, created_at) VALUES (?, ?, ?, ?)"
    ).bind(id, name, message, created).run();
    return json({ wish: { id, name, message, created_at: created } }, 201);
  }

  return json({ error: "Method not allowed" }, 405);
}
