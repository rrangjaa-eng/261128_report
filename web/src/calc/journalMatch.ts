// 분개장 두 자료를 잇는 기준. 이름이나 적요로 부서·프로젝트를 짐작하지 않는다.
import { deptOf, journalProjectCodes, normDate, type RawRow } from "./journal";
import { tradeKey, voucherKey } from "./keys";
import { readPair } from "./money";

const text = (v: unknown) => String(v ?? "").trim();
export const voucherNumber = (v: unknown) => text(v).replace(/^0+(?=\d)/, "");
const fields = ["nm_project", "nm_dept", "nm_emp"] as const;
type Target = { row: RawRow; index: number };
type Source = { row: RawRow; codes: string[]; uncertain?: Set<string> };
type Request = { targets: Target[]; candidates: Source[]; specificity: number; key: string };

/** 전표번호 자릿수·금액 표기·빈 반대쪽 금액은 달라도 같은 줄이다. */
function identity(row: RawRow) {
  const date = normDate(row.da_date), voucher = voucherNumber(row.no_acct);
  const pair = readPair(row.mn_bungae1, row.mn_bungae2);
  if (!date || "error" in pair) return null;
  const project = journalProjectCodes(row.nm_project);
  const codes = [tradeKey(row.cd_trade), deptOf(row.nm_dept).code ?? "", project.wehago ?? "", project.intranet ?? ""];
  const key = JSON.stringify([voucherKey({ date, voucher }), text(row.cd_acctit), pair.debit, pair.credit]);
  return { key, codes };
}

/** 엑셀에 실제 적힌 코드 조합만 색인한다. 같은 조건을 가진 줄은 후보 목록 하나를 공유한다. */
function requests(sources: Source[], targets: (Target & { codes: string[] })[]): Request[] {
  const indexes = new Map<number, Map<string, Request>>();
  for (const target of targets) {
    const mask = target.codes.reduce((m, c, i) => c ? m | (1 << i) : m, 0);
    const index = indexes.get(mask) ?? indexes.set(mask, new Map()).get(mask)!;
    const key = JSON.stringify(target.codes);
    const request: Request = index.get(key) ?? { key, targets: [], candidates: [], specificity: target.codes.filter(Boolean).length };
    request.targets.push(target);
    index.set(key, request);
  }
  for (const [mask, index] of indexes) for (const source of sources) {
    const key = JSON.stringify(source.codes.map((c, i) => mask & (1 << i) ? c : ""));
    index.get(key)?.candidates.push(source);
  }
  return [...indexes.values()].flatMap(index => [...index.values()]).filter(r => r.candidates.length)
    .sort((a, b) => a.candidates.length - b.candidates.length || b.specificity - a.specificity || a.key.localeCompare(b.key));
}

function assign(queue: Request[], conflicts: Set<number>) {
  const used = new Map<Source, Request>();
  const flag = (request: Request) => request.targets.forEach(t => conflicts.add(t.index));
  for (const request of queue) {
    const { candidates, targets } = request;
    const available = candidates.filter(s => !used.has(s));
    // 같은 우선순위에서 후보가 모자라면 어느 자료 줄에 소속을 넣을지 확정할 수 없다.
    if (available.length < targets.length) {
      const equal = new Set<Request>();
      for (const s of candidates) {
        const first = used.get(s);
        if (first && first.candidates.length === candidates.length && first.specificity === request.specificity) equal.add(first);
      }
      if ((available.length || equal.size) && fields.some(k => candidates.some(s => text(s.row[k])) && targets.some(t => !text(t.row[k])))) {
        flag(request);
        equal.forEach(flag);
        continue;
      }
    }
    const first = available[0];
    if (!first) continue;
    const missing = fields.filter(k => targets.some(t => !text(t.row[k])));
    if (available.some(s => missing.some(k => s.uncertain?.has(k) || text(s.row[k]) !== text(first.row[k])))) {
      flag(request);
      continue;
    }
    targets.forEach(({ row }, i) => {
      const source = available[i];
      if (!source) return;
      used.set(source, request);
      for (const k of missing) if (!text(row[k]) && text(source.row[k])) row[k] = source.row[k];
    });
  }
}

/** 확장 줄을 한 번만 읽는다. 파일마다 독립적으로 엑셀 사본의 빈칸을 채우고 모호한 자료 줄 번호(0부터)를 돌려준다. */
export function journalMatcher(rows: RawRow[]) {
  const pool = new Map<string, Source[]>();
  for (const row of rows) {
    const id = identity(row);
    if (id) (pool.get(id.key) ?? pool.set(id.key, []).get(id.key)!).push({ row, codes: id.codes });
  }
  // 코드가 같은 원본 여러 줄은 어느 것이 먼저 쓰였는지 구별할 수 없다.
  // 남은 한 줄만 보고 앞선 선택에 따라 다른 원문을 물려주지 않게 한다.
  for (const group of pool.values()) {
    if (group.length < 2) continue;
    const byCode = new Map<string, Source>();
    for (const source of group) {
      const key = JSON.stringify(source.codes), first = byCode.get(key);
      if (!first) { byCode.set(key, source); continue; }
      source.uncertain = first.uncertain ??= new Set<string>();
      for (const k of fields) if (text(source.row[k]) !== text(first.row[k])) source.uncertain.add(k);
    }
    group.sort((a, b) => JSON.stringify(a.codes).localeCompare(JSON.stringify(b.codes)));
  }
  return (targets: Target[]) => {
    const groups = new Map<string, (Target & { codes: string[] })[]>();
    for (const target of targets) {
      const id = identity(target.row);
      if (!id || !pool.has(id.key)) continue;
      (groups.get(id.key) ?? groups.set(id.key, []).get(id.key)!).push({ ...target, codes: id.codes });
    }
    const conflicts = new Set<number>();
    for (const [key, group] of groups) assign(requests(pool.get(key)!, group), conflicts);
    return [...conflicts].sort((a, b) => a - b);
  };
}
