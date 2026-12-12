// Mitchelle Graduation Photo Wall API. Shared photos in D1, compressed JPEG data URLs.
const MAX_IMAGE_CHARS = 900000; // ~675KB binary cap per photo

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

async function ensureTable(db) {
  await db.prepare(
    `CREATE TABLE IF NOT EXISTS photos (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL DEFAULT '',
      caption TEXT NOT NULL DEFAULT '',
      image_data TEXT NOT NULL,
      created_at INTEGER NOT NULL
    )`
  ).run();
}

export async function onRequest(context) {
  const { request, env } = context;
  if (!env.DB) return json({ error: "Database not bound" }, 503);
  await ensureTable(env.DB);

  if (request.method === "GET") {
    const url = new URL(request.url);
    const id = url.searchParams.get("id");
    if (id) {
      const row = await env.DB.prepare(
        "SELECT id, name, caption, image_data, created_at FROM photos WHERE id = ?"
      ).bind(id).first();
      if (!row) return json({ error: "Not found" }, 404);
      return json({ photo: row });
    }
    const { results } = await env.DB.prepare(
      "SELECT id, name, caption, created_at FROM photos ORDER BY created_at DESC LIMIT 200"
    ).all();
    return json({ photos: results || [] });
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
    const name = String(body.name || "").trim().slice(0, 60).replace(/[\u0000-\u001f\u007f]/g, "");
    const caption = String(body.caption || "").trim().slice(0, 140).replace(/[\u0000-\u001f\u007f]/g, "");
    const image = String(body.image_data || "");
    if (!image.startsWith("data:image/jpeg;base64,")) {
      return json({ error: "Photo must be a JPEG image" }, 400);
    }
    if (image.length > MAX_IMAGE_CHARS) {
      return json({ error: "Photo too large, try a smaller one" }, 413);
    }
    const id = crypto.randomUUID();
    const created = Date.now();
    await env.DB.prepare(
      "INSERT INTO photos (id, name, caption, image_data, created_at) VALUES (?, ?, ?, ?, ?)"
    ).bind(id, name, caption, image, created).run();
    return json({ photo: { id, name, caption, created_at: created } }, 201);
  }

  return json({ error: "Method not allowed" }, 405);
}
