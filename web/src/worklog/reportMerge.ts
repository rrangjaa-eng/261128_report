// 확정 전 업무 보고서를 고친 칸마다 합치는 규칙. 통째로 한쪽을 고르면 다른 PC에서 고친 것이 사라진다(2026-12-28).
// 보고서를 칸 주소 → 값으로 펴고, 고친 칸에만 고친 때를 적어(Report.cells) 칸마다 나중 것을 남긴다. 견주는 규칙은 설정·결산 답과 같은 것(server/value-sync.mjs mergeCells)을 쓴다.
// 칸: edit/<줄> 고친 문장 · pick/<업무> 체크함·풀음 · duty/<역할> 대표용 첫 장 · off 요약 글을 쓰지 않음 · dg/… 요약 글(아래 digestCells) · order/pick 직접 바꾼 차례.
// 요약 글의 칸은 두 벌을 따로 지닌다: dg/… = 받은 초안과 거기서 고친 것, my/… = 초안 없이 직접 쓴 것. 보이는 글은 두 벌에서 칸마다 나중 것이다(view).
// 한 벌로 섞으면 어느 칸이 직접 쓴 것인지 알 수 없어, 그 초안이 더 나중 초안에 질 때 직접 쓴 글까지 함께 사라진다.
// 보고서에 안 보이는 칸도 버리지 않는다(Report.hold): 지운 주제의 글과 일지를 버리면, 그 주제가 살아 있는 다른 PC와 합칠 때 옛 내용이 새것으로 보인다.
import { mergeCells } from "../../../server/value-sync.mjs";
import { digestFor, digestOf, NEW_TOPIC, ownDigest, type Digest, type ReportDigest } from "./digest";
import { storedReport, type Item, type ItemEdit, type Report, type Stamps, type Worklog } from "./model";

type Cells = Record<string, unknown>;
type Group = "t" | "s" | "o";
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** 앞말(p)이 붙은 칸들을 앞말 없이. */
const under = (c: Cells, p: string) => Object.entries(c).filter(([k]) => k.startsWith(p)).map(([k, v]) => [k.slice(p.length), v] as const);
const drop = <T>(c: Record<string, T>, f: (p: string) => boolean) => Object.fromEntries(Object.entries(c).filter(([p]) => !f(p)));
const some = <K extends string, T extends object>(k: K, v: T) => (Object.keys(v).length ? { [k]: v } as Record<K, T> : {});
const latest = (...xs: (string | undefined)[]) => xs.reduce<string>((a, x) => (x && x > a ? x : a), "");

/** 요약 글의 주제(t)·절차(s)·남은 일(o)과 그 안의 칸. */
const FIELDS: Record<Group, readonly string[]> = { t: ["name", "title", "what", "mean", "books"], s: ["id", "text"], o: ["id", "what", "left"] };
const GROUPS = Object.keys(FIELDS) as Group[];
const rowsOf = (d: ReportDigest | null, g: Group): readonly { k?: string }[] => (!d ? [] : g === "t" ? d.topics : g === "s" ? d.steps : d.open);
type Layer = "dg" | "my";
const LAYERS: readonly Layer[] = ["dg", "my"];
/** 요약 글의 칸 주소를 그 벌의 주소로. */
const onto = (l: Layer, p: string) => l + p.slice(2);
/** 칸이 아니라 그 벌에 대한 기록: 직접 바꾼 차례(dg/order/…)와, 칸마다의 때 없이 저장된 글이면 그 글이 언제 것인지(dg/from, fromAt). */
const isNote = (p: string) => /^..\/(order\/|from$)/.test(p);
const isDraft = (p: string) => p.startsWith("dg/"), isDigest = (p: string) => isDraft(p) || p.startsWith("my/");
/** 글을 새로 적을 때 들어갈 벌. */
const layerOf = (d: Digest | null): Layer => (d && ownDigest(d) ? "my" : "dg");

/** 요약 글의 칸: dg/<t·s·o>/<열쇠> 있음 · dg/f/<t·s·o>/<열쇠>/<칸> · dg/e/<일지> = 든 주제 · dg/sum/<자리> · dg/a/<분야> · dg/state 확인한 때. 이 밖에 dg/order/<t·s·o> 직접 바꾼 차례와 dg/touched 마지막으로 고친 때. */
function digestCells(d: ReportDigest): Cells {
  const out: Cells = {};
  d.sum.forEach((x, i) => { if (x) out[`dg/sum/${i}`] = x; });
  for (const g of GROUPS) for (const x of rowsOf(d, g) as readonly Record<string, unknown>[]) {
    out[`dg/${g}/${x.k}`] = true;
    for (const f of FIELDS[g]) { const v = x[f]; if (Array.isArray(v) ? v.length : v) out[`dg/f/${g}/${x.k}/${f}`] = Array.isArray(v) ? [...v].sort() : v; }
  }
  for (const t of d.topics) for (const id of t.ids) out[`dg/e/${id}`] = t.k;
  for (const [a, x] of Object.entries(d.areas)) out[`dg/a/${a}`] = x;
  if (d.ok) out["dg/state"] = d.ok;
  return out;
}
/** 이 칸이 딸린 주제·절차·남은 일의 칸. 그것이 지워졌으면 이 칸은 지운 것이 아니라 함께 안 보이는 것이다. */
const ownerOf = (p: string, v: unknown) => (p.startsWith("dg/f/") ? `dg/${p.slice(5, p.lastIndexOf("/"))}` : p.startsWith("dg/e/") ? `dg/t/${String(v)}` : null);
/** 요약 글이 아닌 칸. 「쓰지 않기」는 글이 아니라 보고서에 대한 것이라, 어느 초안에서 눌렀든 남는다. */
function plainCells(r: Report, d: ReportDigest | null): Cells {
  const out: Cells = {};
  for (const [k, e] of Object.entries(r.edits)) out[`edit/${k}`] = e;
  for (const k of r.pickOff ?? []) out[`pick/${k}`] = "off";
  for (const k of r.picks ?? []) out[`pick/${k}`] = "on";
  for (const [k, ids] of Object.entries(r.dutyPicks ?? {})) out[`duty/${k}`] = ids;
  if (d?.off) out.off = true;
  return out;
}

/** 두 벌에서 보이는 칸을 고른다: 칸마다 나중에 고친 벌, 때가 같으면 직접 쓴 것. 딸린 주제가 지워졌으면 이 칸도 안 보인다. 돌려주는 것은 칸(dg/… 주소)과 그 칸이 온 벌. */
function view(c: Cells, s: Stamps): { c: Cells; from: Record<string, Layer> } {
  const out: Cells = {}, from: Record<string, Layer> = {}, drafted = Object.keys(c).some(isDraft);
  const all = [...new Set(Object.keys(c).filter(isDigest).map((p) => onto("dg", p)))], time = (p: string) => s[p]?.at ?? "";
  for (const own of [false, true]) for (const p of all) {   // 주제·절차·남은 일이 보이는지부터 정하고, 거기 딸린 칸을 본다
    if ((ownerOf(p, "") !== null) !== own) continue;
    const my = onto("my", p);
    if (p === "dg/state" && drafted && !(p in c)) continue;   // 직접 쓴 글만 확인한 것은 함께 실린 초안까지 확인한 것이 아니다
    const l: Layer = my in c && !(p === "dg/state" && drafted) && (!(p in c) || time(my) >= time(p)) ? "my" : "dg", v = c[onto(l, p)], o = ownerOf(p, v);
    if (o === null || o in out) { out[p] = v; from[p] = l; }
  }
  return { c: out, from };
}

/** 차례: 직접 바꾼 차례(said)에 든 것 먼저, 나머지는 초안에서의 차례 → 더한 차례. 칸의 값과 때만 보므로 어느 PC에서 어떤 순서로 합쳐도 같다. */
function arrange(keys: readonly string[], order: unknown, at: (k: string) => string = () => ""): string[] {
  const said = new Map(((order as string[] | undefined) ?? []).map((k, i) => [k, i])), first = (k: string) => (/^\d+$/.test(k) ? +k : Infinity);
  const by = <T extends string | number>(a: T, b: T) => (a < b ? -1 : a > b ? 1 : 0);
  return [...keys].sort((a, b) => by(said.get(a) ?? Infinity, said.get(b) ?? Infinity) || by(first(a), first(b)) || by(at(a), at(b)) || by(a, b));
}
const pickAt = (s: Stamps) => (k: string) => s[`pick/${k}`]?.at ?? "";
/** 보고서에 놓인 차례가 위 규칙의 차례와 다르면(직접 바꿈) 그 차례를 적는다. */
function keepOrder(r: Report, d: ReportDigest | null, c: Cells, s: Stamps, at: (p: string) => string) {
  const put = (p: string, now: readonly string[], rule: string[]) => { if (!same(rule, now)) { s[p] = { at: at(p) }; c[p] = [...now]; } };
  put("order/pick", r.picks ?? [], arrange(r.picks ?? [], c["order/pick"], pickAt(s)));
  const v = view(c, s).c;
  for (const g of GROUPS) { const now = rowsOf(d, g).map((x) => x.k!); put(onto(layerOf(d), `dg/order/${g}`), now, arrange(now, v[`dg/order/${g}`])); }
}
/** 보고서에 안 보이는 칸: 차례, 딸린 주제가 지워진 것, 다른 벌에 가린 것. */
function hidden(c: Cells, s: Stamps): Cells {
  const { from } = view(c, s);
  return Object.fromEntries(Object.entries(c).filter(([p]) => (isDigest(p) ? isNote(p) || from[onto("dg", p)] !== p.slice(0, 2) : p.startsWith("order/"))));
}
/** 저장된 보고서 → 두 벌의 모든 칸. 보이는 칸은 때를 적은 벌의 것이고, 때가 없으면 받은 초안 그대로다. */
function allCells(r: Report, d: ReportDigest | null, s: Stamps): Cells {
  const out: Cells = { ...plainCells(r, d), ...r.hold }, own = layerOf(d) === "my";
  if (d) for (const [p, v] of Object.entries(digestCells(d))) { const my = onto("my", p); out[own || (s[my] && !s[my].del && !(my in out)) ? my : p] = v; }
  return out;
}
/** 언제 고쳤는지 모르는 예전 값의 때: 저장본의 때를 적되, 앞에 0을 붙여 때를 적은 어떤 값보다도 앞선다(server/value-sync.mjs pickSide 와 같은 뜻). */
const old = (at: string) => `0${at}`, dated = (at: string) => at.replace(/^0/, "");
/** 열쇠나 칸마다의 때 없이 저장된 글이 언제 것인지(칸 <벌>/from): 0+때 = 칸마다의 때가 생기기 전의 글, 2+때 = 그 뒤에 옛 창(배포 전에 열어 둔 화면)이 고친 글. 칸마다 때를 적은 글(1)은 그 사이다. */
const lateFrom = (at: string) => `2${at}`, fromAt = (from: string) => (from.startsWith("0") ? from : from.slice(1));
/** 옛 창이 이 요약 글을 고쳤는가: 칸의 때는 있는데 열쇠가 없거나, 적힌 어느 때보다 나중에 고친 글이다. 옛 창은 모르는 칸(cells·hold)을 그대로 되돌려 보내므로, 거기 적힌 것은 이 글의 것이 아니다. */
const byOldWindow = (r: Report, d: ReportDigest, s: Stamps) => LAYERS.some((l) => s[`${l}/touched`])
  && (GROUPS.some((g) => rowsOf(r.digest ?? null, g).some((x) => !x.k)) || d.touched > dated(latest(...Object.entries(s).filter(([p]) => isDigest(p)).map(([, x]) => x.at))));
/** 저장된 보고서 → 모든 칸과 그 고친 때. 칸마다의 때 없이 저장된 글(2026-12-28 앞의 저장본, 옛 창이 고친 글)은 여기서 한 번 때를 붙인다: 합칠 때마다 보고서 전체의 때로 가리면, 합친 뒤에는 그 때가 바뀌어 합치는 차례에 따라 결과가 달라진다. 고칠 때도 합칠 때도 이것부터 거친다. */
function cellsOf(r: Report, d: ReportDigest | null): { c: Cells; s: Stamps } {
  const was = old(lastAt(r)), L = layerOf(d), late = !!d && byOldWindow(r, d, r.cells ?? {}), lump = late || (!!d?.touched && !LAYERS.some((l) => r.cells?.[`${l}/touched`]));
  const s: Stamps = lump ? drop(r.cells ?? {}, isDigest) : { ...r.cells }, from = `${L}/from`;
  if (lump) s[`${L}/touched`] = { at: late ? d!.touched : old(d!.touched), del: true };
  if (late && L === "dg") for (const p of [...Object.keys(r.cells ?? {}), ...Object.keys(r.hold ?? {})]) if (p.startsWith("my/") && !isNote(p)) s[p] = { at: d!.touched, del: true };   // 옛 창의 글은 두 벌을 한 벌로 편 것이다. 버리기만 하면 다른 PC에 남은 직접 쓴 글이 새것처럼 다시 붙는다
  if (late && (d!.off || s.off)) s.off = { at: d!.touched, ...(d!.off ? {} : { del: true }) };
  for (const p of Object.keys(plainCells(r, d))) if (!p.startsWith("edit/") && !s[p]) s[p] = { at: was };
  const c = allCells(lump ? { ...r, hold: drop(r.hold ?? {}, isDigest) } : r, d, s); if (lump) c[from] = late ? lateFrom(d!.touched) : old(d!.touched);
  if (c[from]) for (const p of Object.keys(c)) if (p.startsWith(`${L}/`) && !isNote(p) && !s[p]) s[p] = { at: fromAt(String(c[from])) };   // 저장할 때 뺀 때(thin)
  keepOrder(r, d, c, s, () => was);
  return { c, s };
}
/** 저장할 때는 글 전체에 같은 때(<벌>/from)를 칸마다 되풀이해 적지 않는다. 일지마다 한 칸이라 연간 보고서가 세 배로 커진다. 읽을 때 cellsOf 가 되살린다. */
const thin = (s: Stamps, c: Cells, L: Layer) => { const from = c[`${L}/from`]; return !from ? s : drop(s, (p) => p.startsWith(`${L}/`) && !isNote(p) && p in c && s[p]!.at === fromAt(String(from))); };

/** 이 칸에 앞서 적힌 때보다 늘 뒤인 때. 시계가 느린 PC에서 나중에 고친 것이 지지 않게 한다. */
const after = (at: string, was: string) => { const t = Date.parse(was); return at > was || Number.isNaN(t) ? at : new Date(t + 1).toISOString(); };

/** 고친 칸마다 고친 때를 적는다. was = 화면에 보이던 보고서(받은 초안을 붙인 것): 저장본에 글이 없던 것과 견주면 손대지 않은 칸까지 모두 고친 것이 된다. */
export function stampReport(was: Report | undefined, now: Report, at: string): Report {
  const { cells: _c, hold: _h, ...next } = now;
  if (now.confirmed) { const { seen: _s, ...done } = next; return done; }
  if (!was) return next;
  const wd = digestOf(was), nd = digestOf(now), kept = !!wd && wd.at === nd?.at, L = layerOf(nd);
  const { c: had, s: cells } = cellsOf(was, wd), edits = { ...now.edits };
  const before = { ...cells }, wasAt = (p: string) => latest(...(isDigest(p) ? LAYERS.map((l) => before[onto(l, p)]?.at) : [before[p]?.at]), p.startsWith("edit/") ? (had[p] as ItemEdit | undefined)?.at : undefined), later = (p: string) => after(at, wasAt(p));
  // 다른 초안으로 바꾼 것: 앞 초안의 칸은 뜻이 없으니 떼고, 직접 쓴 글은 지운 것으로 적는다(다른 PC에 남은 것이 되돌아오지 않게). 받은 초안이 새 바탕이다.
  if (!kept) {
    for (const o of [cells, had]) for (const p of Object.keys(o)) if (isDraft(p)) delete o[p];
    for (const p of Object.keys(had)) if (isDigest(p) && !p.endsWith("/from")) { delete had[p]; cells[p] = { at: later(p), del: true }; }
    if (nd && L === "dg") Object.assign(had, digestCells(nd));
  }
  const v = view(had, cells), cur = nd ? digestCells(nd) : {}, out = { ...had };
  const rowAt = (o: string): Layer => v.from[o] ?? L;   // 주제·절차·남은 일이 든 벌
  const touch = (o: string | null) => { if (o && o in cur) cells[onto(rowAt(o), o)] = { at: later(o) }; };
  for (const p of new Set([...Object.keys(v.c), ...Object.keys(cur)])) {
    const x = v.c[p], y = cur[p], owner = ownerOf(p, x);
    if (isNote(p) || same(x, y)) continue;
    if (y === undefined && owner && !(owner in cur)) continue;   // 주제를 통째로 지운 것: 그 주제 한 칸만 지운 것이다
    if (y === undefined) for (const l of LAYERS) { const q = onto(l, p); if (q in out) { delete out[q]; cells[q] = { at: later(p), del: true }; } }
    else {
      const to = p.startsWith("dg/e/") ? rowAt(ownerOf(p, y)!) : v.from[p] ?? (owner ? rowAt(owner) : L), other = onto(v.from[p] ?? to, p);
      if (other !== onto(to, p)) { delete out[other]; cells[other] = { at: later(p), del: true }; }   // 다른 벌의 주제로 옮긴 일지
      out[onto(to, p)] = y; cells[onto(to, p)] = { at: later(p) };
    }
    // 비우거나 뺀 것도 그 주제를 고친 것이다: 다른 PC에서 먼저 지웠어도 나중에 고친 주제는 남는다.
    touch(owner); touch(ownerOf(p, y));
  }
  if (nd?.touched && nd.touched !== wd?.touched) cells[`${L}/touched`] = { at: later("dg/touched"), del: true };
  const plain = plainCells(now, nd), moved = new Set(Object.values(now.edits).map((e) => JSON.stringify(e)));
  for (const p of new Set([...Object.keys(had).filter((k) => !isDigest(k) && !k.startsWith("order/")), ...Object.keys(plain)])) {
    const x = had[p], y = plain[p];
    if (same(x, y)) continue;
    if (y === undefined) delete out[p]; else out[p] = y;
    if (!p.startsWith("edit/")) { cells[p] = { at: later(p), ...(y === undefined ? { del: true } : {}) }; continue; }
    const e = (y ?? x) as ItemEdit, prev = wasAt(p);
    if (y === undefined) cells[p] = { at: moved.has(JSON.stringify(e)) ? e.at : later(p), del: true };   // 줄 열쇠만 바뀐 것(draft.ts followEdits)은 새로 고친 것이 아니다
    else { if (e.at <= prev) edits[p.slice(5)] = { ...e, at: after(e.at, prev) }; delete cells[p]; }   // 고친 문장은 제 때(at)를 지닌다
  }
  // 「쓰지 않기」와 「확인했음」은 서로를 무른다: 두 PC에서 따로 눌렀으면 나중에 누른 것. 글을 고칠 때도 확인한 때(ok)는 새로 적히므로, 없던 확인이 생긴 것만 누른 것이다.
  if (nd?.off && !wd?.off) cells[`${L}/state`] = { at: later("dg/state"), del: true };
  if (nd?.ok && !wd?.ok) cells.off = { at: later("off"), del: true };
  keepOrder(now, nd, out, cells, later);
  return { ...next, edits, ...(nd ? { digest: nd } : {}), ...some("cells", thin(cells, out, L)), ...some("hold", hidden(out, cells)) };
}
/** 화면이 보고서를 저장하는 길은 모두 여기를 지난다(ui.ts setReport). briefs = 받은 요약 글 초안. */
export function putReport(wl: Worklog, x: Report, briefs: readonly Digest[], at: string): Worklog {
  const was = wl.reports.find((r) => r.id === x.id), r = storedReport(stampReport(was && shownReport(was, briefs), x, at));
  return { ...wl, reports: was ? wl.reports.map((y) => (y.id === r.id ? r : y)) : [...wl.reports, r] };
}
/** 화면에 보이는 보고서: 둔 글이 없으면 받은 초안을 붙인다. */
export const shownReport = (r: Report, briefs: readonly Digest[]): Report => { const { digest } = digestFor(r, briefs); return digest ? { ...r, digest } : r; };

/** 마지막으로 만들거나 고친 때. dutyAt 은 칸마다의 때가 없던 저장본(2026-12-28 앞)의 칸. */
const lastAt = (r: Report) => latest(r.generatedAt, r.dutyAt, r.digest?.touched, ...Object.values(r.edits).map((e) => e.at), ...Object.values(r.cells ?? {}).map((s) => s.at));
/** 견줄 때 쓰는 칸과 그 고친 때. */
function side(r: Report) {
  const d = digestOf(r), { c, s } = cellsOf(r, d);
  for (const [k, e] of under(c, "edit/")) s[`edit/${k}`] = { at: (e as ItemEdit).at };
  return { r, d, c, s };
}
type Side = ReturnType<typeof side>;
/** 이 벌의 글이 어느 글에서 왔는지. 다르면 섞지 않고 큰 쪽을 쓴다: 나중에 쓴 초안, 같은 초안이면 옛 창이 고친 글 → 칸마다의 때가 있는 글 → 예전 글, 같은 갈래면 나중에 고친 것(열쇠 없는 글에는 주제의 열쇠가 없어 무엇이 같은 주제인지 알 수 없다). 지웠어도 지운 글의 것이다. 이 벌이 없으면 빈 글자. */
const source = ({ d, c, s }: Side, l: Layer) => { const from = c[`${l}/from`], age = from ? String(from) : "1"; return l === "dg" ? (d && !ownDigest(d) ? `${d.at} ${age}` : "") : [c, s].some((x) => Object.keys(x).some((p) => p.startsWith("my/"))) ? age : ""; };

/** 확정 전 보고서 둘을 합친다. 어느 쪽을 먼저 주어도 결과가 같다. */
export function mergeDrafts(x: Report, y: Report): Report {
  const rank = (f: (r: Report) => string) => { const [p, q] = [f(x), f(y)]; return p > q || (p === q && JSON.stringify(x) >= JSON.stringify(y)) ? [x, y] as const : [y, x] as const; };
  const [a, b] = rank(lastAt), [made] = rank((r) => r.generatedAt + (r.seen ?? "")), A = side(a), B = side(b);
  // 서로 다른 초안에서 고친 글은 섞지 않는다: 나중에 쓴 초안이 이긴다. 초안 없이 직접 쓴 글은 어느 초안과도 칸마다 합친다.
  for (const l of LAYERS) { const p = source(A, l), q = source(B, l); if (p && q && p !== q) { const lost = p > q ? B : A; lost.c = drop(lost.c, (k) => k.startsWith(`${l}/`)); lost.s = drop(lost.s, (k) => k.startsWith(`${l}/`)); } }
  const c = A.c, s: Stamps = { ...A.s };
  mergeCells(c, B.c, "", A.s, B.s, s);
  const picked = (v: string) => arrange(under(c, "pick/").filter(([, x]) => x === v).map(([k]) => k), c["order/pick"], pickAt(s)), picks = picked("on"), off = picked("off");
  // 고친 줄의 근거는 남은 고침을 적은 쪽의 것, 나머지 줄은 열쇠와 근거만. 차례는 뜻이 없어 열쇠 순으로 둔다.
  const items = new Map<string, Item>(), from = new Map<string, string>();
  for (const r of [a, b]) for (const i of r.items) {
    const e = c[`edit/${i.key}`], mine = !!e && same(e, r.edits[i.key]), x = mine ? i : { key: i.key, sec: i.sec, text: "", refs: i.refs }, w = `${mine ? 1 : 0}${JSON.stringify(x)}`;
    if (w > (from.get(i.key) ?? "")) { items.set(i.key, x); from.set(i.key, w); }
  }
  const digest = digestFrom([A.d, B.d].flatMap((d) => d ?? []), c, s);
  const { picks: _p, pickOff: _o, dutyPicks: _d, digest: _g, cells: _c, hold: _h, seen: _s, ...rest } = a;
  return storedReport({
    ...rest, items: [...items.values()].sort((p, q) => (p.key < q.key ? -1 : 1)), edits: Object.fromEntries(under(c, "edit/")) as Report["edits"], generatedAt: made.generatedAt, ...(made.seen !== undefined ? { seen: made.seen } : {}),
    ...(picks.length ? { picks } : {}), ...(off.length ? { pickOff: off } : {}), ...some("dutyPicks", Object.fromEntries(under(c, "duty/")) as Record<string, string[]>),
    ...(digest ? { digest } : {}), ...some("cells", drop(thin(s, c, layerOf(digest)), (p) => p.startsWith("edit/") && p in c)), ...some("hold", hidden(c, s)),
  });
}
/** 합친 칸 → 요약 글. */
function digestFrom(ds: readonly ReportDigest[], all: Cells, s: Stamps): ReportDigest | null {
  const [d] = [...ds].sort((a, b) => Number(ownDigest(a)) - Number(ownDigest(b)) || (a.at < b.at ? 1 : -1)); if (!d) return null;
  const { c } = view(all, s), state = c["dg/state"];
  const rows = (g: Group, blank: object) => arrange(under(c, `dg/${g}/`).map(([k]) => k), c[`dg/order/${g}`]).map((k) => ({ k, ...blank, ...Object.fromEntries(under(c, `dg/f/${g}/${k}/`)) }));
  const ids = under(c, "dg/e/").sort(([x], [y]) => (x < y ? -1 : 1)), sum = under(c, "dg/sum/");
  return {
    kind: d.kind, start: d.start, at: d.at, touched: dated(latest(...Object.entries(s).filter(([p]) => isDigest(p)).map(([, x]) => x.at))),
    sum: Array.from({ length: Math.max(0, ...sum.map(([i]) => +i + 1)) }, (_, i) => String(c[`dg/sum/${i}`] ?? "")),
    topics: rows("t", { name: NEW_TOPIC }).map((t) => ({ ...t, ids: ids.filter(([, k]) => k === t.k).map(([id]) => id) })) as ReportDigest["topics"],
    areas: Object.fromEntries(under(c, "dg/a/")), steps: rows("s", { id: "", text: "" }) as ReportDigest["steps"], open: rows("o", { id: "", what: "", left: "" }) as ReportDigest["open"],
    ...(state ? { ok: String(state) } : {}), ...(all.off ? { off: true as const } : {}),
  };
}
