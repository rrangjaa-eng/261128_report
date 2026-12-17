// 지급 요청의 지급요청일 연도가 잘못 적힌 것을 같은 건의 등록일로 바로잡는다(사용자 2026-11-30: "연도를 잘못 작성한 거니까 수정").
// 인트라넷 원자료는 그대로 두고 계산에 쓰는 줄만 고친다. 원래 값과 근거를 줄에 함께 남겨 화면에 보인다.
// 규칙(모든 요청에 매번 같은 식으로):
//   · 근거는 같은 줄의 등록일(인트라넷이 요청서를 등록할 때 찍는 시각)뿐. 다른 줄·이름으로 짐작하지 않는다.
//   · 지급요청일 연도가 등록일 연도와 2년 이상 다르면: 월·일은 그대로, 연도만 등록일에 가장 가까운 해(등록 해의 앞·뒤 해 포함)로.
//   · 연도가 1년만 다르고 등록일보다 반년 넘게 앞선 날짜면 고치지 않고 '확인 필요'(작년 날짜일 수도 있어 자료로 정할 수 없음).
//   · 날짜로 읽을 수 없는 값(예: 2006.03.0d)도 '확인 필요'. 그 줄은 지급요청일이 없는 요청처럼 다룬다(지금까지와 같음).
import { normDate, type RawRow } from "./journal";
import { payReqKey } from "./payreq";

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const DAY = 86400000;
const utc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8));
const dot = (d: string) => `${d.slice(0, 4)}.${d.slice(4, 6)}.${d.slice(6, 8)}`;

export interface PayDateFix { /** 요청 열쇠(payreq.ts, quo_num) */ key: string; /** 화면에 보이는 목록 번호 */ no: string; field: string; raw: string; fixed: string | null; reg: string; why: string; /** 본인이 직접 넣은 날짜 */ user?: true }

/** 줄 하나의 날짜 칸을 본다. 고쳤으면 고친 줄과 기록, 정할 수 없으면 기록만, 멀쩡하면 fix 없음. byUser = 본인이 직접 넣은 지급요청일(YYYYMMDD). */
export function fixPaymentDate(row: RawRow, byUser?: string): { row: RawRow; fixes: PayDateFix[] } {
  const reg = normDate(str(row.등록일).slice(0, 10));
  const fixes: PayDateFix[] = [];
  let out = row;
  if (byUser && normDate(byUser)) {
    // 본인이 넣은 날짜가 가장 우선. 지급예정일 칸이 있으면 계산이 그 칸을 먼저 읽으므로 함께 맞춘다.
    const raw = str(row.지급예정일) || str(row.지급요청일);
    out = { ...row, 지급요청일: dot(byUser), ...(str(row.지급예정일) ? { 지급예정일: dot(byUser) } : {}) };
    return { row: out, fixes: [{ key: payReqKey(row), no: str(row.번호), field: "지급요청일", raw, fixed: dot(byUser), reg: reg ? dot(reg) : "", why: "직접 반영", user: true }] };
  }
  for (const field of ["지급예정일", "지급요청일"]) {
    const raw = str(row[field]);
    if (!raw) continue;
    const no = str(row.번호), key = payReqKey(row);
    const d = normDate(raw);
    if (!d) { fixes.push({ key, no, field, raw, fixed: null, reg: reg ? dot(reg) : "", why: "날짜로 읽을 수 없는 값" }); continue; }
    if (!reg) continue;   // 근거(등록일)가 없으면 건드리지 않는다
    const gap = Math.abs(+d.slice(0, 4) - +reg.slice(0, 4));
    if (gap >= 2) {
      const ry = +reg.slice(0, 4);
      const cands = [ry - 1, ry, ry + 1].map((y) => normDate(`${y}${d.slice(4)}`)).filter((x): x is string => !!x);
      cands.sort((a, b) => Math.abs(utc(a) - utc(reg)) - Math.abs(utc(b) - utc(reg)));
      if (!cands.length) { fixes.push({ key, no, field, raw, fixed: null, reg: dot(reg), why: "등록일 무렵 해에 없는 날짜(2월 29일 등)" }); continue; }
      out = { ...out, [field]: dot(cands[0]) };
      fixes.push({ key, no, field, raw, fixed: dot(cands[0]), reg: dot(reg), why: `연도가 등록일(${dot(reg)})과 ${gap}년 차이 → 월·일은 그대로, 등록일에 가장 가까운 해로` });
    } else if (utc(reg) - utc(d) > 183 * DAY) {
      fixes.push({ key, no, field, raw, fixed: null, reg: dot(reg), why: `등록일(${dot(reg)})보다 ${Math.round((utc(reg) - utc(d)) / DAY)}일 앞선 날짜(연도 오타인지 자료로 정할 수 없음)` });
    }
  }
  return { row: out, fixes };
}

/** byUser: 요청 열쇠(payReqKey) → 본인이 넣은 지급요청일. */
export function fixPaymentDates(rows: RawRow[], byUser: Record<string, { date: string }> = {}): { rows: RawRow[]; fixes: PayDateFix[] } {
  const fixes: PayDateFix[] = [];
  const out = rows.map((r) => { const f = fixPaymentDate(r, byUser[payReqKey(r)]?.date); fixes.push(...f.fixes); return f.row; });
  return { rows: out, fixes };
}
