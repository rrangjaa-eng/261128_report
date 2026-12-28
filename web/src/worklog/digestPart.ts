// 월간·연간 업무 보고의 요약 글(digest.ts)을 확인하고 고치는 칸. 그리기와 바꾸는 규칙만 있고, 저장과 누르기는 ui.ts.
// 폼의 칸 이름(모두 다르다: 다시 그릴 때 적던 값을 이름으로 되살린다 formKeep.ts): sum.<차례> · t.<차례>.k|name|title|what|mean|ids|books.<차례> · a.<분야> · s.<차례>.id|text · o.<차례>.id|what|left. 찾기 칸은 q.<넣을 곳>(저장 안 함).
import { say } from "../calc/how";
import { cnt } from "../calc/money";
import { seoulDayOf } from "../calc/util";
import { findWords, hasWords } from "../find";
import { esc } from "../report/format";
import { md } from "./aggregate";
import { MAX, NEW_TOPIC, readDigest, type Digest, type ReportDigest, type Topic } from "./digest";
import { AREAS, newId, type Entry } from "./model";

export interface DigestBox { id: string /* 보고서 */; digest: ReportDigest | null; newer: Digest | null; entries: readonly Entry[] /* 이 기간의 일지 */; books: readonly string[] /* 이 기간 장부 적요 */; edit: boolean; folds: ReadonlySet<string>; kind: "month" | "year" }
/** at = 넣거나 바꿀 곳: t.<주제 차례> · s(절차) · o(남은 일) · s.<차례> · o.<차례>. */
export interface DigestAct { act: "in" | "out" | "add" | "up" | "down" | "del"; at?: string; ids?: string[] }

const FOUND = 30;
const btn = (act: string, label: string, c = "link-btn", more = "") => `<button type="button" class="${c}" data-dg="${act}"${more}>${label}</button>`;
const line = (name: string, value: string, max: number, label: string) => `<label class="wl-dgf"><span>${label}</span><input name="${name}" value="${esc(value)}" maxlength="${max}"></label>`;
const area = (name: string, value: string, max: number, label: string, rows: number) => `<label class="wl-dgf"><span>${label}</span><textarea name="${name}" rows="${rows}" maxlength="${max}">${esc(value)}</textarea></label>`;
const at = (x: string) => ` data-at="${x}"`;
const finder = (to: string, label: string) => `<label class="wl-dgf"><span>${label}</span><input type="search" name="q.${to}" data-dgq="${to}" placeholder="일지에 적은 말로 찾기" autocomplete="off"></label><ul class="wl-dgl" data-dgr="${to}"></ul>`;

/** 찾은 일지 목록. 낱말이 모두 든 것만, 이미 그 주제에 든 것은 뺀다. */
export function findRows(d: Digest, to: string, q: string, entries: readonly Entry[]): string {
  const words = findWords(q); if (!words.length) return "";
  const [k, i] = to.split("."), mine = new Set(k === "t" ? d.topics[+i!]?.ids : (k === "s" ? d.steps : d.open).map((x) => x.id)), where = new Map(k === "t" ? d.topics.flatMap((t) => t.ids.map((id) => [id, t.name] as const)) : []);
  const hit = entries.filter((e) => !mine.has(e.id) && hasWords(e.text, words)), shown = hit.slice(0, FOUND);
  if (!hit.length) return `<li class="meta">찾은 일지 없음</li>`;
  const all = k === "t" && shown.length > 1 ? `<li>${btn("in", `${hit.length > FOUND ? "보이는 " : ""}${cnt(shown.length)}건 모두 넣기`, "link-btn", `${at(to)} data-ids="${esc(JSON.stringify(shown.map((e) => e.id)))}"`)}${hit.length > FOUND ? ` <span class="meta">${cnt(hit.length - FOUND)}건 더 있음 · 더 쳐서 줄이세요</span>` : ""}</li>` : "";
  return all + shown.map((e) => `<li>${btn("in", "넣기", "link-btn", `${at(to)} data-ids="${esc(JSON.stringify([e.id]))}"`)} ${md(e.date)} ${esc(e.text)}${where.has(e.id) ? ` <span class="meta">지금 「${esc(where.get(e.id)!)}」</span>` : ""}</li>`).join("");
}

function topicHtml(t: Topic, i: number, x: DigestBox, by: ReadonlyMap<string, Entry>): string {
  const p = `t.${i}`, rows = t.ids.flatMap((id) => by.get(id) ?? []).sort((a, b) => a.date.localeCompare(b.date)), books = [...new Set([...x.books, ...(t.books ?? [])])], n = x.digest!.topics.length;
  return `<li class="wl-dgt"><input type="hidden" name="${p}.k" value="${esc(t.k ?? "")}"><input type="hidden" name="${p}.ids" value="${esc(JSON.stringify(t.ids))}">
<div class="wl-dgh">${line(`${p}.name`, t.name, MAX.name, "주제 이름")}<span class="wl-acts">${i ? btn("up", "↑", "link-btn", `${at(p)} aria-label="${esc(t.name)} 위로"`) : ""}${i < n - 1 ? btn("down", "↓", "link-btn", `${at(p)} aria-label="${esc(t.name)} 아래로"`) : ""}${btn("del", "주제 지우기", "link-btn", at(p))}</span></div>
${line(`${p}.title`, t.title ?? "", MAX.title, "1쪽 제목")}${area(`${p}.what`, t.what ?? "", MAX.what, "한 일", 3)}${area(`${p}.mean`, t.mean ?? "", MAX.mean, "의미", 2)}
${books.length ? `<div class="wl-dgf"><span>장부 수익</span><div>${books.map((b, j) => `<label class="ed-check"><input type="checkbox" name="${p}.books.${j}" value="${esc(b)}"${t.books?.includes(b) ? " checked" : ""}> ${esc(b)}</label>`).join(" ")}</div></div>` : ""}
<details data-fold="글${p}"${x.folds.has(`글${p}`) ? " open" : ""}><summary>든 일지 ${cnt(rows.length)}건 · 넣기·빼기</summary>${finder(p, "찾아 넣기")}<ul class="wl-dgl">${rows.map((e) => `<li>${btn("out", "빼기", "link-btn", `${at(p)} data-ids="${esc(JSON.stringify([e.id]))}"`)} ${md(e.date)} ${esc(e.text)}</li>`).join("")}</ul></details></li>`;
}
function formHtml(x: DigestBox, d: Digest): string {
  const by = new Map(x.entries.map((e) => [e.id, e])), year = x.kind === "year", areas = AREAS.filter((a) => d.areas[a] || x.entries.some((e) => e.area === a));
  const day = (id: string) => (by.has(id) ? md(by.get(id)!.date) : "없는 일지");
  const row = (k: "s" | "o", i: number, { k: key = "", id }: { k?: string; id: string }, cells: string) => `<li><input type="hidden" name="${k}.${i}.k" value="${esc(key)}"><input type="hidden" name="${k}.${i}.id" value="${esc(id)}"><b>${day(id)}</b>${cells}${btn("del", "지우기", "link-btn", at(`${k}.${i}`))}</li>`;
  return `<form class="wl-dg" data-keep="digest-${esc(x.id)}">
<h3>요약 문장</h3>${Array.from({ length: MAX.sums }, (_, i) => line(`sum.${i}`, d.sum[i] ?? "", MAX.sum, `${i + 1}`)).join("")}
<h3>큰일 묶음 ${cnt(d.topics.length)}개</h3><p class="meta">${say("「1쪽 제목」과 「한 일」을 적은 주제가 1쪽 주요 업무에 차례대로 실립니다. 건수·기간·금액은 사이트가 셉니다.")}</p>
<ol class="wl-dgs">${d.topics.map((t, i) => topicHtml(t, i, x, by)).join("")}</ol>${d.topics.length < MAX.topics ? `<p>${btn("add", "주제 더하기", "tool-btn")}</p>` : ""}
${areas.length ? `<h3>분야마다 주로 한 일</h3>${areas.map((a) => line(`a.${a}`, d.areas[a] ?? "", MAX.area, a)).join("")}` : ""}
<h3>${year ? "절차 개선" : "새로 정하거나 바꾼 것"}</h3><ul class="wl-dgr">${d.steps.map((s, i) => row("s", i, s, `<input name="s.${i}.text" value="${esc(s.text)}" maxlength="${MAX.step}" aria-label="바꾼 것">`)).join("")}</ul>${d.steps.length < MAX.steps ? finder("s", "일지에서 더하기") : ""}
${year ? `<h3>아직 끝나지 않은 일</h3><ul class="wl-dgr">${d.open.map((o, i) => row("o", i, o, `<input name="o.${i}.what" value="${esc(o.what)}" maxlength="${MAX.open}" aria-label="일"><input name="o.${i}.left" value="${esc(o.left)}" maxlength="${MAX.left}" aria-label="남은 것" placeholder="남은 것">`)).join("")}</ul>${d.open.length < MAX.opens ? finder("o", "일지에서 더하기") : ""}` : d.open.map((o, i) => `<input type="hidden" name="o.${i}.k" value="${esc(o.k ?? "")}"><input type="hidden" name="o.${i}.id" value="${esc(o.id)}"><input type="hidden" name="o.${i}.what" value="${esc(o.what)}"><input type="hidden" name="o.${i}.left" value="${esc(o.left)}">`).join("")}</form>`;
}
/** 보고서 위의 상태 한 줄과, 「고치기」를 누르면 펼쳐지는 칸. */
export function digestBox(x: DigestBox): string {
  const d = x.digest, edit = btn("edit", x.edit ? "고치기 끝" : d ? "고치기" : "직접 쓰기", "link-btn", ` aria-pressed="${x.edit}"`);
  const fresh = x.newer ? `<span>새 초안이 있습니다</span>${btn("fresh", "새 초안으로 바꾸기")}` : "";
  const state = !d ? `<b>요약 글 없음</b><span>일지와 장부에서 센 것만 싣습니다.</span>${edit}`
    : d.off ? `<b>요약 글 쓰지 않음</b>${fresh}${btn("on", "다시 쓰기")}`
    : d.ok ? `<b>요약 글 확인함</b><span>${md(seoulDayOf(d.ok))}</span>${fresh}${edit}${btn("off", "쓰지 않기")}`
    : `<b>요약 글 초안</b><span>노란 글은 확인 전에는 확정본에 들어가지 않습니다.</span>${btn("ok", "확인했음", "tool-btn primary")}${fresh}${edit}${btn("off", "쓰지 않기")}`;
  return `<div class="rv-check wl-dgbar no-print">${state}</div>${x.edit && !d?.off ? `<section class="report-edits no-print"><h2>요약 글 고치기</h2>${formHtml(x, d ?? { ...EMPTY, kind: x.kind })}</section>` : ""}`;
}
const EMPTY: Omit<Digest, "kind"> = { start: "", at: "", sum: [], topics: [], areas: {}, steps: [], open: [] };

/** 폼에 적힌 것 → 글. 종류·첫날·쓴 때는 base 의 것. 비운 줄도 차례대로 두고, 저장할 때(takeDigest) 빠진다. */
export function digestFromForm(base: Digest, f: FormData): Digest {
  const s = (k: string) => String(f.get(k) ?? ""), names: string[] = [];
  f.forEach((_, n) => names.push(n));
  const nth = (k: string) => [...new Set(names.filter((n) => n.startsWith(`${k}.`)).map((n) => +n.split(".")[1]!))].sort((a, b) => a - b);
  const ids = (v: string): unknown => { try { return JSON.parse(v); } catch { return []; } };
  const under = (k: string) => names.filter((n) => n.startsWith(`${k}.`)).map(s);
  return readDigest({ kind: base.kind, start: base.start, at: base.at, sum: under("sum"),
    topics: nth("t").map((i) => ({ k: s(`t.${i}.k`), name: s(`t.${i}.name`), title: s(`t.${i}.title`), what: s(`t.${i}.what`), mean: s(`t.${i}.mean`), ids: ids(s(`t.${i}.ids`)), books: under(`t.${i}.books`) })),
    areas: Object.fromEntries(AREAS.map((a) => [a, s(`a.${a}`)])),
    steps: nth("s").map((i) => ({ k: s(`s.${i}.k`), id: s(`s.${i}.id`), text: s(`s.${i}.text`) })), open: nth("o").map((i) => ({ k: s(`o.${i}.k`), id: s(`o.${i}.id`), what: s(`o.${i}.what`), left: s(`o.${i}.left`) })) }, true) ?? base;
}
/** 단추 하나의 일. 일지 하나는 한 주제에만 든다. */
export function digestAct(d: Digest, { act, at = "", ids = [] }: DigestAct, entries: readonly Entry[]): Digest {
  const [k, n] = at.split("."), i = Number(n), text = (id: string) => entries.find((e) => e.id === id)?.text ?? "", less = (xs: string[]) => xs.filter((id) => !ids.includes(id));
  if (act === "add") return { ...d, topics: [...d.topics, { k: newId("t", new Date()), name: NEW_TOPIC, ids: [] }] };
  if (act === "del") return k === "t" ? { ...d, topics: d.topics.filter((_, j) => j !== i) } : k === "s" ? { ...d, steps: d.steps.filter((_, j) => j !== i) } : { ...d, open: d.open.filter((_, j) => j !== i) };
  if (act === "in" && k === "s") return { ...d, steps: [...d.steps, ...ids.map((id) => ({ k: `@${id}`, id, text: text(id).slice(0, MAX.step) }))] };
  if (act === "in" && k === "o") return { ...d, open: [...d.open, ...ids.map((id) => ({ k: `@${id}`, id, what: text(id).slice(0, MAX.open), left: "" }))] };
  if (act === "in" || act === "out") return { ...d, topics: d.topics.map((t, j) => ({ ...t, ids: [...less(t.ids), ...(act === "in" && j === i ? ids : [])] })) };
  const to = act === "up" ? i - 1 : i + 1, ts = [...d.topics];
  if (!ts[i] || !ts[to]) return d;
  [ts[i], ts[to]] = [ts[to]!, ts[i]!];
  return { ...d, topics: ts };
}
/** 펼쳐 둔 주제 칸(글t.<차례>)을 옮기거나 지운 뒤의 차례로 바꾼다. n = 주제 수. */
export function moveFolds(folds: ReadonlySet<string>, { act, at = "" }: Pick<DigestAct, "act" | "at">, n: number): Set<string> {
  const [k, x] = at.split("."), i = Number(x), was = Array.from({ length: n }, (_, j) => j), to = act === "up" ? i - 1 : i + 1;
  if (k === "t" && act === "del") was.splice(i, 1);
  else if (k === "t" && (act === "up" || act === "down") && to >= 0 && to < n) [was[i], was[to]] = [was[to]!, was[i]!];
  return new Set([...[...folds].filter((f) => !f.startsWith("글t.")), ...was.flatMap((j, now) => (folds.has(`글t.${j}`) ? [`글t.${now}`] : []))]);
}
