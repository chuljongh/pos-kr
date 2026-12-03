import { states, project, valid } from "./model.js";
const $ = (s) => document.querySelector(s),
  panel = $("#panel");
const escape = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const uuid = () => crypto.randomUUID(),
  time = (t) =>
    new Intl.DateTimeFormat("ko-KR", {
      timeZone: "Asia/Seoul",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(t);
const day = (t) =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(t);
const req = indexedDB.open("pos-personal-memo", 1);
req.onupgradeneeded = () => req.result.createObjectStore("book");
const db = await new Promise((yes, no) => {
  req.onsuccess = () => yes(req.result);
  req.onerror = () => no(req.error);
});
const blank = () => ({ known: [], queue: [], cursor: 0, auth: false, key: "" });
function read() {
  return new Promise((yes, no) => {
    const r = db.transaction("book").objectStore("book").get("state");
    r.onsuccess = () => yes(r.result || blank());
    r.onerror = () => no(r.error);
  });
}
function edit(fn) {
  return new Promise((yes, no) => {
    const tx = db.transaction("book", "readwrite"),
      s = tx.objectStore("book"),
      r = s.get("state");
    let next;
    r.onsuccess = () => {
      next = fn(r.result || blank());
      s.put(next, "state");
    };
    tx.oncomplete = () => yes(next);
    tx.onabort = () => no(tx.error);
  });
}
let store = await read(),
  notes = new Map(),
  filter = "전체",
  active = "",
  syncing = false,
  again = false,
  expired = false,
  noticeTimer;
const signal = new BroadcastChannel("memo-book");
function notice(msg) {
  const target = panel.open ? $("#dialog-status") : $("#message");
  if (!target) return;
  target.textContent = msg;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => (target.textContent = ""), 4500);
}
function status(text) {
  $("#sync").textContent = text;
}
// Drafts belong to this tab so simultaneous editors can keep different inputs.
function clearDrafts() {
  for (const k of Object.keys(sessionStorage))
    if (k.startsWith("memo-draft/")) sessionStorage.removeItem(k);
}
function rememberFields(form, key, initialBase) {
  const storageKey = "memo-draft/" + key;
  const draft = JSON.parse(sessionStorage.getItem(storageKey) || "{}");
  const fields = draft.fields || {};
  const base = draft.base || initialBase;
  for (const [name, value] of Object.entries(fields)) {
    const el = form.elements.namedItem(name);
    if (!el) continue;
    if (el.type === "checkbox") el.checked = value;
    else el.value = value;
  }
  function capture(e) {
    const el = e.target;
    if (!el.name) return;
    fields[el.name] = el.type === "checkbox" ? el.checked : el.value;
    if (el.name === "date") fields.notify = !!el.value;
    sessionStorage.setItem(storageKey, JSON.stringify({ fields, base }));
  }
  form.addEventListener("input", capture);
  form.addEventListener("change", capture);
  return { base, clear: () => sessionStorage.removeItem(storageKey) };
}
async function api(path, body) {
  const r = await fetch("/api/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok)
    throw Object.assign(new Error("요청 실패"), {
      code: r.status,
      invalid: (await r.json().catch(() => ({}))).invalid,
    });
  return r.json();
}
function paint() {
  notes = project([...store.known, ...store.queue]);
  const open = store.auth && !expired;
  $("#login").hidden = open;
  $("#book").hidden = $("#settings").hidden = !open;
  if (!open) {
    if (panel.open) panel.close();
    $("#list").replaceChildren();
    if (!store.auth || !restorePanel) $("#content").replaceChildren();
    return;
  }
  const today = day(Date.now()),
    q = $("#query").value.trim().toLowerCase();
  const all = Array.from(notes.values()).filter((n) =>
    filter === "휴지통" ? n.deleted : !n.deleted,
  );
  const rows = all
    .filter(
      (n) =>
        (filter !== "오늘" ||
          (n.state !== "완료" &&
            n.schedule.date &&
            n.schedule.date <= today)) &&
        (filter !== "중요" || n.star) &&
        (filter !== "완료" || n.state === "완료") &&
        (!q ||
          [n.text, n.tags, ...n.comments.map((c) => c.text)]
            .join(" ")
            .toLowerCase()
            .includes(q)),
    )
    .sort((a, b) => b.created - a.created || a.id.localeCompare(b.id));
  $("#filters").innerHTML = ["전체", "오늘", "중요", "완료", "휴지통"]
    .map(
      (f) =>
        '<button aria-pressed="' +
        (f === filter) +
        '" data-filter="' +
        f +
        '">' +
        f +
        "</button>",
    )
    .join("");
  $("#today").textContent = today.replaceAll("-", ". ");
  $("#count").textContent = filter + " 메모 " + rows.length;
  const view = $("#view").value;
  $("#list").className = view;
  $("#list").innerHTML =
    rows
      .map((n) => {
        const title = n.text.split("\n")[0],
          meta = [
            n.state,
            n.schedule.date,
            n.comments.length ? "댓글 " + n.comments.length : "",
          ].filter(Boolean);
        if (view === "detail" && n.tags) meta.push(n.tags);
        return (
          '<div class="row">' +
          (n.state && !n.deleted
            ? '<button class="tick" data-toggle="' +
              n.id +
              '" aria-label="' +
              (n.state === "완료" ? "다시 열기" : "완료 처리") +
              '">' +
              (n.state === "완료" ? "☑" : "☐") +
              "</button>"
            : "") +
          '<button class="item" data-open="' +
          n.id +
          '"><strong>' +
          (n.star ? "★ " : "") +
          escape(title) +
          "</strong>" +
          (view === "card"
            ? '<span class="excerpt">' +
              escape(
                (
                  n.comments.at(-1)?.text ||
                  n.text.split("\n").slice(1).join("\n")
                ).slice(0, 140),
              ) +
              "</span>"
            : "") +
          '<span class="meta">' +
          escape(meta.join(" · ")) +
          "</span><small>" +
          time(n.created) +
          "</small></button></div>"
        );
      })
      .join("") ||
    '<p class="empty">' +
      (q
        ? "검색 결과가 없습니다."
        : filter === "전체"
          ? "아직 메모가 없습니다. 위에 첫 줄을 적어 보세요."
          : "해당하는 메모가 없습니다.") +
      "</p>";
}
async function refresh() {
  store = await read();
  paint();
}
function op(note, field, value, base) {
  return { id: uuid(), note, field, value, base, time: Date.now() };
}
async function save(ops) {
  if (!ops.every(valid)) throw new Error("입력을 확인하세요");
  store = await edit((s) => {
    if (!s.auth) throw new Error("로그인이 필요합니다");
    return { ...s, queue: [...s.queue, ...ops] };
  });
  paint();
  status("이 기기에 저장됨");
  signal.postMessage("change");
  void sync();
}
async function sync() {
  if (syncing) {
    again = true;
    return;
  }
  if (!store.auth || expired) return;
  syncing = true;
  try {
    await navigator.locks.request("memo-sync", async () => {
      do {
        again = false;
        const s = await read();
        if (!s.auth) break;
        const batch = s.queue.slice(0, 12),
          reply = await api("sync", { cursor: s.cursor, ops: batch }).catch(
            async (e) => {
              if (
                e.code !== 400 ||
                !Array.isArray(e.invalid) ||
                !e.invalid.length
              )
                throw e;
              const invalid = new Set(e.invalid);
              await edit((latest) => ({
                ...latest,
                recovery: [
                  ...(latest.recovery || []),
                  ...latest.queue.filter((o) => invalid.has(o.id)),
                ],
                queue: latest.queue.filter((o) => !invalid.has(o.id)),
              }));
              return { events: [], cursor: s.cursor, key: s.key, more: true };
            },
          ),
          ids = new Set(reply.events.map((o) => o.id));
        store = await edit((latest) =>
          latest.auth && latest.cursor === s.cursor
            ? {
                ...latest,
                known: [...latest.known, ...reply.events],
                queue: latest.queue.filter((o) => !ids.has(o.id)),
                cursor: reply.cursor,
                key: reply.key,
              }
            : latest,
        );
        // A newly acknowledged operation may arrive on a later page of the event stream.
        if (reply.more || store.queue.length) again = true;
        if (batch.length || reply.events.length) signal.postMessage("change");
      } while (again);
    });
    paint();
    status(
      store.recovery?.length ? "기기 복구본 있음 · 설정 확인" : "동기화 완료",
    );
    openLink();
    if (!pushChecked && !expired && store.auth) {
      pushChecked = true;
      await navigator.locks.request("memo-push", resumePush).catch(() => {
        pushChecked = false;
      });
    }
  } catch (e) {
    if (e.code === 401) {
      pushChecked = false;
      expired = true;
      restorePanel = panel.open;
      paint();
      status("다시 로그인해 주세요");
    } else if (e.code === 400) {
      status("변경 확인 필요 · 기기에 보존됨");
    } else
      status(
        store.queue.length ? "기기 저장 · 동기화 대기" : "오프라인 · 기기 저장",
      );
  } finally {
    syncing = false;
  }
}
signal.onmessage = async (e) => {
  await refresh();
  if (e.data === "logout") {
    expired = store.auth;
    restorePanel = false;
    clearDrafts();
    pushChecked = false;
    $("#quick").value = "";
    $("#query").value = "";
    panel.close();
    paint();
    status("로그아웃");
  }
};
let restorePanel = false,
  pushChecked = false;
async function readyWorker() {
  if (!("serviceWorker" in navigator))
    throw new Error("오프라인 기능을 지원하지 않는 브라우저입니다.");
  let timer;
  try {
    return await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new Error(
                "오프라인 준비 시간이 초과됐습니다. 새로고침해 주세요.",
              ),
            ),
          10000,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
function applicationKey() {
  return Uint8Array.from(
    atob(store.key.replaceAll("-", "+").replaceAll("_", "/")),
    (c) => c.charCodeAt(0),
  );
}
async function resumePush() {
  const choice = localStorage.getItem("memo-push");
  if (
    choice === "off" ||
    !("PushManager" in window) ||
    !("Notification" in window) ||
    Notification.permission !== "granted"
  )
    return;
  const sw = await readyWorker();
  const sub =
    (await sw.pushManager.getSubscription()) ||
    (choice === "on" &&
      (await sw.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationKey(),
      })));
  if (sub)
    await api("push", { subscription: sub.toJSON(), ongoing: choice === "on" });
}
$("#signin").onsubmit = async (e) => {
  e.preventDefault();
  try {
    await api("login", { password: e.target.password.value });
    store = await edit((s) => ({ ...s, auth: true }));
    pushChecked = false;
    expired = false;
    e.target.reset();
    paint();
    if (restorePanel) {
      panel.showModal();
      restorePanel = false;
    }
    await sync();
  } catch (x) {
    status(x.code === 429 ? "잠시 후 다시 시도하세요" : "로그인할 수 없습니다");
  }
};
function bindSave(form, fn) {
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (form.dataset.busy) return;
    form.dataset.busy = "1";
    try {
      await fn(e);
    } catch {
      notice(
        "저장하지 못했습니다. 입력 내용을 유지했습니다. 저장 공간을 확인한 뒤 다시 시도해 주세요.",
      );
    } finally {
      delete form.dataset.busy;
    }
  };
}
bindSave($("#compose"), async () => {
  const v = $("#quick").value.trim();
  if (!v) return;
  await save([op(uuid(), "create", { text: v })]);
  if ($("#quick").value.trim() === v) {
    $("#quick").value = "";
    sessionStorage.removeItem("memo-draft/quick");
  }
});
if (store.auth)
  $("#quick").value = sessionStorage.getItem("memo-draft/quick") || "";
$("#quick").oninput = () =>
  sessionStorage.setItem("memo-draft/quick", $("#quick").value);
$("#quick").onkeydown = (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter")
    $("#compose").requestSubmit();
};
$("#reload").onclick = sync;
$("#query").oninput = paint;
$("#view").value = localStorage.getItem("memo-view") || "line";
$("#view").onchange = () => {
  localStorage.setItem("memo-view", $("#view").value);
  paint();
};
$("#filters").onclick = (e) => {
  if (e.target.dataset.filter) {
    filter = e.target.dataset.filter;
    paint();
  }
};
$("#list").onclick = async (e) => {
  const toggle = e.target.closest("[data-toggle]");
  if (toggle) {
    const n = notes.get(toggle.dataset.toggle);
    await save([
      op(n.id, "state", n.state === "완료" ? n.prior || "할 일" : "완료"),
    ]);
    return;
  }
  const b = e.target.closest("[data-open]");
  if (b) detail(b.dataset.open);
};
const close = '<button type="button" class="close" data-close>닫기</button>',
  feedback = '<p id="dialog-status" role="status"></p>';
function show(html) {
  $("#content").innerHTML = close + html + feedback;
  if (!panel.open) panel.showModal();
  panel.scrollTop = 0;
}
$("#content").addEventListener("click", (e) => {
  if (e.target.closest("[data-close]")) panel.close();
});
function detail(id) {
  active = id;
  const n = notes.get(id);
  if (!n) return;
  const children = Array.from(notes.values()).filter(
    (x) => x.parent === id && !x.deleted,
  );
  const paras = n.text
    .split("\n")
    .map(
      (p, i) =>
        '<div class="para">' +
        escape(p) +
        ' <button data-insert="' +
        i +
        '" aria-label="이 문단 아래 메모 추가">＋ 메모</button></div>' +
        children
          .filter(
            (c) => Math.min(c.anchor, n.text.split("\n").length - 1) === i,
          )
          .map(
            (c) =>
              '<button class="link" data-child="' +
              c.id +
              '">↳ ' +
              escape(c.text.slice(0, 60)) +
              "</button>",
          )
          .join(""),
    )
    .join("");
  show(
    "<small>" +
      time(n.created) +
      "</small><h2>메모</h2>" +
      paras +
      '<div class="actions"><button id="star">' +
      (n.star ? "★ 중요 해제" : "☆ 중요 표시") +
      '</button><button id="rewrite">본문 수정</button><button id="trash">' +
      (n.deleted ? "복원" : "휴지통으로") +
      "</button></div><hr>" +
      '<form id="follow"><div class="grid"><label>상태<select name="state">' +
      states
        .map(
          (s) =>
            '<option value="' +
            s +
            '" ' +
            (s === n.state ? "selected" : "") +
            ">" +
            (s || "일반 메모") +
            "</option>",
        )
        .join("") +
      '</select></label><label>태그<input name="tags" maxlength="200" value="' +
      escape(n.tags) +
      '"></label><label>날짜 용도<select name="kind">' +
      ["다시 확인", "마감"]
        .map(
          (k) =>
            "<option " +
            (k === n.schedule.kind ? "selected" : "") +
            ">" +
            k +
            "</option>",
        )
        .join("") +
      '</select></label><label>날짜<input type="date" name="date" value="' +
      escape(n.schedule.date) +
      '"></label><label class="check"><input type="checkbox" name="notify" ' +
      (n.schedule.at ? "checked" : "") +
      '> 알림 받기</label><label>알림 시각 (한국)<input type="time" name="clock" value="' +
      (n.schedule.at
        ? new Date(n.schedule.at + 32400000).toISOString().slice(11, 16)
        : "09:00") +
      '"></label></div><label>진행 댓글<textarea name="comment" maxlength="12000" placeholder="확인한 내용이나 다음 할 일"></textarea></label><div class="actions"><button type="button" id="finish">' +
      (n.state === "완료" ? "다시 열기" : "완료 처리") +
      '</button><button class="primary">변경 저장</button></div></form><h2>진행 기록</h2>' +
      [...n.comments, ...n.history]
        .sort((a, b) => a.time - b.time)
        .map(
          (c) =>
            '<div class="entry"><small>' +
            time(c.time) +
            "</small><p>" +
            escape(c.text) +
            "</p></div>",
        )
        .join(""),
  );
  const f = $("#follow");
  const followDraft = rememberFields(f, "follow/" + id);
  f.date.onchange = () => {
    f.notify.checked = !!f.date.value;
  };
  bindSave(f, async () => {
    const changes = [];
    if (f.state.value !== n.state) changes.push(op(id, "state", f.state.value));
    if (f.tags.value !== n.tags) changes.push(op(id, "tags", f.tags.value));
    if (f.notify.checked && (!f.date.value || !f.clock.value)) {
      notice("알림 날짜와 시간을 입력하세요");
      return;
    }
    const schedule = {
      date: f.date.value,
      kind: f.kind.value,
      at: f.notify.checked
        ? Date.parse(f.date.value + "T" + f.clock.value + ":00+09:00")
        : 0,
    };
    if (JSON.stringify(schedule) !== JSON.stringify(n.schedule))
      changes.push(op(id, "schedule", schedule));
    if (f.comment.value.trim())
      changes.push(op(id, "comment", f.comment.value.trim()));
    if (changes.length) await save(changes);
    followDraft.clear();
    detail(id);
  });
  $("#finish").onclick = () => {
    f.state.value = n.state === "완료" ? n.prior || "할 일" : "완료";
    f.requestSubmit();
  };
  $("#star").onclick = async () => {
    await save([op(id, "star", !n.star)]);
    detail(id);
  };
  $("#trash").onclick = async () => {
    await save([op(id, "deleted", !n.deleted)]);
    panel.close();
  };
  $("#rewrite").onclick = () =>
    editor(
      "본문 수정",
      n.text,
      "text/" + id,
      n.versions.text,
      async (text, base) => {
        await save([op(id, "text", text, base)]);
        detail(id);
      },
    );
  for (const b of $("#content").querySelectorAll("[data-insert]"))
    b.onclick = () =>
      editor(
        "이 문단 아래 메모",
        "",
        "child/" + id + "/" + b.dataset.insert,
        null,
        async (text) => {
          await save([
            op(uuid(), "create", {
              text,
              parent: id,
              anchor: Number(b.dataset.insert),
            }),
          ]);
          detail(id);
        },
      );
  for (const b of $("#content").querySelectorAll("[data-child]"))
    b.onclick = () => detail(b.dataset.child);
  if (n.parent && notes.has(n.parent)) {
    const b = document.createElement("button");
    b.textContent = "원래 문단 보기";
    b.onclick = () => detail(n.parent);
    $("#content").append(b);
  }
}
function editor(title, value, key, initialBase, submit) {
  show(
    "<h2>" +
      title +
      '</h2><form id="editor"><textarea name="body" required maxlength="12000">' +
      escape(value) +
      '</textarea><button class="primary">저장</button></form>',
  );
  const draft = rememberFields($("#editor"), key, initialBase);
  bindSave($("#editor"), async (e) => {
    const text = e.target.body.value.trim();
    if (text) {
      await submit(text, draft.base);
      draft.clear();
    }
  });
}
$("#settings").onclick = () => {
  show(
    '<h2>기기 설정</h2><p>알림을 켜면 앱을 닫거나 로그인 기간이 지나도 예정된 시각에 알립니다. 잠금 화면에는 메모 내용이 표시되지 않습니다.</p><div class="actions"><button id="push">이 기기 알림 켜기</button><button id="stop-push">알림 끄기</button><button id="logout">로그아웃 및 기기 메모 지우기</button></div>',
  );
  if (store.recovery?.length) {
    const b = document.createElement("button");
    b.textContent = "동기화되지 않은 변경 내려받기";
    b.onclick = () => {
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(store.recovery, null, 2)], {
          type: "application/json",
        }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = "memo-recovery.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    $("#content").append(b);
  }
  $("#push").onclick = async () => {
    try {
      if (
        !store.key ||
        !("PushManager" in window) ||
        !("Notification" in window)
      ) {
        notice(
          "이 기기에서 푸시를 사용할 수 없습니다. iPhone에서는 홈 화면에 추가한 뒤 열어 주세요.",
        );
        return;
      }
      if ((await Notification.requestPermission()) !== "granted") {
        notice("기기 알림 권한을 확인하세요");
        return;
      }
      await navigator.locks.request("memo-push", async () => {
        const sw = await readyWorker();
        const sub =
          (await sw.pushManager.getSubscription()) ||
          (await sw.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: applicationKey(),
          }));
        await api("push", { subscription: sub.toJSON(), ongoing: true });
        localStorage.setItem("memo-push", "on");
      });
      notice("이 기기 알림이 켜졌습니다");
    } catch {
      notice("알림 등록에 실패했습니다. 연결과 권한을 확인하세요.");
    }
  };
  $("#stop-push").onclick = async () => {
    try {
      await navigator.locks.request("memo-push", async () => {
        const sw = await readyWorker(),
          sub = await sw.pushManager.getSubscription();
        if (sub) {
          await api("push/off", { endpoint: sub.endpoint });
          await sub.unsubscribe();
        }
        localStorage.setItem("memo-push", "off");
      });
      notice("이 기기 알림을 껐습니다.");
    } catch {
      notice("연결 상태를 확인하고 다시 시도해 주세요.");
    }
  };
  $("#logout").onclick = async () => {
    try {
      await sync();
      if ((await read()).queue.length) {
        notice("기기에만 저장된 변경을 먼저 동기화해 주세요");
        return;
      }
      if (
        (await read()).recovery?.length &&
        !confirm("기기 복구본도 지울까요? 필요한 변경은 먼저 내려받으세요.")
      )
        return;
      await navigator.locks.request("memo-push", async () => {
        const sw = await navigator.serviceWorker?.getRegistration();
        const sub = await sw?.pushManager?.getSubscription();
        await api("logout", { endpoint: sub?.endpoint });
        localStorage.setItem("memo-push", "off");
        if (sub) await sub.unsubscribe().catch(() => false);
      });
      store = await edit((s) => (s.queue.length ? s : blank()));
      expired = store.auth;
      restorePanel = false;
      clearDrafts();
      pushChecked = false;
      localStorage.setItem("memo-push", "off");
      $("#quick").value = "";
      $("#query").value = "";
      panel.close();
      paint();
      signal.postMessage("logout");
      status("로그아웃");
    } catch {
      notice("온라인 상태에서 다시 시도해 주세요");
    }
  };
};
function openLink() {
  if (!store.auth || expired) return;
  const id = new URL(location.href).searchParams.get("note");
  if (id && notes.has(id) && !panel.open) {
    detail(id);
    history.replaceState({}, "", location.pathname);
  }
}
if ("serviceWorker" in navigator)
  navigator.serviceWorker
    .register("/sw.js")
    .catch(() => status("오프라인 준비 실패"));
addEventListener("online", sync);
addEventListener("offline", () => status("오프라인 · 기기 저장"));
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) void sync();
});
setInterval(() => {
  if (!document.hidden && navigator.onLine) void sync();
}, 30000);
paint();
openLink();
void sync();
