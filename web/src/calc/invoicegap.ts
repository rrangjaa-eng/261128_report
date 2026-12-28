// 인트라넷 계산서 발행 금액 ↔ 장부 매출이 다른 프로젝트(사용자 카드 2026-12-28 「둘 다 고치기」).
// 매출 전표에 프로젝트 코드가 잘못 붙으면 두 금액이 어긋난다. 인트라넷 금액은 견주는 데만 쓰고 보고 숫자·차이 판정에는 넣지 않는다.
// 행사 시작 전도 본다: 「이익이 다른 곳」(profitgap.ts gapSkip)은 원가가 덜 들어와 빼지만, 계산서는 나간 날 바로 장부와 같아야 한다.
import { inGroup, isRevenue } from "./accounts";
import { parseLooseAmount, isBlank } from "./money";
import { projectTitle, type JournalLine } from "./journal";
import { plSum } from "./profit";
import type { Project, ProjectResults } from "./projects";
import { lineId } from "./util";

export interface InvoiceGapRow {
  code: string; name: string; client: string;
  /** 인트라넷 목록에 있는 프로젝트. false = 장부에만 있는 코드(전표에 코드를 잘못 적었을 수 있다). */
  listed: boolean;
  /** 인트라넷 계산서 칸. */
  invoiced: number;
  /** 장부 매출(작년 몫 포함) · 이 코드로 남아 있는 선수금(행사 전 계산서는 매출이 아니라 선수금으로 잡힌다). */
  revenue: number; advance: number;
  /** 장부(매출 + 선수금) − 인트라넷 계산서. */
  diff: number;
  /** 근거: 이 코드의 매출·선수금 전표 줄. */
  lines: string[];
}
export interface InvoiceGap { /** 차이 큰 순. */ rows: InvoiceGapRow[]; /** 견준 프로젝트 수. */ n: number; /** 계산서 칸을 못 읽어 견주지 못한 코드. */ unread: string[] }

/** lines = 작년 + 올해 분개장(res 가 센 날짜까지).
 *  outside = 지금 목록에 없는 장부 코드도 볼 때: 장부의 해(그 해 전표가 있는 코드만)와 예전 인트라넷 코드(여기 있으면 3월 이전 프로젝트라 뺀다). 예전 목록을 모르면 null(가릴 수 없어 보지 않는다). */
export function invoiceGap(projects: readonly Project[], res: ProjectResults, lines: readonly JournalLine[], outside: { year: string; old: ReadonlySet<string> } | null = null): InvoiceGap {
  const revenue = new Map(res.projects.map((r) => [r.code, r.whole.revenue])), book = new Map<string, { advance: number; lines: string[]; last: JournalLine }>();
  for (const l of lines) {
    const adv = inGroup(l.account, "advanceReceived");
    if (!l.projectCode || !(adv || isRevenue(l.account))) continue;
    const b = book.get(l.projectCode) ?? book.set(l.projectCode, { advance: 0, lines: [], last: l }).get(l.projectCode)!;
    if (adv) b.advance += l.credit - l.debit;
    b.lines.push(lineId(l));
    if (l.date >= b.last.date) b.last = l;
  }
  const by = new Map<string, { p: Pick<Project, "name" | "client">; invoiced: number | null; listed: boolean }>();
  for (const p of projects) {
    const v = isBlank(p.invoicedRaw) ? 0 : parseLooseAmount(p.invoicedRaw), was = by.get(p.code);
    by.set(p.code, { p: was?.p ?? p, invoiced: v === null || was?.invoiced === null ? null : v + (was?.invoiced ?? 0), listed: true });
  }
  if (outside) for (const [code, b] of book) if (!by.has(code) && !outside.old.has(code) && b.last.date.startsWith(outside.year)) by.set(code, { p: { name: projectTitle(b.last), client: b.last.tradeName }, invoiced: 0, listed: false });
  // 매출은 프로젝트 결과(res)와 같은 값. res 에 없는 코드(올해 매출·원가 줄이 없고 선수금뿐)만 같은 셈(plSum)으로 더한다.
  for (const [code, v] of plSum(lines, { secs: ["매출"], key: (x) => (x.line.projectCode && by.has(x.line.projectCode) && !revenue.has(x.line.projectCode) ? x.line.projectCode : null) })) revenue.set(code, v);
  const rows: InvoiceGapRow[] = [], unread: string[] = [];
  for (const [code, { p, invoiced, listed }] of by) {
    if (invoiced === null) { unread.push(code); continue; }
    const b = book.get(code), rev = Math.round(revenue.get(code) ?? 0) + 0, advance = Math.round(b?.advance ?? 0) + 0, diff = rev + advance - invoiced;
    if (diff) rows.push({ code, name: p.name, client: p.client, listed, invoiced, revenue: rev, advance, diff, lines: b?.lines ?? [] });
  }
  rows.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || a.code.localeCompare(b.code));
  return { rows, n: by.size - unread.length, unread };
}
