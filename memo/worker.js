import { buildPushPayload } from "@block65/webcrypto-web-push";
import { valid, idOK } from "./public/model.js";
const json = (data, status = 200, headers = {}) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
const hash = async (s) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)),
    ),
    (n) => n.toString(16).padStart(2, "0"),
  ).join("");
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) {
      const asset = await env.ASSETS.fetch(req),
        res = new Response(asset.body, asset);
      res.headers.set(
        "Content-Security-Policy",
        "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'",
      );
      res.headers.set("X-Content-Type-Options", "nosniff");
      res.headers.set("Referrer-Policy", "no-referrer");
      return res;
    }
    if (
      req.method !== "POST" ||
      req.headers.get("Origin") !== url.origin ||
      req.headers.get("Content-Type")?.split(";")[0] !== "application/json"
    )
      return json({}, 403);
    return env.BOOK.get(env.BOOK.idFromName("personal")).fetch(req);
  },
};
export class Notebook {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.db = ctx.storage.sql;
    this.db
      .exec(`CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY, id TEXT UNIQUE, note TEXT, op TEXT);
      CREATE INDEX IF NOT EXISTS note_events ON events(note,seq);
      CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, expires INTEGER);
      CREATE TABLE IF NOT EXISTS devices(endpoint TEXT PRIMARY KEY, token TEXT, sub TEXT);
      CREATE TABLE IF NOT EXISTS device_start(endpoint TEXT PRIMARY KEY, since INTEGER);
      CREATE TABLE IF NOT EXISTS ongoing_push(endpoint TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS retries(endpoint TEXT PRIMARY KEY, after INTEGER);
      CREATE TABLE IF NOT EXISTS reminders(note TEXT PRIMARY KEY, at INTEGER, done INTEGER DEFAULT 0, deleted INTEGER DEFAULT 0, version TEXT);
      CREATE TABLE IF NOT EXISTS deliveries(note TEXT, version TEXT, endpoint TEXT, PRIMARY KEY(note,version,endpoint));
      CREATE TABLE IF NOT EXISTS attempts(ip TEXT PRIMARY KEY,count INTEGER, until INTEGER);`);
  }
  rows(sql, ...args) {
    return this.db.exec(sql, ...args).toArray();
  }
  async fetch(req) {
    const path = new URL(req.url).pathname;
    const raw = await req.text();
    if (raw.length > 800000) return json({}, 413);
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      return json({}, 400);
    }
    if (!data || typeof data !== "object") return json({}, 400);
    const now = Date.now();
    if (path === "/api/login") {
      const ip = await hash(req.headers.get("CF-Connecting-IP") || "local");
      this.db.exec("DELETE FROM attempts WHERE until<=?", now);
      if (this.rows("SELECT count FROM attempts WHERE ip=?", ip)[0]?.count >= 8)
        return json({}, 429);
      if (
        !this.env.MEMO_PASSWORD ||
        typeof data.password !== "string" ||
        (await hash(data.password)) !== (await hash(this.env.MEMO_PASSWORD))
      ) {
        this.db.exec(
          "INSERT INTO attempts VALUES(?,1,?) ON CONFLICT(ip) DO UPDATE SET count=count+1",
          ip,
          now + 900000,
        );
        return json({}, 401);
      }
      const secret = crypto.randomUUID() + crypto.randomUUID();
      this.db.exec(
        "INSERT INTO sessions VALUES(?,?)",
        await hash(secret),
        now + 30 * 86400000,
      );
      return json({ ok: true }, 200, {
        "Set-Cookie":
          "memo_session=" +
          secret +
          "; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=2592000",
      });
    }
    const token = await hash(
      (req.headers.get("Cookie") || "").match(
        /(?:^|;\s*)memo_session=([\w-]+)/,
      )?.[1] || "",
    );
    if (
      !this.rows(
        "SELECT token FROM sessions WHERE token=? AND expires>?",
        token,
        now,
      ).length
    )
      return json({}, 401);
    if (path === "/api/logout") {
      this.forgetDeviceForSession(data.endpoint,token,now);
      for (const d of this.rows(
        "SELECT endpoint FROM devices WHERE token=?",
        token,
      ))
        this.forget(d.endpoint);
      this.db.exec("DELETE FROM sessions WHERE token=?", token);
      return json({}, 200, {
        "Set-Cookie":
          "memo_session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0",
      });
    }
    if (path === "/api/push/off") {
      if (typeof data.endpoint !== "string") return json({}, 400);
      this.forgetDeviceForSession(data.endpoint,token,now);
      await this.plan();
      return json({ ok: true });
    }
    if (path === "/api/push") {
      const s = data.subscription;
      let url;
      try {
        url = new URL(s.endpoint);
      } catch {
        return json({}, 400);
      }
      if (
        url.protocol !== "https:" ||
        url.port ||
        url.username ||
        url.password ||
        !/^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|(?:[\w-]+\.)*push\.apple\.com|(?:[\w-]+\.)+notify\.windows\.com)$/.test(
          url.hostname,
        ) ||
        !s.keys?.auth ||
        !s.keys?.p256dh
      )
        return json({}, 400);
      this.db.exec(
        "INSERT OR IGNORE INTO device_start VALUES(?,?)",
        url.href,
        now,
      );
      this.db.exec("DELETE FROM retries WHERE endpoint=?", url.href);
      const previous =
        typeof data.previous === "string" &&
        data.previous !== url.href &&
        this.rows(
          "SELECT d.endpoint,o.endpoint AS ongoing FROM devices d LEFT JOIN ongoing_push o ON o.endpoint=d.endpoint WHERE d.endpoint=? AND d.token=?",
          data.previous,
          token,
        )[0];
      if (data.ongoing === true || previous?.ongoing)
        this.db.exec("INSERT OR IGNORE INTO ongoing_push VALUES(?)", url.href);
      this.db.exec(
        "INSERT OR REPLACE INTO devices VALUES(?,?,?)",
        url.href,
        token,
        JSON.stringify(s),
      );
      if (previous) this.forget(previous.endpoint);
      await this.plan();
      return json({ ok: true });
    }
    if (path !== "/api/sync") return json({}, 404);
    if (
      !Number.isSafeInteger(data.cursor) ||
      data.cursor < 0 ||
      !Array.isArray(data.ops) ||
      data.ops.length > 40
    )
      return json({}, 400);
    const invalid = data.ops.filter((o) => !valid(o));
    if (invalid.length)
      return json({ invalid: invalid.map((o) => o?.id) }, 400);
    this.ctx.storage.transactionSync(() => {
      for (const op of data.ops) {
        if (
          !this.rows(
            "INSERT OR IGNORE INTO events(id,note,op) VALUES(?,?,?) RETURNING seq",
            op.id,
            op.note,
            JSON.stringify(op),
          ).length
        )
          continue;
        if (op.field === "create")
          this.db.exec(
            "INSERT OR IGNORE INTO reminders(note,at) VALUES(?,0)",
            op.note,
          );
        if (op.field === "schedule")
          this.db.exec(
            "UPDATE reminders SET at=?,version=? WHERE note=?",
            op.value.at,
            op.id,
            op.note,
          );
        if (op.field === "state")
          this.db.exec(
            "UPDATE reminders SET done=? WHERE note=?",
            Number(op.value === "완료"),
            op.note,
          );
        if (op.field === "deleted")
          this.db.exec(
            "UPDATE reminders SET deleted=? WHERE note=?",
            Number(op.value),
            op.note,
          );
      }
    });
    if (data.ops.length) await this.plan();
    const batch = this.rows(
      "SELECT seq,op FROM events WHERE seq>? ORDER BY seq LIMIT 100",
      data.cursor,
    );
    return json({
      events: batch.map((r) => JSON.parse(r.op)),
      cursor: batch.at(-1)?.seq ?? data.cursor,
      more: batch.length === 100,
      key: this.env.PUSH_PUBLIC || "",
    });
  }
  forgetDeviceForSession(endpoint,token,now) {
    if(typeof endpoint!=="string")return;
    const owned=this.rows("SELECT d.endpoint FROM devices d JOIN sessions s ON s.token=d.token WHERE d.endpoint=? AND (d.token=? OR s.expires<=?)",endpoint,token,now);
    if(owned.length)this.forget(endpoint);
  }
  forget(endpoint) {
    for (const table of [
      "devices",
      "device_start",
      "ongoing_push",
      "retries",
      "deliveries",
    ])
      this.db.exec("DELETE FROM " + table + " WHERE endpoint=?", endpoint);
  }
  pending() {
    return this.rows(
      `SELECT r.note,MAX(r.at,COALESCE(rt.after,0)) at,r.version,d.endpoint,d.sub FROM reminders r CROSS JOIN devices d JOIN sessions s ON s.token=d.token
    JOIN device_start ds ON ds.endpoint=d.endpoint LEFT JOIN retries rt ON rt.endpoint=d.endpoint
    WHERE r.at>=ds.since AND r.at>=? AND r.done=0 AND r.deleted=0 AND (s.expires>? OR EXISTS(SELECT 1 FROM ongoing_push o WHERE o.endpoint=d.endpoint)) AND NOT EXISTS(SELECT 1 FROM deliveries x WHERE x.note=r.note AND x.version=r.version AND x.endpoint=d.endpoint)
    ORDER BY MAX(r.at,COALESCE(rt.after,0)) LIMIT 50`,
      Date.now() - 86400000,
      Date.now(),
    );
  }
  async plan(delay = 0) {
    const next = this.pending()[0];
    if (next)
      await this.ctx.storage.setAlarm(
        Math.max(Date.now() + Math.max(100, delay), next.at),
      );
    else await this.ctx.storage.deleteAlarm();
  }
  async alarm() {
    for (const r of this.pending()) {
      if (r.at > Date.now()) break;
      let phase = "encryption";
      try {
        const payload = await buildPushPayload(
          {
            data: JSON.stringify({ note: r.note, version: r.version }),
            options: { ttl: 3600 },
          },
          JSON.parse(r.sub),
          {
            subject: "mailto:chuljong@gmail.com",
            publicKey: this.env.PUSH_PUBLIC,
            privateKey: this.env.PUSH_PRIVATE,
          },
        );
        if (
          !this.pending().some(
            (x) =>
              x.at <= Date.now() &&
              x.endpoint === r.endpoint &&
              x.note === r.note &&
              x.version === r.version,
          )
        )
          continue;
        phase = "delivery";
        const res = await fetch(r.endpoint, { ...payload, redirect: "manual" });
        if (!res.ok) console.warn("Memo push delivery status", res.status);
        if ([404,410].includes(res.status))
          this.forget(r.endpoint);
        else if (res.ok)
          this.db.exec(
            "INSERT OR IGNORE INTO deliveries VALUES(?,?,?)",
            r.note,
            r.version,
            r.endpoint,
          );
        else {
          this.db.exec(
            "INSERT OR REPLACE INTO retries VALUES(?,?)",
            r.endpoint,
            Date.now() + 300000,
          );
        }
      } catch (error) {
        console.warn("Memo push failed", phase, error.name);
        this.db.exec(
          "INSERT OR REPLACE INTO retries VALUES(?,?)",
          r.endpoint,
          Date.now() + 300000,
        );
      }
    }
    await this.plan();
  }
}
