import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createECDH, randomBytes } from "node:crypto";
import { Notebook } from "./worker.js";
import { project } from "./public/model.js";
function setup() {
  const db = new DatabaseSync(":memory:");
  let alarm = null;
  const storage = {
    sql: {
      exec(sql, ...args) {
        if (!args.length && sql.includes(";")) {
          db.exec(sql);
          return { toArray: () => [] };
        }
        const rows = db.prepare(sql).all(...args);
        return { toArray: () => rows };
      },
    },
    transactionSync(fn) {
      db.exec("BEGIN");
      try {
        fn();
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
    async setAlarm(at) {
      alarm = at;
    },
    async deleteAlarm() {
      alarm = null;
    },
  };
  const pair = createECDH("prime256v1");
  pair.generateKeys();
  const env = {
    MEMO_PASSWORD: "test",
    PUSH_PUBLIC: pair.getPublicKey().toString("base64url"),
    PUSH_PRIVATE: pair.getPrivateKey().toString("base64url"),
  };
  return { notebook: new Notebook({ storage }, env), alarm: () => alarm };
}
test("offline replay, edit conflict history, independent comments", () => {
  const id = crypto.randomUUID(),
    make = (field, value, base) => ({
      id: crypto.randomUUID(),
      note: id,
      field,
      value,
      base,
      time: Date.now(),
    });
  const created = make("create", { text: "original" }),
    a = make("text", "one", created.id),
    b = make("text", "two", created.id),
    c = make("comment", "A"),
    d = make("comment", "B");
  const note = project([created, a, b, c, d, c]).get(id);
  assert.equal(note.text, "two");
  assert.match(note.history[0].text, /one/);
  assert.equal(note.comments.length, 2);
});
test("private login, replayed mutation, alarm cancellation, encrypted generic push and logout", async () => {
  const { notebook, alarm } = setup();
  let cookie = "";
  const post = (route, body) =>
    notebook.fetch(
      new Request("https://example.org/api/" + route, {
        method: "POST",
        headers: { Cookie: cookie },
        body: JSON.stringify(body),
      }),
    );
  assert.equal((await post("sync", { cursor: 0, ops: [] })).status, 401);
  cookie = (await post("login", { password: "test" })).headers
    .get("set-cookie")
    .split(";")[0];
  const subKey = createECDH("prime256v1");
  subKey.generateKeys();
  const sub = {
    endpoint: "https://fcm.googleapis.com/fcm/send/test",
    keys: {
      auth: randomBytes(16).toString("base64url"),
      p256dh: subKey.getPublicKey().toString("base64url"),
    },
  };
  assert.equal((await post("push", { subscription: sub })).status, 200);
  const rotated = { ...sub, endpoint: sub.endpoint + "-previous" };
  await post("push", { subscription: rotated, ongoing: true });
  await post("push", { subscription: sub, previous: rotated.endpoint });
  assert.deepEqual(
    notebook.rows("SELECT endpoint FROM ongoing_push").map((r) => r.endpoint),
    [sub.endpoint],
  );
  const note = crypto.randomUUID(),
    make = (field, value) => ({
      id: crypto.randomUUID(),
      note,
      time: Date.now(),
      field,
      value,
    });
  const at = Date.now() + 150,
    change = make("schedule", { date: "2026-12-04", kind: "마감", at });
  const batch = [make("create", { text: "confidential" }), change];
  await post("sync", { cursor: 0, ops: batch });
  assert.ok(alarm());
  const expires = notebook.rows("SELECT expires FROM sessions")[0].expires;
  notebook.db.exec("UPDATE sessions SET expires=0");
  assert.equal((await post("sync", { cursor: 0, ops: [] })).status, 401);
  assert.equal(notebook.pending().length, 1);
  notebook.db.exec("UPDATE sessions SET expires=?", expires);
  await post("push/off", { endpoint: sub.endpoint });
  assert.equal(alarm(), null);
  await post("push", { subscription: sub, ongoing: true });
  assert.ok(alarm());
  const replay = await (await post("sync", { cursor: 0, ops: batch })).json();
  assert.equal(replay.events.length, 2);
  await post("sync", { cursor: 0, ops: [make("state", "완료")] });
  assert.equal(alarm(), null);
  await post("sync", { cursor: 0, ops: [make("state", "진행 중")] });
  assert.ok(alarm());
  await new Promise((ok) => setTimeout(ok, 170));
  const original = globalThis.fetch;
  let count = 0;
  globalThis.fetch = async (url, payload) => {
    assert.equal(url, sub.endpoint);
    assert.equal(payload.redirect, "manual");
    assert.equal(
      new Headers(payload.headers).get("content-encoding"),
      "aes128gcm",
    );
    assert.ok(!Buffer.from(payload.body).includes("confidential"));
    count++;
    return new Response(null, { status: 201 });
  };
  try {
    await notebook.alarm();
    await notebook.alarm();
    assert.equal(count, 1);
    assert.equal(alarm(), null);
  } finally {
    globalThis.fetch = original;
  }
  const bad = make("unknown-future-field", "x");
  const rejected = await post("sync", { cursor: 0, ops: [bad] });
  assert.equal(rejected.status, 400);
  assert.deepEqual((await rejected.json()).invalid, [bad.id]);
  await post("sync", {
    cursor: 0,
    ops: [
      make("schedule", { date: "2026-12-04", kind: "마감", at: Date.now() }),
    ],
  });
  const oldFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(null, { status: 503 });
    await notebook.alarm();
    assert.ok(alarm() > Date.now() + 60000);
    notebook.db.exec("DELETE FROM retries");
    globalThis.fetch = async () => new Response(null, { status: 410 });
    await notebook.alarm();
    assert.equal(alarm(), null);
    assert.equal(notebook.rows("SELECT * FROM device_start").length, 0);
  } finally {
    globalThis.fetch = oldFetch;
  }
  await post("logout", {});
  assert.equal((await post("sync", { cursor: 0, ops: [] })).status, 401);
  for (const route of ["push/off", "logout"]) {
    cookie = (await post("login", { password: "test" })).headers
      .get("set-cookie")
      .split(";")[0];
    await post("push", { subscription: sub, ongoing: true });
    notebook.db.exec("UPDATE sessions SET expires=0");
    cookie = (await post("login", { password: "test" })).headers
      .get("set-cookie")
      .split(";")[0];
    assert.equal((await post(route, { endpoint: sub.endpoint })).status, 200);
    assert.equal(notebook.rows("SELECT * FROM devices").length, 0);
    assert.equal(notebook.rows("SELECT * FROM ongoing_push").length, 0);
  }
});
