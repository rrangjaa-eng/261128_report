// 인트라넷 지급 요청 한 건을 가리키는 열쇠(사용자 2026-12-17 「땜빵 말고 근원부터」).
// 목록의 「번호」는 요청이 지워지거나 고쳐지면 다시 매겨진다(2026-12-08 백업 대비 761건 중 42건이 다른 요청을 가리킴). 해 목록마다 1번부터이기도 하다.
// 그래서 요청은 quo_num(인트라넷 요청 고유번호, 요청서 주소의 quo_num)으로만 구분한다. 「번호」는 화면에 보이는 이름으로만 쓴다.
//   열쇠 = q<quo_num>. 여러 견적을 묶은 요청은 quo_num 이 「4836,4837」꼴이라 그대로 붙인다(그 글 전체가 하나의 고유번호).
//   quo_num 이 없는 줄(확장 0.4.2 이전 자료·시험 자료)만 n<번호>.
// 화면·저장에 쓰는 요청 id 는 pay:<열쇠>, 지급요청일 직접 입력(fixes.payDates)의 열쇠는 <열쇠>.
import { str } from "./str";
import { leadDate, normDate, type RawRow } from "./journal";
import type { CheckFixes } from "./fixes";
import { parseLooseAmount } from "./money";

/** 법인카드로 낸 지급요청(지급처 글자가 「법인카드…」). 카드 요청은 거래처 코드가 없어 이 글자로만 가린다(줄을 잇는 데는 쓰지 않음). 한 곳(중복 계산 묶음 12). */
export const isCardPay = (partner: unknown): boolean => /^법인카드/.test(str(partner));

/** 요청 열쇠 한 벌(화면·저장값·모을 때 겹친 줄 지우기 parts.ts paymentKey 모두): q<quo_num>, 없으면 n<번호>, 그것도 없으면 "". 저장된 값의 열쇠라 꼴을 바꾸지 않는다. */
export const payReqKey = (r: RawRow): string => (str(r.quo_num) ? `q${str(r.quo_num)}${str(r._quoSeq) ? `~${str(r._quoSeq)}` : ""}` : str(r.번호) ? `n${str(r.번호)}` : "");

// ── 같은 견적 번호(quo_num) 두 줄(사용자 카드 2026-12-23) ──
// 인트라넷에 요청 번호·승인 상태만 다르고 같은 quo_num 인 줄이 있다(2026-12-17 실제: 금요일 출금과 「계획에 없는 요청」에 한 번씩 나옴).
// 규칙: 금액·거래처·프로젝트(pro_num)·지급요청일이 모두 같으면 번호가 늦은 한 건만 센다.
//       하나라도 다르면 내용별로 한 건씩 세고(내용마다 q<quo_num>~h<내용 해시>, q<quo_num> 은 누구에게도 주지 않음) 「확인 필요」로 알린다.
//       q<quo_num> 을 한 줄에 주면 그 줄을 인트라넷에서 지웠을 때 남은 줄이 q<quo_num> 이 되어 지운 줄에 저장한 값(지급요청일·전표 짝)을 넘겨받는다(Codex 리뷰 2026-12-23).
//       내용 열쇠만 쓰면 줄이 늘거나 줄 때 저장한 값은 「대상 없음」으로 떨어져 드러날 뿐 다른 줄로 옮겨 붙지 않는다.
//       다른 줄의 열쇠를 번호로 붙이지 않는다: 목록 번호는 다시 매겨지므로 저장한 값(지급요청일·짝·체크)이 떨어지거나 다른 줄로 옮겨 붙는다(리뷰 2026-12-23).
//       h 는 묶은 견적(q5108,7)과 화면 id(pay_q5108_7)가 겹치지 않게.
const QUO_SAME: [string, (r: RawRow) => string][] = [
  ["금액", (r) => { const n = parseLooseAmount(r.금액); return n === null ? `?${str(r.금액)}` : String(n); }],
  ["거래처", (r) => str(r.파트너) || str(r["파트너(페이먼트)"])],
  ["프로젝트", (r) => str(r.pro_num)],
  ["지급요청일", (r) => normDate(r.지급요청일) ?? str(r.지급요청일)],
];
const sameSig = (r: RawRow) => QUO_SAME.map(([, f]) => f(r)).join("\u0001");
/** 짧은 내용 해시(FNV-1a 32비트, 36진수). 열쇠 꼬리로만 쓴다. */
export const hash36 = (s: string) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); };
const noNum = (r: RawRow) => Number(/(\d+)\s*$/.exec(str(r.번호))?.[1] ?? -1);
export interface QuoConflict { quo: string; nos: string[]; diff: string[] }
/** 같은 quo_num 줄 정리: 지급요청 줄을 계산에 넘기기 전 한 곳(calc/fromCaptures.ts)에서만 부른다. */
export function sameQuoRows(rows: RawRow[]): { rows: RawRow[]; merged: number; conflicts: QuoConflict[] } {
  const groups = new Map<string, RawRow[]>();
  for (const r of rows) { const q = str(r.quo_num); if (q) groups.set(q, [...(groups.get(q) ?? []), r]); }
  const drop = new Set<RawRow>(), seq = new Map<RawRow, string>(), conflicts: QuoConflict[] = [];
  const latest = (g: RawRow[]) => g.reduce((m, r) => (noNum(r) > noNum(m) ? r : m));
  for (const [quo, g] of groups) {
    if (g.length < 2) continue;
    // 내용이 같은 줄끼리 묶어 묶음마다 번호가 늦은 한 줄만 남긴다.
    const bySig = new Map<string, RawRow[]>();
    for (const r of g) bySig.set(sameSig(r), [...(bySig.get(sameSig(r)) ?? []), r]);
    const keep = [...bySig].map(([sig, rs]) => { const k = latest(rs); for (const r of rs) if (r !== k) drop.add(r); return { sig, k }; });
    if (keep.length < 2) continue;
    const late = latest(keep.map((x) => x.k));
    for (const { sig, k } of keep) seq.set(k, `h${hash36(sig)}`);
    const diff = QUO_SAME.filter(([, f]) => keep.some(({ k }) => f(k) !== f(late))).map(([n]) => n);
    conflicts.push({ quo, nos: g.map((r) => str(r.번호)), diff });
  }
  const out = rows.filter((r) => !drop.has(r)).map((r) => (seq.has(r) ? { ...r, _quoSeq: seq.get(r)! } : r));
  return { rows: out, merged: drop.size, conflicts };
}
/** 지급요청 목록 줄 ↔ 상세(intranet_payment_details) 열쇠: pro_num·quo_num(인트라넷 고유번호). 한 곳(중복 계산 묶음 12). */
export const payDetailKey = (r: RawRow): string => `${str(r.pro_num)}|${str(r.quo_num)}`;
/** 요청서에 적힌 지급일: 지급예정일, 없으면 지급요청일(YYYYMMDD). 비었거나 날짜로 못 읽으면 null. 지급 날을 읽는 곳은 여기 하나(중복 계산 묶음 7). */
export const payDue = (r: RawRow | undefined): string | null => (r ? normDate(r.지급예정일) ?? normDate(r.지급요청일) : null);
/** 지급 날 칸의 원문(못 읽을 때 화면·고칠 칸에 그대로 보임): 지급예정일, 없으면 지급요청일. */
export const payDueText = (r: RawRow): string => str(r.지급예정일) || str(r.지급요청일);
/** 요청서 등록일(인트라넷이 등록할 때 찍는 시각의 날짜, YYYYMMDD). 못 읽으면 null. */
export const payReg = (r: RawRow | undefined): string | null => (r ? leadDate(r.등록일) : null);
export const payIdOf = (r: RawRow) => `pay:${payReqKey(r)}`;
/** 화면·문구에 쓰는 요청 이름: 목록 번호(#12, 다른 해 목록이면 #2027-3). 번호를 모르면 고유 키. 열쇠로 쓰지 않는다. */
export const payLabel = (no: string | undefined, id: string): string => `#${no || id.replace(/^pay:/, "")}`;

// ── 예전(번호) 열쇠 옮기기 ──
// 이 고침 전에는 기본 목록(2026년, 새 인트라넷 첫 해)만 받았으므로 번호로 저장된 값은 모두 2026년 목록 번호다.
export const LEGACY_PAY_YEAR = "2026";
/** 2026년 목록의 번호 → 고유 열쇠(지금 받은 자료 기준). */
export function legacyPayIndex(rows: RawRow[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rows) {
    // 2026년이 기본 연도가 아니게 되면(2027년 1월부터) 2026년 줄 번호는 「2026-5」꼴로 보이므로 앞의 해를 떼고 견준다.
    const y = str(r.목록연도), k = payReqKey(r);
    const no = y === LEGACY_PAY_YEAR ? str(r.번호).replace(new RegExp(`^${LEGACY_PAY_YEAR}-`), "") : str(r.번호);
    if ((y === LEGACY_PAY_YEAR || !y) && /^\d+$/.test(no) && k.startsWith("q") && !(no in out)) out[no] = k;
  }
  return out;
}

const LEGACY_ID = /^pay:(\d+)$/;
/** 화면 id(rid: 글자·숫자 밖은 _)꼴 요청 id. 금요일 출금 체크(payouts/checks.ts add)·확인함 nodetail 이 쓴다. */
const ridOf = (key: string) => `pay_${key.replace(/[^\w가-힣-]/g, "_")}`;
/** 화면 id 목록(pay_12)을 새 열쇠(pay_q4836)로. 지금 목록에 없는 번호는 그대로. */
export function migrateRidList(ids: string[], idx: Record<string, string>): { ids: string[]; moved: number } {
  let moved = 0;
  const out = ids.map((id) => { const m = /^pay_(\d+)$/.exec(id), q = m ? idx[m[1]] : undefined; if (q) { moved++; return ridOf(q); } return id; });
  return { ids: moved ? [...new Set(out)] : ids, moved };
}
/** 예전(번호) 열쇠이면 그 번호, 아니면 undefined. 「직접 정한 것」 가운데 지급 요청에 붙는 종류만. */
export const legacyPayNo = (kind: keyof CheckFixes, k: string): string | undefined =>
  (kind === "payDates" ? (/^\d+$/.test(k) ? k : undefined) : kind === "planPairs" || kind === "vouchers" || kind === "amounts" ? LEGACY_ID.exec(k)?.[1] : undefined);
const LEGACY_SEEN = /^([a-z]+):pay([:_])(\d+)$/;
/** 예전 열쇠가 하나라도 남았는지(옮길 것이 없으면 저장하지 않게). */
export const hasLegacyPayKeys = (f: CheckFixes) =>
  Object.keys(f.payDates).some((k) => /^\d+$/.test(k)) || (["planPairs", "vouchers", "amounts"] as const).some((kind) => Object.keys(f[kind]).some((k) => LEGACY_ID.test(k))) || Object.keys(f.seen).some((k) => LEGACY_SEEN.test(k));

/** 직접 정한 것의 번호 열쇠를 고유 열쇠로 옮긴다. 지금 목록에 없는 번호는 그대로 둔다(left, 다음에 다시). 바뀐 게 없으면 같은 객체. */
export function migratePayFixes(f: CheckFixes, rows: RawRow[]): { fixes: CheckFixes; moved: number; left: string[] } {
  if (!hasLegacyPayKeys(f)) return { fixes: f, moved: 0, left: [] };
  const idx = legacyPayIndex(rows), left: string[] = [];
  let moved = 0;
  const move = <T>(kind: keyof CheckFixes, src: Record<string, T>, to: (k: string) => string | null | undefined): Record<string, T> => {
    const out: Record<string, T> = {};
    // 새 열쇠가 이미 있으면(옮긴 뒤 다시 정한 것) 새 것을 둔다.
    for (const [k, v] of Object.entries(src)) if (to(k) === undefined) out[k] = v;
    for (const [k, v] of Object.entries(src)) {
      const nk = to(k);
      if (nk === undefined) continue;
      if (nk === null) { left.push(`${kind} ${k}`); out[k] = v; continue; }
      moved++;
      if (!(nk in out)) out[nk] = v;
    }
    return out;
  };
  const byNo = (no: string) => idx[no] ?? null;
  const id = (k: string) => { const m = LEGACY_ID.exec(k); if (!m) return undefined; const q = byNo(m[1]); return q ? `pay:${q}` : null; };
  const fixes: CheckFixes = {
    ...f,
    payDates: move("payDates", f.payDates, (k) => (/^\d+$/.test(k) ? byNo(k) : undefined)),
    planPairs: move("planPairs", f.planPairs, id),
    vouchers: move("vouchers", f.vouchers, id),
    amounts: move("amounts", f.amounts, id),
    seen: move("seen", f.seen, (k) => { const m = LEGACY_SEEN.exec(k); if (!m) return undefined; const q = byNo(m[3]); return q ? `${m[1]}:${m[2] === "_" ? ridOf(q) : `pay:${q}`}` : null; }),
  };
  return { fixes, moved, left };
}
