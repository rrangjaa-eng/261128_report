// 작년 분개장(자료 이름 wehago_journal_prev, 수집 스레드가 따로 보관). 한 번 받아 두고 바뀐 게 없으면 계속 쓴다.
// 쓰는 곳은 두 군데뿐: 해를 넘긴 프로젝트의 작년 매출·원가(projects.ts), 초기이월 미수의 발생일(receivables.ts).
// 올해 잔액·시산표 대조·월 손익·세금·결산에는 넣지 않는다(초기이월과 두 번 세게 됨).
import { normalizeJournal, type JournalLine, type RawRow } from "./journal";
import type { CheckResult } from "./checks";

const EPS = 1e-6;

/**
 * 작년 분개장 원문 → 줄 + 점검. year = 올해(장부일의 해). 자료가 없으면 lines null, 점검은 unknown.
 * 점검: 모든 줄이 작년 날짜인지, 못 읽는 줄이 없는지, 차변 합 = 대변 합인지.
 * 하나라도 어긋나면 lines 를 null 로 돌려 계산에 쓰지 않는다(틀린 자료로 날짜·원가를 붙이지 않음).
 * 작년 말 잔액 = 올해 초기이월인지는 작년 초 잔액(재작년 이월)을 모아 두지 않아 여기서 확인하지 못한다.
 */
export function prevYearJournal(rows: RawRow[] | null, year: number): { lines: JournalLine[] | null; check: CheckResult } {
  const id = "prev-journal", title = "작년 분개장";
  if (!rows || !rows.length) return { lines: null, check: { id, title, status: "unknown", detail: "작년 분개장이 없습니다. 해를 넘긴 프로젝트의 작년 원가와 작년 미수의 발생일은 모름으로 둡니다." } };
  const j = normalizeJournal(rows);
  const py = String(year - 1);
  const outside = j.lines.filter((l) => l.date.slice(0, 4) !== py).length;
  const debit = j.lines.reduce((s, l) => s + l.debit, 0), credit = j.lines.reduce((s, l) => s + l.credit, 0);
  const bad: string[] = [];
  if (outside) bad.push(`${py}년이 아닌 줄 ${outside}개`);
  if (j.unreadable.length) bad.push(`못 읽는 줄 ${j.unreadable.length}개`);
  if (Math.abs(debit - credit) > EPS) bad.push(`차변 합(${debit})과 대변 합(${credit})이 다름`);
  if (bad.length) return { lines: null, check: { id, title, status: "fail", detail: `${bad.join(", ")}. 작년 분개장을 계산에 쓰지 않았습니다.` } };
  return { lines: j.lines, check: { id, title, status: "ok", detail: `${py}년 ${j.lines.length}줄, 차변 합과 대변 합이 같습니다. 프로젝트의 작년 매출·원가와 작년 미수 발생일에만 씁니다.` } };
}
