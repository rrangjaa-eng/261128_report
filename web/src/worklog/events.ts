// 사이트 자료와 잇기(제안 1~4, 사용자 채택 2026-11-30). 원칙: 금액은 원자료 값 그대로, 연결은 코드·번호 열쇠로만.
// 사이트 기록은 일지 "후보"이고, 처리량 표에는 누르지 않아도 「사이트 기록」으로 들어간다(검토 결정 라-2, 일지로 옮긴 것은 한 번만).
import type { CheckLog, Entry, Evidence, SiteEvent, Worklog } from "./model";
import { EVENT_AREA, evDismissed, hiddenEvent } from "./model";
import { seoulIso, isoAddDays, toIso } from "../calc/util";
import { cnt } from "../calc/money";

const day = (iso: string) => seoulIso(iso);
const md = (d: string) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;

// ───────── 사이트 기록 만들기 ─────────
export function transferEvent(x: { madeAt: string; payDate: string; file: string; items: { sig: string; amount: number }[] }): SiteEvent {
  const pd = /^\d{8}$/.test(x.payDate) ? toIso(x.payDate) : x.payDate;
  return { id: `이체 파일|${x.madeAt}`, type: "이체 파일", at: x.madeAt, date: day(x.madeAt), label: `대량이체 파일 작성(지급일 ${md(pd)}, ${cnt(x.items.length)}건)`,
    qty: { item: "지급", amount: x.items.length, unit: "건" }, amount: x.items.reduce((a, i) => a + i.amount, 0), due: pd, keys: [`지급일:${pd}`] };
}
/** year: 연간 보고의 해(인쇄본 보관과 같은 해). 1월에 작년 연간 보고를 인쇄해도 그 해 열쇠로(연도 넘어갈 때 점검 #33). 없으면 인쇄한 날의 해. */
export function reportPrintEvent(x: { at: string; screen: "week" | "month" | "year" | "team"; payDate?: string; month?: string; year?: string; team?: string }): SiteEvent {
  const nm = { week: "주간", month: "월간", year: "연간", team: "팀장" }[x.screen];
  const base = x.screen === "week" ? x.payDate ?? "" : x.screen === "month" ? x.month ?? "" : x.screen === "team" ? x.team ?? "" : x.year ?? day(x.at).slice(0, 4);
  return { id: `대표 보고 인쇄|${x.screen}|${base}|${day(x.at)}`, type: "대표 보고 인쇄", at: x.at, date: day(x.at),
    label: `${nm} 대표 보고 제출 확정${x.screen === "week" && x.payDate ? `(지급일 ${md(x.payDate)})` : x.screen === "month" && x.month ? `(${+x.month.slice(5, 7)}월)` : x.screen === "year" ? `(${base}년)` : ""}`,
    qty: { item: "대표 보고", amount: 1, unit: "회" }, ...(x.screen === "week" && x.payDate ? { due: x.payDate } : {}), keys: [`보고:${x.screen}:${base}`] };
}
export function mgmtPrintEvent(x: { at: string; screen: string; figures: number; ok: number }): SiteEvent {
  return { id: `경영관리 보고 인쇄|${x.screen}|${day(x.at)}`, type: "경영관리 보고 인쇄", at: x.at, date: day(x.at),
    label: `경영관리 보고(${x.screen}) 근거 대조: 대표 보고 숫자 ${cnt(x.figures)}개 중 ${cnt(x.ok)}개 원 단위 일치`,
    qty: { item: "근거 대조 숫자", amount: x.figures, unit: "개" }, keys: [`근거:${x.screen}`] };
}
export function editEvent(x: { at: string; kind: string; key: string; title: string; label: string }): SiteEvent {
  return { id: `대표 보고 고침|${x.kind}|${x.key}|${day(x.at)}`, type: "대표 보고 고침", at: x.at, date: day(x.at),
    label: `대표 보고 ${x.title} 수정: ${x.label}`, qty: { item: "대표 보고 고친 줄", amount: 1, unit: "건" }, keys: [`${x.kind}:${x.key}`] };
}
export function collectEvent(x: { at: string; sources: number }): SiteEvent {
  return { id: `자료 수집|${day(x.at)}`, type: "자료 수집", at: x.at, date: day(x.at), label: `위하고·인트라넷 자료 수집(${cnt(x.sources)}가지)`, qty: { item: "자료 수집", amount: 1, unit: "회" } };
}

/** 같은 열쇠는 한 번만. 바뀐 게 없으면 같은 객체(저장하지 않게). 400일 지났고 작년 1월 1일보다 앞인 것만 버림(연간 보고 1월이 빠지지 않게, 검토 다-8). */
export function addEvents(wl: Worklog, evs: SiteEvent[], now: string): Worklog {
  const have = new Set((wl.events ?? []).map((e) => e.id));
  const add = evs.filter((e) => !have.has(e.id));
  if (!add.length) return wl;
  const c400 = new Date(Date.parse(now) - 400 * 86_400_000).toISOString(), cYear = `${+now.slice(0, 4) - 1}-01-01`;
  const cut = c400 < cYear ? c400 : cYear;
  return { ...wl, events: [...(wl.events ?? []).filter((e) => e.at >= cut), ...add] };
}

// ───────── 오늘 한 일 후보(제안 1) ─────────
/** 이날까지 「안 씀」으로 뺀 줄은 목록에서 숨긴다(사용자 2026-12-09 「12/4까지 안 쓰기로 한 목록들은 숨기고」). 그 뒤 안 씀은 표시만 붙어 남는다. */
export const OLD_OFF_UNTIL = "2026-12-04";
/** 이미 일지로 옮긴 사이트 기록. */
const usedEvents = (wl: Worklog) => new Set(wl.entries.filter((e) => !e.deleted && e.fromEvent).map((e) => e.fromEvent));
/** 기간 안에 일지로 옮기지 않았고 「안 씀」도 아닌 처리 기록(이미 일지가 된 것은 일지로 센다). */
export const looseEvents = (wl: Worklog, start: string, end: string): SiteEvent[] => {
  const used = usedEvents(wl);
  return (wl.events ?? []).filter((e) => e.date >= start && e.date <= end && !used.has(e.id) && !evDismissed(wl, e.id));
};
/** 최근 days일 사이트 기록 중 아직 일지로 만들지 않은 것(최근 것 먼저). 「안 씀」 누른 것도 숨기지 않는다(사용자 2026-12-08). 단 OLD_OFF_UNTIL 까지의 안 씀은 숨김. */
export function candidates(wl: Worklog, today: string, days = 7): SiteEvent[] {
  const used = usedEvents(wl);
  const from = isoAddDays(today, -(days - 1));
  return (wl.events ?? []).filter((e) => e.date >= from && e.date <= today && !used.has(e.id) && !hiddenEvent(e.id) && !(e.date <= OLD_OFF_UNTIL && evDismissed(wl, e.id))).sort((a, b) => (a.at < b.at ? 1 : -1));
}
/** 금액도 함께 옮긴다(일지로 옮긴 사이트 기록은 집계에서 빠지므로, 코덱스 검토 업무일지 M05). */
export function entryFromEvent(ev: SiteEvent, id: string, now: string): Entry {
  const evidence: Evidence[] = [{ label: `사이트 기록: ${ev.label}`, url: "" }];
  return { id, kind: "정기", date: ev.date, area: EVENT_AREA[ev.type], text: ev.label, qty: ev.qty ? [ev.qty, ...(ev.amount != null ? [{ item: `${ev.qty.item} 금액`, unit: "원", amount: ev.amount }] : [])] : [], caseId: null, fromEvent: ev.id,
    detail: { evidence }, createdAt: now, updatedAt: now };
}

// ───────── 정기 운영 기한표(제안 4) ─────────
/** 「안 씀」 기록을 뺀 사이트 기록(처리량과 같은 규칙, 코덱스 검토 업무일지 M06). 기한표·「이체 파일 만듦」이 이것 하나. */
const liveEvents = (wl: Worklog) => (wl.events ?? []).filter((x) => !evDismissed(wl, x.id));
/** 그 지급일의 대량이체 파일을 만들었나(「안 씀」은 뺌, 사용자 카드 2026-12-17: 기한표와 같게). */
export const madeTransfer = (wl: Worklog, payDate: string): boolean => liveEvents(wl).some((e) => e.type === "이체 파일" && e.due === payDate);
/** 기한이 있는 사이트 기록(이체 파일·주간 대표 보고): 한 날이 기한(지급일) 이하인가. 같은 기한에 여러 번이면 처음 한 것. */
export function deadlineRows(wl: Worklog, start: string, end: string) {
  const first = new Map<string, SiteEvent>();
  for (const e of [...liveEvents(wl)].sort((a, b) => (a.at < b.at ? -1 : 1)))
    if (e.due && e.due >= start && e.due <= end && !first.has(`${e.type}|${e.due}`)) first.set(`${e.type}|${e.due}`, e);
  return [...first.values()].sort((a, b) => (a.due! < b.due! ? -1 : 1)).map((e) => ({ type: e.type, due: e.due!, date: e.date, onTime: e.date <= e.due!, label: e.label }));
}

// ───────── 점검 이력(제안 3) ─────────
/** 수집 뒤 점검 결과를 그날 상태로 남긴다. 직전 상태와 같으면 남기지 않는다(바뀐 날만). */
export function recordChecks(wl: Worklog, date: string, checks: { id: string; title: string; status: "ok" | "fail" | "unknown" }[]): Worklog {
  const log: CheckLog = { ...(wl.checks ?? {}) };
  let changed = false;
  for (const c of checks) {
    const cur = log[c.id] ?? { title: c.title, days: {} };
    const last = Object.keys(cur.days).filter((d) => d <= date).sort().at(-1);
    if (last && cur.days[last] === c.status) continue;
    log[c.id] = { title: c.title, days: { ...cur.days, [date]: c.status } };
    changed = true;
  }
  return changed ? { ...wl, checks: log } : wl;
}
/** 점검 하나의 발견일(처음 어긋난 날)과 해소일(그 뒤 다시 맞은 날). 사안의 발견일·결과 확인일 "후보"로만 쓴다. */
export function checkSpan(wl: Worklog, id: string): { title: string; found: string | null; resolved: string | null } | null {
  const c = wl.checks?.[id];
  if (!c) return null;
  const days = Object.keys(c.days).sort();
  const found = days.find((d) => c.days[d] === "fail") ?? null;
  const resolved = found ? days.find((d) => d > found && c.days[d] === "ok") ?? null : null;
  return { title: c.title, found, resolved };
}
