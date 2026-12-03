export const states = ["", "할 일", "진행 중", "대기 중", "완료"];
export const idOK = (value) =>
  typeof value === "string" && /^[a-f0-9-]{36}$/.test(value);
export function valid(op) {
  if (
    !op ||
    !idOK(op.id) ||
    !idOK(op.note) ||
    !Number.isSafeInteger(op.time) ||
    op.time <= 0 ||
    op.time > 8640000000000000
  )
    return false;
  const v = op.value;
  switch (op.field) {
    case "create":
      return (
        v &&
        typeof v.text === "string" &&
        v.text.trim() &&
        v.text.length <= 12000 &&
        (!v.parent || idOK(v.parent)) &&
        (!v.anchor || Number.isInteger(v.anchor))
      );
    case "text":
    case "comment":
      return typeof v === "string" && v.trim() && v.length <= 12000;
    case "state":
      return states.includes(v);
    case "star":
    case "deleted":
      return typeof v === "boolean";
    case "tags":
      return typeof v === "string" && v.length <= 200;
    case "schedule":
      return (
        v &&
        ["다시 확인", "마감"].includes(v.kind) &&
        typeof v.date === "string" &&
        (v.date === "" || /^\d{4}-\d\d-\d\d$/.test(v.date)) &&
        (v.at === 0 ||
          (v.date &&
            Number.isSafeInteger(v.at) &&
            v.at > 0 &&
            v.at < 8640000000000000))
      );
    default:
      return false;
  }
}
export function project(ops) {
  const notes = new Map(),
    seen = new Set();
  for (const op of ops) {
    if (seen.has(op.id)) continue;
    seen.add(op.id);
    if (op.field === "create") {
      if (!notes.has(op.note))
        notes.set(op.note, {
          id: op.note,
          text: op.value.text,
          parent: op.value.parent,
          anchor: op.value.anchor,
          created: op.time,
          versions: { text: op.id },
          comments: [],
          history: [],
          state: "",
          prior: "",
          star: false,
          deleted: false,
          tags: "",
          schedule: { date: "", kind: "다시 확인", at: 0 },
        });
      continue;
    }
    const n = notes.get(op.note);
    if (!n) continue;
    if (op.field === "comment") {
      n.comments.push({ id: op.id, time: op.time, text: op.value });
      continue;
    }
    if (
      op.field === "text" &&
      op.base !== n.versions.text &&
      n.text !== op.value
    )
      n.history.push({ time: op.time, text: "동시 수정 전 본문 · " + n.text });
    if (op.field === "state" && op.value === "완료" && n.state !== "완료")
      n.prior = n.state;
    if (op.field === "state" || op.field === "schedule")
      n.history.push({
        time: op.time,
        text:
          op.field === "state"
            ? op.value || "일반 메모"
            : op.value.date
              ? op.value.kind + " · " + op.value.date
              : "날짜 해제",
      });
    n[op.field] = op.value;
    n.versions[op.field] = op.id;
  }
  return notes;
}
