// 자료 › 자료 점검(#data/checks) 표 한 장(승인 목업 2026-12-27): 내가 할 것(노란 줄) · 기다리면 맞춰지는 것 · 맞는 것. 줄을 누르면 건별 표와 처리.
// 무엇이 맞지 않는지는 점검(fromCalc.ts)이, 물어볼 것인지는 판단 결과(calc/judge.ts)가 정한다. 여기서는 읽고 묶어 그리기만 한다.
import { CHECK_INSIDE, CHECK_STATE } from "../checkState";
import { failedChecks, insideOf, judgeCheck, openFails } from "../calc/advice";
import { FIX_NAMES, isFixKind } from "../calc/fixes";
import { REOPENED, type Verdict } from "../calc/judge";
import { amt, cnt, hitWonHead, unknownNote } from "../calc/money";
import { AUTO_DONE, TODO_LABEL, WATCHING } from "./checkActs";
import { reachOf } from "./checkEvidence";
import { evidenceTable, hitTable } from "./evidenceView";
import { ftAttrs, ftSort, ftWrap } from "./filterTable";
import { chkRef, esc } from "./format";
import type { Check, ReportModel } from "./model";
import { caret, ghName, nTd, pair, sheetBox, type Span, tTd, th } from "./sheet";
import { howRows, howTable, say, sayLines, type HowRow, sayHtml } from "../calc/how";

export const CHECK_SHEET = "r-o-check";
/** 본인이 직접 정한 것(되돌리기)만 모은 점검. 견주는 점검이 아니라 옆 단추의 표로 보인다. */
const MINE = "직접 정한 것";
/** 줄 칸에 두는 글자 한도. 넘으면 첫 문장(결론)만 두고 나머지는 줄을 펼치면 문장마다 한 줄로 보인다. */
const ROW_MAX = 90;
const headOf = (note: string) => (note.length > ROW_MAX ? sayLines(note)[0]! : note);
const COLS = 6, SIDES = ["내가 할 것", "기다리면 맞춰지는 것", "맞는 것"] as const, RESULTS = { fail: 0, unknown: 1, inside: 2, ok: 3 } as const;
type Row = NonNullable<Check["rows"]>[number];

/** 줄마다의 처리 단추(고치기·되돌리기·파일 업로드·지금 모으기·확인함·다시 열기·할 일로). 「보기」는 첫 칸 글이라 여기 없다. */
function actsOf(r: Row, cls: string): string[] {
  const s = (k: string) => esc(String(r[k] ?? "")), [kind = "", ...k] = String(r._fix ?? r._undo ?? "").split("|"), key = esc(k.join("|")), pri = cls === "link-btn" ? `${cls} pri` : cls;
  return [
    r._undo ? `<button type="button" class="${cls}" data-undo="${esc(kind)}" data-key="${key}">되돌리기</button>` : r._fix ? `<button type="button" class="${pri}" data-fix="${esc(kind)}" data-key="${key}">${isFixKind(kind) ? FIX_NAMES[kind].act : "수정"}</button>` : "",
    r._upload ? `<label class="${pri}">파일 업로드<input type="file" hidden multiple accept=".xlsx,.xls,.csv" data-upload="${s("_upload")}"></label>` : "",
    r._collect ? `<button type="button" class="${pri}" data-collect="1">지금 모으기</button>` : "",
    r._seen ? `<button type="button" class="${cls}" data-seen="${s("_seen")}" data-sig="${s("_sig")}">확인함</button>` : "",
    r._reopen ? `<button type="button" class="${cls}" data-seen="${s("_reopen")}" data-sig="${REOPENED}">다시 열기</button>` : "",
    r._todo ? `<button type="button" class="${cls}" data-todo="${s("_todo")}" data-todo-key="${esc(String(r._seen ?? r._fix ?? ""))}">${TODO_LABEL}</button>` : "",
  ].filter(Boolean);
}
/** 처리할 줄(시스템이 스스로 끝낸 것은 다시 열 수 있을 뿐 처리할 것이 아니다). */
const toDo = (c: Check): Row[] => (c.title === AUTO_DONE ? [] : (c.rows ?? []).filter((r) => actsOf(r, "").length));

/** 걸린 금액(칸은 calc/money hitWonHead): 부호 없이 더하고, 못 읽은 것은 몇 건인지 센다. 금액 칸이 없으면 null. */
function amountOf(c: Check): { sum: number | null; unknown: number } | null {
  const h = hitWonHead(hitTable(c)?.heads ?? []);
  // 한 줄이 여러 건의 합이면 아는 금액(_sum)과 못 읽은 건수(_unknown)를 줄이 따로 준다.
  const parts = h ? c.rows!.map((r) => (typeof r._sum === "number" ? { v: r._sum, un: Number(r._unknown) } : { v: r[h], un: typeof r[h] === "string" && r[h].trim() ? 1 : 0 })) : [];
  const xs = parts.map((p) => p.v).filter((v): v is number => typeof v === "number"), unknown = parts.reduce((n, p) => n + p.un, 0);
  return xs.length || unknown ? { sum: xs.length ? xs.reduce((s, x) => s + Math.abs(x), 0) : null, unknown } : null;
}
/** 한 줄로 이은 설명: 마침표 없이 끝난 줄 뒤에는 가운뎃점을 넣어 문장이 붙어 읽히지 않게 한다. */
const noteOf = (c: Check) => (c.brief ?? c.detail).split("\n").filter(Boolean).reduce((a, l) => (a ? `${a}${/[.!?)]$/.test(a) ? " " : " · "}${l}` : l), "");

export function renderChecks(m: ReportModel): string {
  const cs = m.checks.filter((c) => c.title !== MINE).sort((a, b) => RESULTS[a.status] - RESULTS[b.status]), mine = m.checks.find((c) => c.title === MINE)?.rows ?? [];
  const judged = new Map((m.judged ?? []).filter((j) => j.topic === "점검").map((j) => [j.target, j as Verdict])), failed = failedChecks(cs);
  const fails = openFails(cs).length;   // 위 메뉴 배지와 같은 수
  let asks = 0;
  const row = (c: Check): string => {
    const v = judged.get(c.title) ?? judgeCheck(c, [], failed), x = chkRef(c.title), name = c.label ?? c.title, ok = c.status === "ok", rows = c.rows?.length ?? 0;
    const side = v.state === "물어볼 것" ? 0 : ok && c.title !== WATCHING ? 2 : 1, n = ok && side === 2 ? 0 : rows, sum = side === 2 ? null : amountOf(c), todo = ok ? [] : toDo(c), note = v.rule === "check-part" ? v.why : noteOf(c), inside = insideOf(c, failed), state = inside ? CHECK_INSIDE : CHECK_STATE[c.status];
    if (!side) asks++;
    const acts = todo.length > 1 ? `<button type="button" class="btn sm" data-xopen="${esc(x)}">${cnt(todo.length)}건 처리</button>` : todo.length ? actsOf(todo[0]!, "btn sm").slice(0, 2).join("") : "";
    const attrs = ftAttrs({ q: `${state} ${name} ${c.title} ${note} ${c.detail}`, s: { name, n, amt: sum?.sum ?? null }, by: { side: `${side}|${SIDES[side]}`, result: `${RESULTS[inside ? "inside" : c.status]}|${state}` } });
    return pair(esc(x), `<td title="${esc(name)}">${caret(esc(name), esc(x))}</td>${tTd("닿는 보고", reachOf(c.title))}${nTd("걸린 건수", rows || ok ? `${cnt(n)}건` : "—")}${nTd("걸린 금액", sum === null ? "—" : sum.sum === null ? `모름 ${cnt(sum.unknown)}건` : amt(sum.sum) + unknownNote(sum.unknown))}<td class="wy" title="${esc(note)}"><span class="chk-why">${ok ? "" : `<b>${state}</b> `}${esc(headOf(note))}${ok && rows && side === 2 ? ` <small>펼치면 ${cnt(rows)}건</small>` : ""}</span></td><td class="act" data-l="처리">${acts}</td>`,
      COLS, "", `${attrs} id="r-${esc(x)}" data-check="${esc(c.title)}"`, side ? "" : "nd");
  };
  const body = cs.map(row).join("");
  const table = `<table class="csh csh-t csh-chk"><thead><tr>${th(ftSort("맞춰 본 것", "name", 1))}${th("닿는 보고", "t")}${th(ftSort("걸린 건수", "n"), "n")}${th(ftSort("걸린 금액", "amt"), "n")}${th("확인할 것과 까닭", "wy")}${th("", "act")}</tr></thead><tbody>${body}</tbody></table>`, why = `<p class="meta">${sayHtml(`걸린 금액은 건마다 차이(차이 칸이 없으면 그 건의 금액)를 부호 없이 더한 값입니다. 여기서 처리해도 장부는 바뀌지 않고, 「${MINE}」에서 되돌립니다.`)}</p>`;
  const spans: Span[] = [{ k: "check", name: "맞춰 본 결과", title: "장부와 자료를 맞춰 본 결과",
    lead: asks ? `확인할 것 ${cnt(asks)}가지${fails ? `(그중 불일치 ${cnt(fails)}개)` : ""}가 남았습니다. 나머지는 기다리면 맞춰지거나 이미 맞습니다.` : `${cnt(cs.length)}가지 모두 맞거나, 기다리면 맞춰집니다.`,
    html: ftWrap("check", { find: "점검 이름·내용", ph: "점검 이름·내용 찾기", by: { options: [{ k: "side", label: "할 일" }, { k: "result", label: "결과" }], shut: [`2|${SIDES[2]}`, `${RESULTS.ok}|${CHECK_STATE.ok}`], head: `<tr class="ft-gh sum">${ghName("가지")}<td colspan="${COLS - 1}"></td></tr>` } }, table) + why }];
  if (mine.length) spans.push(mineSpan(mine));
  return sheetBox(CHECK_SHEET, spans, "", "");
}

/** 옆 단추 「직접 정한 것」: 종류마다 묶고 줄마다 되돌리기. #own/chk-직접-정한-것 으로 찾아오는 곳. */
function mineSpan(rows: Row[]): Span {
  const heads = hitTable({ status: "ok", title: MINE, detail: "", rows })!.heads, [by, ...rest] = heads as [string, ...string[]], kinds = [...new Set(rows.map((r) => String(r[by] ?? "")))];
  const tr = (r: Row) => `<tr${ftAttrs({ q: heads.map((h) => r[h] ?? "").join(" "), s: Object.fromEntries(rest.map((h, i) => [`c${i}`, r[h] ?? null])), by: { kind: `${kinds.indexOf(String(r[by] ?? ""))}|${r[by] ?? ""}` } })} class="kid">${rest.map((h) => tTd(h, String(r[h] ?? ""))).join("")}<td class="act" data-l="처리">${actsOf(r, "btn sm").join("")}</td></tr>`;
  const table = `<table class="csh csh-t csh-mine"><thead><tr>${rest.map((h, i) => th(ftSort(h, `c${i}`, 1), "t")).join("")}${th("", "act")}</tr></thead><tbody>${rows.map(tr).join("")}</tbody></table>`;
  return { k: "mine", name: `${MINE} ${cnt(rows.length)}건`, title: `점검에서 ${MINE}`, lead: "계산에 쓰고 있습니다. 장부 값은 바뀌지 않았고, 되돌리면 그 점검이 다시 나옵니다.",
    go: `<button type="button" class="btn sm" data-chk-ev="${MINE}">근거 보기</button>`,
    html: `<div id="r-${chkRef(MINE)}">${ftWrap("mine", { find: "대상·설정값", ph: "정한 것 찾기", by: { options: [{ k: "kind", label: "종류" }], head: `<tr class="ft-gh sum">${ghName("건")}<td colspan="${rest.length}"></td></tr>` } }, table)}</div>` };
}

/** 건별 표. 밑줄로 시작하는 칸(_fix·_seen …)은 표에 안 보이고 단추가 된다(checkActs.ts). */
function hitRows(c: Check): string {
  const t = hitTable(c), rs = c.rows ?? [];
  if (!t) return "";
  const numCol = (h: string) => rs.every((r) => r[h] === undefined || typeof r[h] === "number");
  // 긴 글 칸(7자 넘는 글이 있는 칸, 날짜·번호·「없음(등록 11-26)」 칸은 빼고)은 말줄임표로 줄인다. 그중 12자까지인 칸은 제 너비(c-mid), 더 긴 칸만 남는 너비를 나눈다(c-long, 사용자 2026-12-08).
  const longCol = (h: string) => !numCol(h) && rs.some((r) => String(r[h] ?? "").length > 6) && !rs.every((r) => /^([\d\s\-.:/~]*|없음(\(등록 [\d-]+\))?)$/.test(String(r[h] ?? "")));
  const midCol = (h: string) => rs.every((r) => String(r[h] ?? "").length <= 12);
  const kind = new Map(t.heads.map((h) => [h, numCol(h) ? "n" : longCol(h) ? (midCol(h) ? "c-mid" : "c-long") : ""]));
  const many = rs.filter((r) => r._seen).length >= 2, acts = rs.some((r) => actsOf(r, "").length);
  const cell = (r: Row, h: string, i: number) => {
    const k = kind.get(h), v = r[h], text = String(v ?? "");
    if (k === "n") return `<td class="n">${typeof v === "number" ? amt(v) : ""}</td>`;
    if (!i && r._look) return `<td class="c-look"><button type="button" class="link-btn" data-look="${esc(String(r._look))}" data-sig="${esc(String(r._sig ?? ""))}"${r._todo ? ` data-todo="${esc(String(r._todo))}"` : ""} title="누르면 원자료 보기">${esc(text || "보기")}</button></td>`;
    return k ? `<td class="${k}" title="${esc(text)}">${esc(text)}</td>` : `<td>${esc(text).replace(/\d{4}-\d\d-\d\d/g, `<span class="nowrap">$&</span>`)}</td>`;   // 휴대폰에서 날짜가 줄표에서 끊기지 않게
  };
  const pick = (r: Row) => `<td class="c-pick">${r._seen ? `<input type="checkbox" class="seen-pick" aria-label="선택" data-seen="${esc(String(r._seen))}" data-sig="${esc(String(r._sig ?? ""))}">` : ""}</td>`;
  const bar = many ? `<div class="seen-bar no-print"><label><input type="checkbox" class="seen-pick-all"> 모두 선택</label><button type="button" class="btn sm" data-seen-many disabled>선택한 것 확인함</button></div>` : "";
  return `${bar}<div class="check-rows"><table><thead><tr>${many ? "<th></th>" : ""}${t.heads.map((h) => th(esc(h), kind.get(h) === "n" ? "n" : "")).join("")}${acts ? "<th>처리</th>" : ""}</tr></thead><tbody>${rs.map((r) => `<tr>${many ? pick(r) : ""}${t.heads.map((h, i) => cell(r, h, i)).join("")}${acts ? `<td class="c-act"><div class="acts">${actsOf(r, "link-btn").join("")}</div></td>` : ""}</tr>`).join("")}</tbody></table></div>`;
}

/** 쓴 자료 하나(「이름 · 줄 수 · 받은 때」)를 칸으로. */
const srcRow = (s: string, i: number): HowRow => { const [name = "", ...rest] = s.split(" · "); return [i ? "" : "쓴 자료", name, rest.join(" · ")]; };

/** 줄을 펼친 내용: 설명 전체 · 건별 표 · 무엇을 견주었나 · 근거 보기. x = 줄 열쇠(chkRef). */
export function checkBody(m: ReportModel, x: string): string | null {
  const c = m.checks.find((k) => chkRef(k.title) === x);
  if (!c) return null;
  const how = c.evidence?.facts.find(([k]) => k === "견준 것")?.[1], meta = howRows(!!how && ["견준 것", how], ...(c.sources ?? []).map(srcRow));
  return `<div class="chk-b"><p>${(c.brief ?? c.detail).split("\n").filter(Boolean).map(say).join("<br>")}</p>${hitRows(c)}${meta.length ? howTable(meta) : ""}<p class="no-print"><button type="button" class="btn sm" data-chk-ev="${esc(c.title)}">근거 보기</button></p></div>`;
}

const PROOF_ROWS = 100;
/** 다른 화면에서 점검 줄을 가리키는 링크(#own/chk-…)를 오른쪽 서랍에 열 때의 내용. 처리는 「화면에서 보기」에서 한다. */
export function checkProof(m: ReportModel, x: string): { title: string; html: string } | null {
  const c = m.checks.find((k) => chkRef(k.title) === x);
  if (!c) return null;
  const t = hitTable(c), n = t?.rows.length ?? 0, todo = toDo(c).length;
  const facts = [["상태", CHECK_STATE[c.status]], ["내용", noteOf(c)], ["건수", n ? `${cnt(n)}건${todo ? ` · 바로 처리 ${cnt(todo)}건` : ""}` : "—"]];
  return { title: c.label ?? c.title, html: `<dl class="proof-dl">${facts.map(([k, v]) => `<dt>${k}</dt><dd>${say(v!)}</dd>`).join("")}</dl>${t ? evidenceTable(t.heads, t.rows.slice(0, PROOF_ROWS)) : ""}${n > PROOF_ROWS ? `<p class="meta">나머지 ${cnt(n - PROOF_ROWS)}행은 화면에서 봅니다.</p>` : ""}${todo ? `<p class="meta">처리는 「화면에서 보기」에서 합니다.</p>` : ""}` };
}
