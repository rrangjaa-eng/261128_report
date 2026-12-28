// 확정 전 업무 보고서를 고친 칸마다 합치는 규칙. 통째로 한쪽을 고르면 다른 PC에서 고친 것이 사라진다(2026-12-28).
// 보고서를 칸 주소 → 값으로 펴고, 고친 칸에만 고친 때를 적어(Report.cells) 칸마다 나중 것을 남긴다. 견주는 규칙은 설정·결산 답과 같은 것(server/value-sync.mjs mergeCells)을 쓴다.
// 칸: edit/<줄> 고친 문장 · pick/<업무> 체크함·풀음 · duty/<역할> 대표용 첫 장 · dg/… 요약 글(아래 digestCells). 차례(order/pick·order/topic)는 값이 아니라 바꾼 때만 적는다.
import { mergeCells } from "../../../server/value-sync.mjs";
import { digestOf, type ReportDigest, type Topic } from "./digest";
import { storedReport, type ItemEdit, type Report, type Stamps } from "./model";

type Cells = Record<string, unknown>;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const startsWith = (p: string) => ([k]: readonly [string, ...unknown[]]) => k.startsWith(p);
/** 앞말(p)이 붙은 칸들을 앞말 없이. */
const under = (c: Cells, p: string) => Object.entries(c).filter(startsWith(p)).map(([k, v]) => [k.slice(p.length), v] as const);
const TEXTS = ["name", "title", "what", "mean", "books"] as const;

/** 요약 글의 칸: dg/t/<주제>(있음) · dg/f/<주제>/<칸> · dg/e/<일지> = 든 주제 · dg/sum/<차례> · dg/a/<분야> · dg/s·o/<일지> 절차·남은 일 · dg/state 확인함·쓰지 않음. */
function digestCells(d: ReportDigest): Cells {
  const out: Cells = {}, rows = (k: string, xs: readonly { id: string }[]) => { for (const x of xs) { let p = `dg/${k}/${x.id}`; while (p in out) p += "#"; out[p] = x; } };
  d.sum.forEach((x, i) => { out[`dg/sum/${i}`] = x; });
  for (const t of d.topics) {
    out[`dg/t/${t.k}`] = true;
    for (const f of TEXTS) if (t[f]?.length) out[`dg/f/${t.k}/${f}`] = f === "books" ? [...t.books!].sort() : t[f];
    for (const id of t.ids) out[`dg/e/${id}`] = t.k;
  }
  for (const [a, x] of Object.entries(d.areas)) out[`dg/a/${a}`] = x;
  rows("s", d.steps); rows("o", d.open);
  if (d.ok || d.off) out["dg/state"] = d.off ? "off" : "ok";
  return out;
}
function cellsOf(r: Report, d = digestOf(r)): Cells {
  const out: Cells = d ? digestCells(d) : {};
  for (const [k, e] of Object.entries(r.edits)) out[`edit/${k}`] = e;
  for (const k of r.pickOff ?? []) out[`pick/${k}`] = "off";
  for (const k of r.picks ?? []) out[`pick/${k}`] = "on";
  for (const [k, ids] of Object.entries(r.dutyPicks ?? {})) out[`duty/${k}`] = ids;
  return out;
}
const topicKeys = (d: ReportDigest | null) => (d?.topics ?? []).map((t) => t.k!);
/** 양쪽에 다 있는 것끼리의 차례가 바뀌었는지(더하거나 뺀 것은 차례를 바꾼 것이 아니다). */
const reordered = (a: readonly string[], b: readonly string[]) => !same(a.filter((x) => b.includes(x)), b.filter((x) => a.includes(x)));

/** 고친 칸마다 고친 때를 적는다. was = 화면에 보이던 보고서(받은 초안을 붙인 것): 저장본에 글이 없던 것과 견주면 손대지 않은 칸까지 모두 고친 것이 된다. */
export function stampReport(was: Report | undefined, now: Report, at: string): Report {
  const { cells: _c, ...next } = now;
  if (!was || now.confirmed) return next;
  const wd = digestOf(was), nd = digestOf(now), swapped = wd?.at !== nd?.at;   // 다른 초안으로 바꾸면 앞 초안의 칸 기록은 뜻이 없다
  const old = cellsOf(was, swapped ? null : wd), cur = cellsOf(now, swapped ? null : nd);
  const cells: Stamps = Object.fromEntries(Object.entries(was.cells ?? {}).filter(([p]) => !(swapped && (p.startsWith("dg/") || p === "order/topic"))));
  const kept = new Set(Object.values(now.edits).map((e) => JSON.stringify(e)));
  for (const p of new Set([...Object.keys(old), ...Object.keys(cur)])) {
    if (same(old[p], cur[p])) continue;
    const topic = /^dg\/f\/([^/]+)\//.exec(p)?.[1] ?? (p.startsWith("dg/e/") ? String(cur[p] ?? "") : "");
    if (p in cur) {
      if (p.startsWith("edit/")) delete cells[p]; else cells[p] = { at };   // 고친 문장은 제 때(at)를 지닌다
      if (topic) cells[`dg/t/${topic}`] = { at };
    } else if (p.startsWith("edit/")) {
      const e = old[p] as ItemEdit; cells[p] = { at: kept.has(JSON.stringify(e)) ? e.at : at, del: true };   // 줄 열쇠만 바뀐 것(draft.ts followEdits)은 새로 고친 것이 아니다
    } else if (p.startsWith("dg/f/") && !(`dg/t/${topic}` in cur) || p.startsWith("dg/e/") && !(`dg/t/${String(old[p])}` in cur)) {
      delete cells[p];   // 주제를 통째로 지운 것: 그 주제 한 칸만 지운 것으로 적는다. 다른 PC에서 그 뒤에 고쳤으면 온전히 되살아난다
    } else cells[p] = { at, del: true };
  }
  if (reordered(was.picks ?? [], now.picks ?? [])) cells["order/pick"] = { at };
  if (!swapped && reordered(topicKeys(wd), topicKeys(nd))) cells["order/topic"] = { at };
  return { ...next, ...(Object.keys(cells).length ? { cells } : {}) };
}

/** 마지막으로 만들거나 고친 때. 칸마다의 때가 없던 저장본(2026-12-28 앞)에서는 이것으로 나중 쪽을 가린다. dutyAt 은 그때의 칸. */
const lastAt = (r: Report) => [r.generatedAt, r.dutyAt ?? "", r.digest?.touched ?? "", ...Object.values(r.edits).map((e) => e.at), ...Object.values(r.cells ?? {}).map((s) => s.at)].sort().at(-1)!;
/** 견줄 때 쓰는 칸과 그 고친 때. */
const side = (r: Report, d: ReportDigest | null) => {
  const c = cellsOf(r, d), s: Stamps = { ...(r.cells ?? {}) };
  for (const [k, e] of under(c, "edit/")) s[`edit/${k}`] = { at: (e as ItemEdit).at };
  if (!d) for (const p of Object.keys(s)) if (p.startsWith("dg/") || p === "order/topic") delete s[p];
  return { c, s };
};

/** 확정 전 보고서 둘을 합친다. 어느 쪽을 먼저 주어도 결과가 같다. */
export function mergeDrafts(x: Report, y: Report): Report {
  const [a, b] = [lastAt(x), JSON.stringify(x)] >= [lastAt(y), JSON.stringify(y)] ? [x, y] : [y, x];
  let da = digestOf(a), db = digestOf(b);
  // 서로 다른 초안에서 고친 글은 섞지 않는다: 나중에 쓴 초안이 이긴다.
  if (da && db && da.at !== db.at) { if (da.at > db.at) db = null; else da = null; }
  const A = side(a, da), B = side(b, db), c = A.c, at: Stamps = { ...A.s };
  mergeCells(c, B.c, "", A.s, B.s, at);
  /** 나중에 차례를 바꾼 쪽의 차례를 따르고, 그쪽에 없는 것은 뒤에 붙인다. */
  const order = (name: string, xs: readonly string[], ys: readonly string[], has: (k: string) => boolean) => {
    const s = A.s[name], t = B.s[name], theirs = !!t && (!s || t.at > s.at);
    if (theirs) at[name] = t;
    return [...new Set(theirs ? [...ys, ...xs] : [...xs, ...ys])].filter(has);
  };
  const edits = Object.fromEntries(under(c, "edit/")) as Report["edits"], dutyPicks = Object.fromEntries(under(c, "duty/")) as NonNullable<Report["dutyPicks"]>;
  const picks = order("order/pick", a.picks ?? [], b.picks ?? [], (k) => c[`pick/${k}`] === "on"), off = order("", a.pickOff ?? [], b.pickOff ?? [], (k) => c[`pick/${k}`] === "off");
  const items = [...new Map([...b.items, ...a.items].map((i) => [i.key, i])).values()];
  const cells = Object.fromEntries(Object.entries(at).filter(([p]) => !(p.startsWith("edit/") && p in c)));
  const { picks: _p, pickOff: _o, dutyPicks: _d, digest: _g, cells: _c, ...rest } = a, base = da ?? db;
  return storedReport({
    ...rest, items, edits, generatedAt: [a.generatedAt, b.generatedAt].sort().at(-1)!,
    ...(picks.length ? { picks } : {}), ...(off.length ? { pickOff: off } : {}), ...(Object.keys(dutyPicks).length ? { dutyPicks } : {}),
    ...(base ? { digest: digestFrom(base, da ? db : null, c, order("order/topic", topicKeys(da), topicKeys(db), (k) => `dg/t/${k}` in c)) } : {}),
    ...(Object.keys(cells).length ? { cells } : {}),
  });
}
/** 합친 칸 → 요약 글. 일지·절차·남은 일의 차례는 나중에 고친 쪽(a)을 따른다. */
function digestFrom(a: ReportDigest, b: ReportDigest | null, c: Cells, topics: readonly string[]): ReportDigest {
  const seen = (f: (d: ReportDigest) => readonly string[]) => [...new Set([...f(a), ...(b ? f(b) : [])])], ids = seen((d) => d.topics.flatMap((t) => t.ids));
  const rows = <T extends { id: string }>(k: "s" | "o", f: (d: ReportDigest) => readonly T[]): T[] => {
    const left = new Map(under(c, `dg/${k}/`)) as Map<string, T>;
    return seen((d) => f(d).map((x) => x.id)).flatMap((id) => [...left].filter(([p]) => p.replace(/#+$/, "") === id).map(([, x]) => x));
  };
  const state = c["dg/state"], ok = [a.ok, b?.ok].filter((x) => x).sort().at(-1);
  return {
    kind: a.kind, start: a.start, at: a.at, touched: [a.touched, b?.touched ?? ""].sort().at(-1)!,
    sum: under(c, "dg/sum/").sort(([x], [y]) => +x - +y).map(([, x]) => x as string),
    topics: topics.map((k) => ({ k, ...(Object.fromEntries(under(c, `dg/f/${k}/`)) as Pick<Topic, "name">), ids: ids.filter((id) => c[`dg/e/${id}`] === k) })),
    areas: Object.fromEntries(under(c, "dg/a/")) as ReportDigest["areas"], steps: rows("s", (d) => d.steps), open: rows("o", (d) => d.open),
    ...(state === "off" ? { off: true as const } : state === "ok" && ok ? { ok } : {}),
  };
}
