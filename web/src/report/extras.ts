// 대표 보고서에 넣을지 본인이 고르는 항목 일곱 가지(사용자 2026-12-27 「보고서에 넣을지 안 넣을지는 내가 선택」).
// 숫자는 모델(fromCalc)과 calc·closing 의 계산을 읽기만 하고, 여기서는 표를 그리고 고른 상태를 읽는다. 넣지 않은 항목도 보고서 옆 칸에서 같은 표와 계산 방법을 본다.
// 고른 상태와 직접 넣은 기한은 reportExtras 에 저장한다(다음 보고에도 이어짐). 제출 확정한 보고는 저장된 문서라 바뀌지 않는다.
import { cnt, eok, pct, pctPt, pctT, signedEok } from "../calc/money";
import { profitPct } from "../calc/profit";
import { endedEvents, type Ended } from "../calc/ended";
import { workload, type Workload } from "../calc/workload";
import type { Filing } from "../closing/calendar";
import { deadlines, type Deadline, type DeadlineHint, type OwnDate } from "../closing/deadlines";
import type { ClientGroup } from "../calc/clientchange";
import { clT, flowTable, grid, n, pjT, projName, remark } from "./docs";
import { day, esc, figB, md, month } from "./format";
import type { ReportModel } from "./model";
import { howTable, type How, sayHtml } from "../calc/how";

export type ExtraScreen = "week" | "month" | "year";
export type ExtraId = "usable" | "workload" | "deadlines" | "ended" | "card" | "clients" | "staff";
/** 모델 밖에서 오는 것. filings = 결산의 신고 일정(아직 계산 전이면 null), hints = 업무일지에서 찾은 기한 후보, projects = 지금 장부로 센 프로젝트(대표 보고에서 고친 값 포함). 승인 상태가 지금 것이라, 보고 달 말에서 끊은 장부와 섞으면 뒤에 들어온 원가가 빠진다. */
export interface ExtraCtx { filings: readonly Filing[] | null; dates: readonly OwnDate[]; hints: readonly DeadlineHint[]; projects: ReportModel["projects"] }
interface Extra {
  id: ExtraId; name: string; screens: ExtraScreen[];
  /** 옆 칸에 보일 지금 값과 보고서에 들어갈 표. 자료가 없으면 null. */
  draw: (m: ReportModel, c: ExtraCtx) => { title?: string; value: string; body: string } | null;
  /** 계산 방법(본인 화면에만). */
  how: How;
}
/** 항목 표와 그 근거(extraBasis.ts)가 함께 쓰는 셈. 자료가 없으면 null(둘 다 빠짐). */
export const workOf = (m: ReportModel, c: ExtraCtx): Workload | null => (m.past || m.fixedAvg === undefined ? null : workload(c.projects, m.asOf, m.fixedAvg));
export const dueOf = (m: ReportModel, c: ExtraCtx): Deadline[] | null => (m.past || !c.filings ? null : deadlines({ asOf: m.asOf, filings: c.filings, loans: m.loans ?? [], dates: c.dates }));
export const endedOf = (m: ReportModel, c: ExtraCtx): Ended => endedEvents(c.projects, m.lastMonth.month, m.asOf);
/** 빼는 금액: 글은 「−」, 근거와 견주는 값은 그대로. */
const less = (ref: string, v: number) => figB(ref, v, v ? eok(-v) : eok(0));
const dif = (ref: string, v: number) => figB(ref, v, signedEok(v));
const tr = (cells: string, cls = "") => `<tr${cls ? ` class="${cls}"` : ""}>${cells}</tr>`;
const td = (s: string) => `<td>${s}</td>`;
/** 덧붙일 한 줄: 있는 것만 이어서. 없으면 줄을 두지 않는다. */
const notes = (...xs: (string | false | 0)[]) => { const t = xs.filter(Boolean).join(" "); return t ? remark(t) : ""; };

/** 근거 항목 코드(부서·인상률). */
export const cardRef = (code: string) => `x-card.${code || "none"}`;
export const raiseRef = (rate: number) => `x-staff.raise${Math.round(rate * 1000)}`;

export const EXTRAS: Extra[] = [
  { id: "usable", name: "실제로 쓸 수 있는 자금", screens: ["month"],
    how: [["쓸 수 있는 자금", "통장 잔액 − 다음 달 말까지 예정 출금 − 납부할 세금·보험료 − 선수금 중 원가로 나갈 금액"], ["예정 출금", "자금 전망의 확정 출금(자금계획·지급 요청·카드·급여 등). 어림 예상과 입금 예정은 넣지 않음"], ["세금·보험료", "다음 달 말까지 납부할 부가세·원천세·4대보험(회사 부담분 포함)·법인세. 끝나지 않은 기간은 자금 전망의 추정액"], ["선수금 중 원가", "행사마다 선수금 × 원가 비율 − 먼저 지급한 선급금 − 예정 출금에 이미 든 금액"], ["개월 수", "한 달 고정비(장부가 다 들어온 최근 3달 판관비 평균)로 나눈 값"]],
    draw: (m) => {
      const u = m.usable;
      if (!u) return null;
      const till = md(u.until), a = u.advance, cut = [a.prepaid ? `먼저 지급한 ${figB("x-usable.prepaid", a.prepaid)}` : "", a.pending ? `예정 출금에 든 ${figB("x-usable.pending", a.pending)}` : ""].filter(Boolean).join("·");
      const tax = [`${till}까지 부가세·원천세·4대보험 등`, u.taxRough ? `추정 ${cnt(u.taxRough)}건` : "", u.taxUnknown ? `금액 미정 ${cnt(u.taxUnknown)}건 제외` : ""].filter(Boolean).join(", ");
      return { value: eok(u.amount), body: grid(["구분", "금액|n", "내용"], [
        tr(td("통장 잔액") + n(figB("x-usable.balance", u.balance)) + td(`${md(m.asOf)} 장부 기준`)),
        tr(td("예정 출금") + n(less("x-usable.out", u.out)) + td(`${till}까지 확정 ${cnt(u.outs.filter((x) => !x.tax).length)}건, 입금 예정 제외`)),
        tr(td("납부할 세금·보험료") + n(less("x-usable.tax", u.tax)) + td(tax)),
        tr(td("선수금 중 원가로 나갈 금액") + n(less("x-usable.held", u.held)) + td(!a.total ? "선수금 없음" : `선수금 ${figB("x-usable.advance", a.total)}의 ${pct(a.cost / a.total, 0)}${cut ? `에서 ${cut} 제외` : ""}`)),
        tr(td("실제로 쓸 수 있는 자금") + n(figB("x-usable.total", u.amount)) + td(u.months === null || !u.fixed ? "고정비 미확인" : `한 달 고정비 ${figB("x-usable.fixed", u.fixed)}${u.months > 0 ? `의 ${cnt(u.months, 1)}개월분` : ""}`), "tot"),
      ]) };
    } },
  { id: "workload", name: "앞으로 석 달 일감과 고정비", screens: ["month"],
    how: [["나누는 기준", "인트라넷에 등록된 행사를 시작 달로 나눔"], ["예상 이익", "사전 견적 − 예산(실행가와 견적 × 원가율 중 큰 쪽)"], ["고정비", "장부가 다 들어온 최근 3달 판관비 평균"], ["넣지 않은 것", "아직 등록되지 않은 일감, 이번 달"], ["자금 전망", "쓰지 않음"]],
    draw: (m, c) => {
      const w = workOf(m, c);
      if (!w) return null;
      const short = w.months.filter((x) => x.rate !== null && x.rate < 1), unknown = w.months.reduce((s, x) => s + x.unknown, 0);
      return { value: w.fixed === null ? `${cnt(w.months.reduce((s, x) => s + x.count, 0))}건` : short.length ? `${short.map((x) => month(x.month)).join("·")} 부족` : "고정비 충족",
        body: flowTable(["구분", ...w.months.map((x) => `${month(x.month, m.asOf.slice(0, 4))}|n`)], [
          { name: "등록 행사", cells: w.months.map((x) => `${cnt(x.count)}건`) },
          { name: "예상 이익", cells: w.months.map((x) => figB(`x-workload.${x.month}`, x.profit)) },
          { name: "한 달 고정비", cells: w.months.map(() => (w.fixed === null ? "미확인" : figB("x-workload.fixed", w.fixed))) },
          { name: "고정비 대비 비율", kind: "tot", cells: w.months.map((x) => pct(x.rate, 0)) },
        ], "ex3") + notes(unknown > 0 && `견적 또는 예산 미정 ${cnt(unknown)}건은 예상 이익에서 제외.`, w.noDate > 0 && `행사일 미정 ${cnt(w.noDate)}건 제외.`) };
    } },
  { id: "deadlines", name: "회사 기한", screens: ["month"],
    how: [["세금", "앞으로 석 달 안의 신고·납부 일정(결산·세금)"], ["차입금", "만기"], ["직접 넣은 기한", "아래에서 넣은 것"], ["순서", "날짜순"]],
    draw: (m, c) => {
      const rows = dueOf(m, c);
      if (!rows) return null;
      const go = (i: number, t: string) => (i ? t : figB("x-deadlines.count", rows.length, t));   // 금액이 없는 표라 첫 줄이 근거로 간다
      return { value: `${cnt(rows.length)}건`, body: rows.length ? grid(["기한", "내용", "할 일"], rows.map((r, i) => tr(`<td class="nowrap">${go(i, day(r.date))}</td>` + td(esc(r.what)) + td(esc(r.todo) || "—")))) : `<p class="none">${go(0, "석 달 안 기한 없음")}</p>` };
    } },
  { id: "ended", name: "끝난 행사 결산", screens: ["month"],
    how: [["넣는 행사", "보고 달에 끝났고 관리팀 또는 팀장 승인으로 정산이 끝난 것"], ["금액", "장부 매출·원가·이익. 보고 달 뒤에 들어온 원가도 지금 장부까지 포함"], ["나머지", "정산 중 건수로만 셈"]],
    draw: (m, c) => {
      const e = endedOf(m, c), team = new Map(m.teams.map((t) => [t.id, t.name]));
      return { title: `${month(m.lastMonth.month)} 끝난 행사 결산`, value: e.loss ? `손실 ${cnt(e.loss)}건` : `${cnt(e.count)}건`,
        body: (e.rows.length ? grid(["프로젝트", "팀", "매출|n", "원가|n", "이익|n", "이익률|n"],
          e.rows.map((r) => tr(td(pjT(projName(r.id, r.name), r.name)) + td(esc(team.get(r.teamId) ?? "—")) + n(figB(`x-ended.${r.id}.rev`, r.revenue)) + n(figB(`x-ended.${r.id}.cost`, r.cost)) + n(figB(`x-ended.${r.id}.profit`, r.profit, r.profit < 0 ? `<b>${eok(r.profit)}</b>` : undefined)) + n(pctPt(r.rate)))),
          tr(`<td colspan="2">계 ${cnt(e.rows.length)}건</td>` + n(figB("x-ended.total.rev", e.total.revenue)) + n(figB("x-ended.total.cost", e.total.cost)) + n(figB("x-ended.total.profit", e.total.profit)) + n(pctPt(profitPct(e.total.revenue, e.total.profit))), "tot")) : `<p class="none">정산이 끝난 행사 없음</p>`) +
          notes(e.open > 0 && `정산 중 ${cnt(e.open)}건 제외.`) };
    } },
  { id: "card", name: "법인카드 사용", screens: ["month"],
    how: [["금액", "법인카드 전표(카드 거래처의 미지급금·미지급비용)의 원가·판관비"], ["나누는 기준", "부서. 직원별로는 나누지 않음"], ["넣지 않은 것", "아직 장부에 반영하지 않은 카드 사용"]],
    draw: (m) => {
      const c = m.cardTeams;
      if (!c) return null;
      return { title: `${month(c.month)} 법인카드 사용`, value: eok(c.amount), body: grid(["부서", "사용 금액|n", "전월 대비|n", "가장 많이 늘어난 항목"],
        c.depts.map((d) => tr(td(esc(d.name)) + n(figB(cardRef(d.code), d.amount)) + n(dif(`${cardRef(d.code)}.diff`, d.amount - d.before)) + td(d.up ? `${esc(d.up.name)} ${dif(`${cardRef(d.code)}.up`, d.up.diff)}` : "—"))),
        tr(td("계") + n(figB("x-card.total", c.amount)) + n(dif("x-card.total.diff", c.amount - c.before)) + td(""), "tot")) };
    } },
  { id: "clients", name: "고객 변화", screens: ["year"],
    how: [["견주는 기준", "장부 매출을 거래처 코드로 견줌"], ["신규", "올해만 매출이 있는 곳"], ["계속", "두 해 모두 매출이 있는 곳"], ["거래 없음", "작년에만 매출이 있는 곳"], ["기간", "작년은 1년 전체, 올해는 보고 기준일까지"], ["재작년", "장부가 있으면 매출도 보임. 재작년에만 매출이 있던 곳은 「작년부터 매출 없음」"]],
    draw: (m) => {
      const c = m.clientChange;
      if (!c) return null;
      const who = (xs: string[]) => { const t = xs.slice(0, 3).join(", "); return t ? clT(esc(t), t) : "—"; };
      const yr = (id: string, g: { now: number; before: number; before2?: number }) => (c.old ? n(figB(`x-clients.${id}.before2`, g.before2 ?? 0)) : "") + n(figB(`x-clients.${id}.before`, g.before)) + n(figB(`x-clients.${id}.now`, g.now));
      const row = (name: string, id: string, g: ClientGroup) => tr(td(name) + n(`${cnt(g.n)}곳`) + yr(id, g) + td(who(g.names)));
      return { value: `신규 ${cnt(c.added.n)} · 거래 없음 ${cnt(c.gone.n)}`, body: grid(["구분", "거래처|n", ...(c.old ? [`${+c.year - 2}년 매출|n`] : []), `${+c.year - 1}년 매출|n`, `${c.year}년 매출|n`, "주요 거래처"], [
        row("신규", "added", c.added), row("계속", "kept", c.kept), row("올해 거래 없음", "gone", c.gone), c.old?.n ? row("작년부터 매출 없음", "old", c.old) : "",
        c.rest.now || c.rest.before || c.rest.before2 ? tr(td("거래처 미확인") + n("—") + yr("rest", c.rest) + td("—")) : "",
      ].filter(Boolean), tr(td("계") + n(`${cnt(c.added.n + c.kept.n + c.gone.n + (c.old?.n ?? 0))}곳`) + yr("all", c) + td(""), "tot")) };
    } },
  { id: "staff", name: "인원과 급여", screens: ["year"],
    how: [["자료", "장부의 직원 급여(계정 802~805)와 급여 전표의 사원 수"], ["보이는 범위", "회사 합계만. 직원별 금액은 없음"], ["인상 금액", "올해 월평균 급여 합계 × 12 × 인상률"], ["채용 금액", "1인당 한 달 급여 × 12"]],
    draw: (m) => {
      const s = m.staffCost;
      if (!s) return null;
      const ys = [...(s.before2 ? [{ y: +s.year - 2, v: s.before2 }] : []), ...(s.before ? [{ y: +s.year - 1, v: s.before }] : []), { y: +s.year, v: s.now }], unknown = ys.filter((x) => x.v.unknown);
      return { value: `${cnt(s.now.heads, 1)}명`, body:
        flowTable(["구분", ...ys.map((x) => `${x.y}년|n`)], [
          { name: "집계 기간", cells: ys.map((x) => `${cnt(x.v.months)}개월`) },
          { name: "월평균 인원", cells: ys.map((x) => `${cnt(x.v.heads, 1)}명`) },
          { name: "급여 합계", cells: ys.map((x) => figB(`x-staff.${x.y}.total`, x.v.total)) },
          { name: "1인당 한 달 급여", cells: ys.map((x) => figB(`x-staff.${x.y}.perHead`, x.v.perHead)) },
        ], "ex1") +
        flowTable(["인상·채용 시", "연간 증가액|n"], [
          ...s.raise.map((r) => ({ name: `급여 ${pctT(r.rate)} 인상`, cells: [dif(raiseRef(r.rate), r.amount)] })),
          { name: "평균 급여로 1명 채용", cells: [dif("x-staff.hire", s.hire)] },
        ], "ex1") +
        notes("임원 급여, 회사 부담 보험료, 퇴직금 제외.", ...unknown.map((x) => `${x.y}년 ${cnt(x.v.unknown)}개월은 인원 미확인으로 제외.`)) };
    } },
];

// ───────── 고른 상태 ─────────
/** order = 보고마다 본인이 바꾼 차례(안 바꾼 보고는 없음). */
export interface ExtraStore { on: Record<string, true>; dates: OwnDate[]; order?: Partial<Record<ExtraScreen, ExtraId[]>> }
export const EXTRAS_KEY = "reportExtras";
const slot = (id: ExtraId, s: ExtraScreen) => `${id}:${s}`;
/** 고른 칸(on/<항목>:<보고>)의 이름: 「주간 · 항목 이름」. 모르면 빈 글. */
export function extraName(path: string): string {
  const at: Record<string, string> = { week: "주간", month: "월간", year: "연간" };
  if (path.startsWith("order/")) return `${at[path.slice(6)] ?? ""} · 항목 차례`;
  const [id, screen] = path.replace(/^on\//, "").split(":"), x = EXTRAS.find((e) => e.id === id);
  return x && screen ? `${at[screen] ?? ""} · ${x.name}` : "";
}
/** 바꾼 차례(order/<보고>)를 항목 이름으로 이어 적은 글. */
export const orderNames = (ids: unknown): string => (Array.isArray(ids) ? ids.flatMap((id) => EXTRAS.find((e) => e.id === id)?.name ?? []).join(", ") : "");
const SLOTS = new Set(EXTRAS.flatMap((x) => x.screens.map((s) => slot(x.id, s))));
export const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
/** 저장 값 읽기: 모르는 열쇠와 모양이 다른 줄은 버린다. 처음에는 모두 「넣지 않음」. */
export function readExtras(v: unknown): ExtraStore {
  const o = (v && typeof v === "object" ? v : {}) as { on?: unknown; dates?: unknown; order?: unknown };
  const on = Object.entries(o.on && typeof o.on === "object" ? o.on : {}).filter(([k, x]) => SLOTS.has(k) && x === true).map(([k]) => [k, true] as const);
  const dates = (Array.isArray(o.dates) ? o.dates : []).filter((d): d is OwnDate => !!d && typeof d.id === "string" && isDate(d.date) && typeof d.what === "string" && !!d.what.trim())
    .map((d) => ({ id: d.id, date: d.date, what: d.what, todo: typeof d.todo === "string" ? d.todo : "" }));
  const order = Object.entries(o.order && typeof o.order === "object" ? o.order : {}).flatMap(([k, x]) => {
    const ids = Array.isArray(x) ? [...new Set(x)].filter((id): id is ExtraId => SLOTS.has(`${id}:${k}`)) : [];
    return ids.length ? [[k, ids] as const] : [];
  });
  return { on: Object.fromEntries(on), dates, ...(order.length ? { order: Object.fromEntries(order) } : {}) };
}
/** 그 보고의 항목들, 본인이 바꾼 차례대로. 바꾼 차례에 없는 항목은 원래 차례로 뒤에 잇는다. 옆 칸과 보고서가 함께 쓴다. */
function inOrder(s: ExtraStore, screen: ExtraScreen): Extra[] {
  const all = EXTRAS.filter((x) => x.screens.includes(screen)), set = s.order?.[screen] ?? [];
  return [...set.flatMap((id) => all.filter((x) => x.id === id)), ...all.filter((x) => !set.includes(x.id))];
}
/** 한 칸 위로(-1)·아래로(1). 끝이거나 그 보고에 없는 항목이면 그대로. */
export function moveExtra(s: ExtraStore, id: ExtraId, screen: ExtraScreen, by: -1 | 1): ExtraStore {
  const ids = inOrder(s, screen).map((x) => x.id), i = ids.indexOf(id), j = i + by;
  if (i < 0 || j < 0 || j >= ids.length) return s;
  [ids[i], ids[j]] = [ids[j]!, ids[i]!];
  return { ...s, order: { ...s.order, [screen]: ids } };
}
export function setExtra(s: ExtraStore, id: ExtraId, screen: ExtraScreen, yes: boolean): ExtraStore {
  const { [slot(id, screen)]: _old, ...rest } = s.on;
  return { ...s, on: yes ? { ...rest, [slot(id, screen)]: true } : rest };
}

/** 항목마다 넣을 수 있는 보고에 모두 넣은 상태: 고르지 않은 항목의 근거를 열 때와 전수 점검(selfaudit.ts)이 쓴다. */
export const everyExtra = (s: ExtraStore): ExtraStore => ({ ...s, on: Object.fromEntries([...SLOTS].map((k) => [k, true as const])) });

// ───────── 그리기 ─────────
/** 보고서에 넣기로 고른 항목, 본인이 정한 차례대로(근거 묶음도 이 차례). */
export const chosenIds = (s: ExtraStore, screen: ExtraScreen): ExtraId[] => inOrder(s, screen).filter((x) => s.on[slot(x.id, screen)]).map((x) => x.id);
/** 보고서에 넣을 [제목, 표], 본인이 정한 차례대로. 보고서 맨 끝 항목으로 이어진다(docs.ts items). */
export function chosenExtras(s: ExtraStore, screen: ExtraScreen, m: ReportModel, c: ExtraCtx): [title: string, body: string][] {
  return inOrder(s, screen).filter((x) => s.on[slot(x.id, screen)]).flatMap((x) => { const d = x.draw(m, c); return d ? [[d.title ?? x.name, d.body] as [string, string]] : []; });
}

/** 넣는 칸에 적던 글. 다시 그려도, 저장하지 못해도 남는다. */
export type DateDraft = Partial<Record<"date" | "what" | "todo", string>>;
/** 회사 기한을 펼친 자리: 직접 넣은 기한과 넣는 칸, 업무일지에서 찾은 후보. */
function dateBox(c: ExtraCtx, readonly: boolean, draft: DateDraft): string {
  const list = [...c.dates].sort((a, b) => a.date.localeCompare(b.date));
  const own = list.length ? `<ul class="ex-dates">${list.map((d) => `<li><span class="nowrap">${esc(d.date)}</span><span>${esc(d.what)}${d.todo ? ` · ${esc(d.todo)}` : ""}</span>${readonly ? "" : `<button type="button" class="btn ghost sm" data-date-del="${esc(d.id)}" aria-label="${esc(d.what)} 기한 지우기">지우기</button>`}</li>`).join("")}</ul>` : "";
  if (readonly) return `<h4>직접 넣은 기한</h4>${own}<p class="ex-how">기한은 수집 확장이 있는 PC에서 넣습니다.</p>`;
  const hints = c.hints.map((h) => `<li><span>${esc(h.kind)}<span class="sub" title="${esc(h.text)}">업무일지 ${md(h.date)} · ${esc(h.text)}</span></span><button type="button" class="btn ghost sm" data-date-fill="${esc(h.kind)}">날짜 넣기</button></li>`).join("");
  const val = (k: keyof DateDraft) => (draft[k] ? ` value="${esc(draft[k])}"` : "");
  return `<h4>직접 넣은 기한</h4>${own}<form class="ex-form" autocomplete="off" data-extra-date><label>기한<input type="date" name="date" required${val("date")}></label><label>내용<input type="text" name="what" required maxlength="40"${val("what")} placeholder="임대차 계약 만료"></label><label>할 일<input type="text" name="todo" maxlength="40"${val("todo")} placeholder="연장 여부 결정"></label><button class="btn sm">넣기</button></form>` +
    (hints ? `<h4>업무일지에서 찾은 것</h4><ul class="ex-dates">${hints}</ul>` : "");
}

/** 보고서 옆 칸 맨 위의 목록: 넣을지 고르는 칸 + 지금 값. 이름을 누르면 보고서에 들어갈 표와 계산 방법이 펼쳐진다. readonly = 확장이 없는 기기의 읽기 전용 보기: 고르기는 되고(메모리에만, cloud.ts viewBackend) 직접 적는 기한만 막는다. ordering = 순서 바꾸는 중: 줄마다 지금 값 대신 위로·아래로. */
export function extrasPanel(s: ExtraStore, screen: ExtraScreen, m: ReportModel, c: ExtraCtx, ui: { open: ReadonlySet<string>; readonly: boolean; draft?: DateDraft; ordering?: boolean }): string {
  const list = inOrder(s, screen);
  if (!list.length) return "";   // 고를 항목이 없는 보고(주간)에는 칸을 두지 않는다
  const ordering = !!ui.ordering && list.length > 1;
  const rows = list.map((x, i) => {
    const on = !!s.on[slot(x.id, screen)], box = `<li data-extra="${x.id}"><input type="checkbox" aria-label="${x.name} 보고서에 넣기"${on ? " checked" : ""}>`;
    const move = (by: -1 | 1, name: string, end: boolean) => `<button type="button" class="btn ghost sm" data-ex-move="${by}" aria-label="${x.name} ${name}"${end ? " disabled" : ""}>${name}</button>`;
    if (ordering) return `${box}<div class="ex-move"><span>${x.name}</span>${move(-1, "위로", i === 0)}${move(1, "아래로", i === list.length - 1)}</div></li>`;
    const d = x.draw(m, c);
    return box +
      `<details${ui.open.has(x.id) ? " open" : ""}><summary><span>${x.name}</span><b>${d ? d.value : "자료 없음"}</b></summary>${d ? `<div class="kdoc kdoc-ceo">${d.body}</div>` : ""}${x.id === "deadlines" ? dateBox(c, ui.readonly, ui.draft ?? {}) : ""}<div class="ex-how">${howTable(x.how)}</div></details></li>`;
  });
  return `<section class="ex-side"><div class="ex-top"><h2>보고서에 넣을 항목</h2>${list.length > 1 ? `<button type="button" class="btn ghost sm" data-ex-order>${ordering ? "순서 바꾸기 끝내기" : "순서 바꾸기"}</button>` : ""}</div>${ui.readonly ? `<p class="meta">${sayHtml(`골라서 보고 인쇄할 수 있지만 이 기기에서는 저장되지 않습니다. 새로고침하면 PC에서 고른 대로 돌아갑니다.`)}</p>` : ""}<ul>${rows.join("")}</ul></section>`;
}
