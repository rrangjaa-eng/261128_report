// 예전 인트라넷(2025년 ~ 2026년 3월) 프로젝트 → 지금 인트라넷 목록에 없는 분개장 프로젝트의 계획 숫자.
//
// 키: 분개장 nm_project 두 번째 [코드](journalProjectCodes) = 예전 인트라넷 행사명 맨 앞 [코드]. 글자 그대로 같을 때만.
//   실제 자료(2026-11-30): 지금 인트라넷에 없는 분개장 코드 162개 중 159개가 예전 목록에 있고, 그중 이름이 다르게 적힌 29개도
//   장부 매출이 예전 계산서 금액과 같았다(코드가 맞는 키). 이름은 잇는 데 쓰지 않는다.
// 쓰는 곳: 프로젝트 표의 계획(견적·실행가)·클라이언트·이름·끝남. 지금 인트라넷 목록에는 넣지 않는다 — 남은 예산·미발행·예상 매출은
//   지금 인트라넷 프로젝트만(예전 행사는 모두 끝남, 사용자 2026-11-05). 지금 인트라넷에 같은 코드가 있으면 지금 것을 쓴다.
// 예전 목록에 같은 코드가 둘 이상이면 계산서 금액이 그 코드의 장부 매출과 같은 줄이 꼭 하나일 때만 그 줄로 잇고, 아니면 붙이지 않고 '확인 필요'로 보인다.
// 예전 지급 요청 목록은 읽지 않는다: 예전 요청은 모두 끝난 건이고 원가 줄은 이미 분개장 코드로 프로젝트에 붙어 있다.
import type { Captures } from "../localstore";
import type { CheckResult } from "./checks";
import { normDate, type JournalLine, type RawRow } from "./journal";
import { eventDateOf, parseProjects, type Project, type ProjectResults } from "./projects";
import { plSum } from "./profit";
import { cnt, parseLooseAmount } from "./money";
import { toIso } from "./util";

export const OLD_SOURCE = "upload_old_projects";
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

/** 예전 목록 줄 → 지금 인트라넷 프로젝트 줄 모양. 머리글 '행사일▲'·'수익율', 행사일 '시작~끝'은 끝 날짜. */
export function oldProjectRow(r: RawRow): RawRow {
  const out: RawRow = {};
  for (const [k, v] of Object.entries(r)) {
    const key = k.replace(/[▲▼\s]/g, "");
    out[key === "수익율" ? "수익률" : key] = v;
  }
  // 기간이면 끝나는 날(지금 인트라넷과 같은 함수, projects.ts eventDateOf).
  const end = normDate(out.행사일) ? null : eventDateOf(out.행사일);
  if (end) out.행사일 = toIso(end);
  out.pro_num = "";             // 예전 내부번호는 지금 인트라넷 pro_num 과 다른 번호다(겹치지 않게 비움)
  out.대표이사 = "승인완료(예전 인트라넷)"; // 끝난 행사(남은 예산 없음)
  return out;
}

/** 올린 예전 목록 파일들의 줄(파일마다 한 조각). 없으면 null. */
export function oldProjectRows(c: Captures): RawRow[] | null {
  const parts = c[OLD_SOURCE]?.parts;
  if (!parts) return null;
  return Object.values(parts).flatMap((p) => (p.rows as RawRow[]).map(oldProjectRow));
}

export interface OldInfo { client: string; eventDate: string | null }

/**
 * res.projects 중 지금 인트라넷에 없는(inIntranet=false) 프로젝트에 예전 계획을 붙인다(res 를 고침).
 * budgetUse 는 비워 둔다(끝난 예전 행사는 표의 계획 대비 실제로만 본다).
 * 돌려주는 check: 분개장(올해·작년)의 '지금 인트라넷에 없는 코드' 중 예전 목록으로 이은 수, 예전 계산서 금액과 장부 매출이 같은 수.
 */
export function applyOldProjects(res: ProjectResults, rows: RawRow[] | null, current: Project[], lines: JournalLine[], prevLines: JournalLine[] | null): CheckResult {
  const id = "old-intranet", title = "잇는 키 · 분개장 프로젝트(3월 이전) → 예전 인트라넷";
  if (!rows) return { id, title, label: "장부 프로젝트(3월 이전) → 예전 인트라넷", brief: "예전 인트라넷 프로젝트 파일이 없습니다\n「자료 수집 › 엑셀 업로드·백업」에서 올리면 3월 이전 프로젝트에 계획 숫자가 붙습니다.", status: "unknown", detail: "예전 인트라넷 프로젝트 CSV 가 없습니다. 「자료 수집 › 엑셀 업로드·백업」에서 PC 수집\\예전인트라넷\\old_projects_2025.csv·old_projects_2026.csv 를 올리면 3월 이전 프로젝트에 계획 숫자가 붙습니다.", evidence: { facts: [["예전 인트라넷 프로젝트 파일", "올리지 않음"]], tables: [] } };
  const parsed = parseProjects(rows);
  const count = new Map<string, number>();
  for (const p of parsed.items) count.set(p.code, (count.get(p.code) ?? 0) + 1);
  const cur = new Set(current.map((p) => p.code));
  // 분개장 두 해의 코드 중 지금 인트라넷에 없는 것의 장부 매출 합(두 해). 예전 계산서 금액과 견줘 코드가 맞는지 본다.
  const rev = new Map<string, number>();
  const oldCode = (c: string | null) => (c && !cur.has(c) ? c : null);
  for (const ls of [prevLines ?? [], lines]) {
    for (const l of ls) { const c = oldCode(l.projectCode); if (c && !rev.has(c)) rev.set(c, 0); }
    for (const [c, v] of plSum(ls, { secs: ["매출"], key: (x) => oldCode(x.line.projectCode) })) rev.set(c, rev.get(c)! + v);
  }
  const old = new Map(parsed.items.filter((p) => count.get(p.code) === 1).map((p) => [p.code, p]));
  // 예전 목록에 같은 코드가 둘 이상이면: 코드가 같고 계산서 금액이 그 코드의 장부 매출과 같은 줄이 꼭 하나일 때만 그 줄로 잇는다(코드 + 금액).
  const dupFixed: string[] = [];
  for (const [code, n] of count) {
    if (n < 2 || !rev.has(code)) continue;
    const same = parsed.items.filter((p) => p.code === code && parseLooseAmount(p.invoicedRaw) === rev.get(code) && rev.get(code) !== 0);
    if (same.length === 1) { old.set(code, same[0]!); dupFixed.push(code); }
  }
  const dupCodes = [...count].filter(([c, n]) => n > 1 && !old.has(c)).map(([c]) => c).sort();

  for (const r of res.projects) {
    if (r.inIntranet || cur.has(r.code)) continue;
    const p = old.get(r.code);
    if (!p) continue;
    r.name = p.name || r.name;
    const profit = p.quote !== null && p.budget !== null ? p.quote - p.budget : null;
    r.plan = { quote: p.quote, budget: p.budget, profit, rate: profit !== null && p.quote ? profit / p.quote : null };
    r.old = { client: p.client, eventDate: p.eventDate, eventStart: p.eventStart, mgmtApproved: p.mgmtApproved, ceoApproved: p.ceoApproved };
  }

  const codes = [...rev.keys()].sort();
  const hit = codes.filter((c) => old.has(c));
  const dup = codes.filter((c) => dupCodes.includes(c));
  const miss = codes.filter((c) => !old.has(c) && !dupCodes.includes(c));
  const invDiff = hit.filter((c) => { const inv = parseLooseAmount(old.get(c)!.invoicedRaw); return inv !== null && inv !== rev.get(c); });
  const rowsOut: NonNullable<CheckResult["rows"]> = [
    ...dup.map((c) => ({ 코드: c, 상태: "예전 목록에 같은 코드가 둘 이상(붙이지 않음)", "장부 매출": rev.get(c) ?? 0, "예전 계산서": null })),
    ...miss.map((c) => ({ 코드: c, 상태: "예전 목록에 없음", "장부 매출": rev.get(c) ?? 0, "예전 계산서": null })),
    ...invDiff.map((c) => ({ 코드: c, 상태: "장부 매출과 예전 계산서 금액이 다름", "장부 매출": rev.get(c) ?? 0, "예전 계산서": parseLooseAmount(old.get(c)!.invoicedRaw) })),
  ];
  const detail = `행사명 [코드] = nm_project 두 번째 [코드]: ${hit.length}/${codes.length}`
    + ` · 장부 매출 = 예전 계산서 금액 ${hit.length - invDiff.length}/${hit.length}`
    + (dupFixed.length ? ` · 예전 목록에 같은 코드가 둘 이상이라 계산서 금액 = 장부 매출인 행으로 이음 ${dupFixed.sort().join(", ")}` : "")
    + (dup.length ? ` · 예전 목록에 같은 코드 둘 이상 ${dup.join(", ")}` : "")
    + (miss.length ? ` · 예전 목록에 없음 ${miss.join(", ")}` : "")
    + (parsed.unreadable.length ? ` · 행사명에 [코드]가 없는 예전 행 ${cnt(parsed.unreadable.length)}개` : "");
  // 화면용 이름·짧은 설명(title·detail 은 확인함 열쇠라 그대로, 2026-12-07).
  const brief = `예전 인트라넷에서 찾은 장부 프로젝트 ${hit.length} / ${codes.length}`
    + `\n장부 매출이 예전 계산서 금액과 같은 것 ${hit.length - invDiff.length}/${hit.length}${miss.length ? ` · 예전 목록에 없음 ${cnt(miss.length)}개` : ""}${dup.length ? ` · 같은 코드 여럿 ${cnt(dup.length)}개` : ""}`;
  const evidence = {
    facts: [["견준 것", "장부(작년·올해) 프로젝트 코드 중 지금 인트라넷에 없는 것을 예전 인트라넷 행사명 [코드]로 잇고, 장부 매출과 예전 계산서 금액을 견줌"], ["지금 인트라넷에 없는 장부 코드", `${cnt(codes.length)}개`], ["예전 목록으로 이음", `${cnt(hit.length)}개`], ["장부 매출 = 예전 계산서", `${cnt(hit.length - invDiff.length)}개`], ["예전 목록 행", `${cnt(parsed.items.length)}행(행사명에 [코드] 없는 행 ${cnt(parsed.unreadable.length)}개)`]] as [string, string][],
    tables: [{ title: `장부 코드 ${cnt(codes.length)}개`, heads: ["코드", "예전 행사명", "장부 매출(원)", "예전 계산서(원)", "상태"], rows: codes.map((c) => { const o = old.get(c), inv = o ? parseLooseAmount(o.invoicedRaw) : null; return [c, o?.name ?? "", rev.get(c) ?? 0, inv ?? "", dup.includes(c) ? "같은 코드 여럿" : !o ? "예전 목록에 없음" : invDiff.includes(c) ? "금액 다름" : "같음"] as (string | number)[]; }) }],
  };
  return { id, title, label: "장부 프로젝트(3월 이전) → 예전 인트라넷", brief, status: hit.length === codes.length ? "ok" : "fail", detail, rows: rowsOut, evidence };
}
