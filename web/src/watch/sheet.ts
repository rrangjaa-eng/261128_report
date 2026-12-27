// 손익·세금 › 「경영 살핌」(새 배치, 사용자 승인 2026-12-26): 작년 같은 기간보다 달라진 것을 표 한 장으로.
// 보기 셋: 달라진 것(처음) · 모두 · 직접 적는 값. 줄을 누르면 자세히 표, 그 표의 줄을 누르면 왜 늘었는지. 숫자·확인할 것·까닭은 calc/watch.ts buildWatch 하나(여기서는 그리기만).
import { bigChange, NOTE_SPECS, type NoteKind, type Watch, type WatchCol, type WatchDetail, type WatchNotes, type WatchRow, type WatchUnit } from "../calc/watch";
import { amt, cnt, pct, signedAmt, signedPct, signedPctPt, withUnit } from "../calc/money";
import { ftAttrs, ftWrap } from "../report/filterTable";
import { esc } from "../report/format";
import { caret, ghName, nTd, pair, sheetBox, th, type Span } from "../report/sheet";
import { notesFormHtml } from "./notesForm";

export const SHEET_ID = "r-watch-t";
export interface WatchCtx {
  /** 계산 결과. 장부가 없으면 null. */ w: Watch | null;
  /** 직접 적은 값. 못 읽었으면 null. */ notes: WatchNotes | null;
  year: string; /** 견주는 마지막 달. */ to: number; /** 마감한 마지막 달(고를 수 있는 끝). */ last: number;
  /** 막 저장한 종류와 알림. */ saved: { kind: NoteKind; msg: string } | null;
}

/** 예전 화면의 항목 이름. 그 이름으로 찾아도 나온다. */
const OLD_NAMES: Record<string, string> = {
  "sales-conc": "매출 거래처 쏠림 상위 1곳 몫", "event-gap": "행사 대금 시차", "sales-days": "입금까지 걸린 날 금액 가중 평균", labor: "인건비 추세 급여 상여 퇴직급여",
  subsidy: "정부지원금", dc: "퇴직연금(DC) 부담금 퇴직급여", leave: "남은 연차 미사용 수당", "proj-size": "프로젝트 규모별 수익률 가장 작은 묶음", "team-gp-head": "팀별 1인당 매출총이익",
  "proj-costrate": "견적 대비 실행가율 장부 원가율", "vendor-compare": "같은 계정을 여러 거래처에 맡김", "work-kind": "업무일지 중 요청 이슈 대응 몫", "ledger-speed": "장부 정리 속도",
  "pay-late": "행사가 끝난 뒤 등록한 지급 요청 몫", interest: "순이자", "card-repeat": "매달 같은 가맹점에 낸 카드 결제", "cost-save": "아낄 곳 작년 같은 기간 대비", "cost-trend": "계정별 추이 연말 예상",
  "cost-team": "팀별 비용", "cost-trade": "거래처별 비용", "cost-monthly": "매달 나간 거래처", "cost-fixed": "고정비(판관비) 변동비(원가)", "cost-breakeven": "한 달 고정비 손익분기 매출", gift: "경품 상품권 비용 고른 계정",
};

/** 값 한 칸: 원은 원 단위(단위 글자 없이), %는 비율 값, 그 밖은 단위를 붙인다. 모르면 —. */
export const unitText = (v: number | null, unit: WatchUnit): string => (unit === "원" ? amt(v, "—") : unit === "%" ? pct(v) : withUnit(v, unit, "—"));
/** 달라진 폭: 원은 비율(작년이 0 이하이면 비율이 뜻이 없어 비움), %는 %p, 개수는 단위대로. 화면에 보이는 두 숫자의 차이와 맞게 반올림한 뒤 뺀다. */
export function diffText(r: Pick<WatchRow, "now" | "prev" | "unit">): string {
  if (r.now === null || r.prev === null) return "";
  if (r.unit === "원") return r.prev > 0 ? signedPct((r.now - r.prev) / r.prev) : "";
  if (r.unit === "%") { const p = (v: number) => Math.round(v * 1000) / 10; return `${signedPctPt(p(r.now) - p(r.prev))}p`; }
  return `${signedAmt(Math.round(r.now) - Math.round(r.prev))}${r.unit}`;
}
/** 확인할 것 개수(메뉴 옆 「주의 N」과 표의 노란 줄이 같은 수). */
export const flagCount = (rows: readonly WatchRow[]): number => rows.filter((r) => r.flag).length;
/** 줄 이름(c-<항목>·a-<항목>) → 항목. 직접 적는 값의 줄(n-…)이면 null. */
export const rowIdOf = (x: string): string | null => /^[ca]-(.+)$/.exec(x)?.[1] ?? null;

// ───────── 표 ─────────

/** two = 재작년 칸이 있는 표(재작년 장부를 쓸 수 있을 때). 칸이 둘이면 달라진 폭이 어느 해와 견준 것인지 이름에 적는다. */
const DIFF = (two: boolean) => (two ? "작년 대비" : "달라진 폭");
const head = (two: boolean) => `<thead><tr><th>항목 <small>금액은 원</small></th>${th("지금", "n tot")}${th("작년 같은 기간", "n")}${two ? th("재작년 같은 기간", "n") : ""}${th(DIFF(two), "n")}${th("확인할 것과 까닭", "wy")}</tr></thead>`;
const hasPrev2 = (c: WatchCtx) => c.w!.rows.some((r) => r.prev2 !== undefined);
/** 끝 달을 바꿔도 달라지지 않는 항목(지금까지의 회수·끝난 프로젝트·최근 석 달로 셈). */
const NOT_BY_MONTH = "입금까지 걸린 날, 손익분기 매출, 프로젝트 수익률과 원가율은 고른 달과 상관없이 지금 기준입니다.";

function rowsTable(c: WatchCtx, id: "chg" | "all", rows: readonly WatchRow[], foot: string): string {
  const groups = [...new Set(c.w!.rows.map((r) => r.group))], two = hasPrev2(c);
  const tr = rows.map((r) => { const x = `${id === "chg" ? "c" : "a"}-${r.key}`;
    return pair(x, `<td title="${esc(r.label)}">${caret(esc(r.label), x)}</td>${nTd("지금", unitText(r.now, r.unit), " tot")}${nTd("작년", unitText(r.prev, r.unit))}${two ? nTd("재작년", unitText(r.prev2 ?? null, r.unit)) : ""}${nTd(DIFF(two), diffText(r))}<td class="wy">${r.say ? `<b>${esc(r.say)}</b> ` : ""}${esc(r.why)}</td>`,
      two ? 6 : 5, "", ftAttrs({ q: `${r.label} ${OLD_NAMES[r.key] ?? ""}`, by: { g: `${groups.indexOf(r.group) + 1}|${r.group}` } }), r.flag ? "kid nd" : "kid"); }).join("");
  return ftWrap(`watch-${id}`, { find: "항목 이름", ph: "항목 이름", limit: 200, by: { options: [{ k: "g", label: "묶음" }], shut: [], head: `<tr class="ft-gh sum">${ghName("개")}<td class="n tot"></td>${`<td class="n"></td>`.repeat(two ? 3 : 2)}<td class="wy"></td></tr>` } },
    `<table class="csh csh-t csh-watch">${head(two)}<tbody>${tr}</tbody>${foot ? `<tfoot>${foot}</tfoot>` : ""}</table>`);
}
const monthPick = (c: WatchCtx, id: string) => `<form id="wf-${id}" class="cs-pick"><label><span class="vh">견주는 기간</span><select name="to" data-k="to" aria-label="견주는 기간">${Array.from({ length: c.last }, (_, i) => c.last - i).map((m) => `<option value="${m}"${m === c.to ? " selected" : ""}>${m}월 마감까지</option>`).join("")}</select></label></form>`;

/** 적은 값이 쓰이는 항목. */
const USED_BY: Record<NoteKind, string> = { subsidy: "subsidy", leave: "leave", giftAcct: "gift", giftStock: "gift" };
function notesSpan(c: WatchCtx): Span {
  const tr = (Object.keys(NOTE_SPECS) as NoteKind[]).map((k) => {
    const key = USED_BY[k], used = c.w!.rows.find((r) => r.key === key), options = c.w!.detail(key)?.notes?.find((n) => n.kind === k)?.options, x = `n-${k}`, n = c.notes?.[k].length;
    return pair(x, `<td>${caret(esc(NOTE_SPECS[k].name), x)}</td>${nTd("적은 것", n === undefined ? "읽지 못함" : n ? `${cnt(n)}건` : "없음", " tot")}<td class="wy">${used ? `「${esc(used.label)}」 줄에 씁니다.` : ""}</td>`, 3,
      notesFormHtml(k, c.notes, { ...(options ? { options } : {}), ...(c.saved?.kind === k ? { msg: c.saved.msg } : {}) }));
  }).join("");
  return { k: "in", name: "직접 적는 값", title: "장부에 없어 직접 적는 값", lead: "적어 두면 경영 살핌의 해당 줄에 함께 나옵니다. 장부 숫자는 바뀌지 않습니다.",
    html: `<table class="csh csh-t csh-wn"><thead><tr>${th("적는 것")}${th("적은 것", "n tot")}${th("쓰는 곳", "wy")}</tr></thead><tbody>${tr}</tbody></table>` };
}

/** 표 한 장(보기 셋). */
export function renderWatch(c: WatchCtx): string {
  const rows = c.w?.rows ?? [];
  if (!rows.length) return `<p class="meta">위하고 분개장(올해·작년)을 수집하면 살필 항목이 나옵니다.</p>`;
  const big = rows.filter((r) => bigChange(r)), same = rows.filter((r) => bigChange(r) === false).length, unknown = rows.length - big.length - same, all = `${cnt(rows.length)}개 모두`;
  const need = flagCount(rows), lead = `${need ? `확인할 것 ${cnt(need)}가지가 남았습니다. 노란 줄입니다.` : "확인할 것이 없습니다."} ${c.year}년 ${c.to > 1 ? `1월부터 ${c.to}월까지를` : "1월을"} 작년${hasPrev2(c) ? "·재작년" : ""} 같은 달과 견줍니다.`;
  const left = ([["작년과 비슷한 것", same], ["작년 값이 없어 견줄 수 없는 것", unknown]] as const).filter(([, n]) => n);
  const foot = left.map(([t, n]) => `<tr><td title="${t}">${t}</td><td class="n tot">${cnt(n)}개</td>${`<td class="n"></td>`.repeat(hasPrev2(c) ? 3 : 2)}<td class="wy">「${all}」에서 봅니다.</td></tr>`).join("");
  const note = c.to === c.last ? "" : `<p class="meta">${NOT_BY_MONTH}</p>`;
  return sheetBox(SHEET_ID, [
    { k: "chg", name: "달라진 것", title: "작년보다 눈에 띄게 달라진 것", lead, go: monthPick(c, "chg"),
      html: (big.length ? rowsTable(c, "chg", big, foot) : `<p class="meta">눈에 띄게 달라진 것이 없습니다. ${left.map(([t, n]) => `${t} ${cnt(n)}개`).join(", ")}는 「${all}」에서 봅니다.</p>`) + note },
    { k: "all", name: all, title: "경영에서 살필 항목 전부", lead, go: monthPick(c, "all"), html: rowsTable(c, "all", rows, "") + note },
    notesSpan(c),
  ], "", "");
}

// ───────── 펼친 줄 ─────────

const cellText = (v: string | number | null, c: WatchCol) => (v === null ? "—" : typeof v === "string" || c.unit === null ? esc(String(v)) : unitText(v, c.unit));
const partOf = (c: WatchCol) => (c.part ? ` data-part="${esc(c.part)}"` : c.unit === null ? "" : ' data-part=""');   // "" = 합계 칸(이름 칸은 늘 보여 묶음 없음)
/** 표에서 「주의」 붙은 줄의 까닭(calc/watch.ts 가 쓴 것 그대로) — 표 바로 위에 한 줄씩. */
const flagList = (d: Pick<WatchDetail, "rows">): string => { const li = d.rows.flatMap((l) => (l.flag ? [`<li><b>${esc(String(l.cells[0] ?? ""))}</b> ${esc(l.why)}</li>`] : [])).join(""); return li ? `<ul class="w-flags">${li}</ul>` : ""; };
/** 휴대폰은 줄마다 쌓기(.ft-stack). pk = 보던 쪽을 기억하는 이름(항목·고른 줄마다 다르게). pick 이 undefined 면 줄을 고를 수 없는 표. */
const table = (cls: string, pk: string, d: Pick<WatchDetail, "cols" | "rows">, pick?: string | null) =>
  `${flagList(d)}<div class="w-box ft-stack"><table class="${cls}" data-pk="${esc(pk)}"><thead><tr>${d.cols.map((c) => `<th${c.unit === null ? "" : ' class="n"'}${partOf(c)}>${esc(c.label)}</th>`).join("")}</tr></thead><tbody>${d.rows.map((l) =>
    `<tr data-ft-row${pick === undefined ? "" : ` class="pick${l.key === pick ? " is-sel" : ""}" data-pick="${esc(l.key)}" tabindex="0"`}>${l.cells.map((v, i) => { const c = d.cols[i]!, t = cellText(v, c);
      return c.unit === null ? `<td class="c-name" title="${t}"${i ? ` data-l="${esc(c.label)}"` : ""}>${i === 0 && l.flag ? `<span class="tag">${esc(l.flag)}</span> ` : ""}${t}</td>` : `<td class="n" data-l="${esc(c.label)}"${partOf(c)}>${t}</td>`; }).join("")}</tr>`).join("")}</tbody></table></div>`;

/** 펼친 줄의 내용. pick = 자세히 표에서 고른 줄. 직접 적는 값의 줄은 이미 그려 둔 것 그대로라 null. */
export function watchPanel(c: WatchCtx, x: string, pick: string | null): string | null {
  const key = rowIdOf(x);
  if (key === null || !c.w?.rows.some((r) => r.key === key)) return null;
  const d = pick === null ? c.w.detail(key) : c.w.detail(key, pick), pk = `w|${key}`;
  if (!d) return `<p class="meta">자세히 볼 자료가 없습니다.</p>`;
  const sel = pick === null ? undefined : d.rows.find((l) => l.key === pick), none = (t: string) => `<p class="meta">${t}</p>`;
  const why = sel && d.why?.length
    ? `<h3>${esc(String(sel.cells[0] ?? ""))}, ${esc(d.pickWhy?.title ?? "")}</h3><div class="w-why">${d.why.map((t) => `<section data-by="${esc(t.by)}">${t.rows.length ? table("w-t", `${pk}|${pick}|${t.by}`, t) : none("나눠 볼 줄이 없습니다.")}</section>`).join("")}</div>`
    : d.pickWhy && d.rows.length ? none(esc(d.pickWhy.hint)) : "";
  const extra = (d.extra ?? []).map((t) => `<h3>${esc(t.title)}</h3>${t.rows.length ? table("w-t", `${pk}|${t.title}`, t) : none("넣은 것이 없습니다.")}`).join("");
  const notes = (d.notes ?? []).map((n) => `<button type="button" class="tool-btn" data-wnote="${n.kind}">${esc(NOTE_SPECS[n.kind].name)} 적기</button>`).join(" ");
  return `${d.caution ? none(esc(d.caution)) : ""}${d.rows.length ? table("w-t w-detail", pk, d, d.pickWhy ? pick : undefined) : none("해당하는 줄이 없습니다.")}${why}${extra}${notes ? `<p class="no-print">${notes}</p>` : ""}<details class="meta w-how"><summary>계산 방법</summary>${esc(d.how)}</details>`;
}
