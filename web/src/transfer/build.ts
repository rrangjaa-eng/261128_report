// 금요일 출금(자금계획 지급 줄) 중 본인이 체크한 것 → 신한 대량이체 파일 줄.
// 거래처코드(cd_trade ↔ 계좌 목록 거래처코드, tradeKey)로만 잇는다. 이름으로 맞추지 않는다.
// 못 넣는 줄은 짐작해 넣지 않고 이유와 함께 따로 돌려준다(돈이 엉뚱한 데로 가지 않게).
import { planFromParts } from "../calc/parts";
import { tradeKey } from "../calc/keys";
import { planKey } from "../calc/fixes";
import type { RawRow } from "../calc/journal";
import type { AccountBook, AccountRow } from "./accounts";
import { bankCode, holderCharsOk, MAX_BYTES, nbytes } from "./bank";

export interface TransferPick {
  /** 화면 체크 열쇠(자료 조각 + 줄 번호). */
  id: string;
  /** 금요일 출금 체크 열쇠(calc/fixes.ts planKey) — 본인 확인표와 같은 체크(payouts/checks.ts). */
  key: string;
  /** 같은 지급인지 알아보는 표(예정일·거래처코드·금액·자금항목). 이체 기록에 남겨 두 번 보내는지 본다. */
  sig: string;
  date: string; tradeCode: string; tradeName: string; itemName: string; amount: number;
}


/** 자금계획 상세 조각들 → payDate(YYYYMMDD) 에 나갈 지급 줄. 조각 열쇠의 date(YYYYMM…)를 계획월로 쓴다. */
export function payoutsOn(parts: Record<string, { rows: RawRow[]; at?: string }>, payDate: string): { picks: TransferPick[]; unreadable: number } {
  const picks: TransferPick[] = [];
  const seen = new Map<string, number>();
  // 같은 줄이 다른 조각에 또 있으면 한 번만(두 번 이체하지 않게, calc/parts.ts).
  const { items, unreadable } = planFromParts(Object.entries(parts).map(([key, p]) => ({ key, at: p.at ?? "", rows: p.rows })));
  for (const p of items) {
    if (p.direction !== "out" || p.date !== payDate) continue;
    const base = [p.date, tradeKey(p.tradeCode), p.amount, p.itemCode].join("|");
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    picks.push({ id: `${p.part}#${p.id.split("@")[0]}`, key: planKey(p), sig: `${base}|${n}`, date: p.date, tradeCode: p.tradeCode, tradeName: p.tradeName, itemName: p.itemName, amount: p.amount });
  }
  picks.sort((a, b) => a.tradeName.localeCompare(b.tradeName, "ko") || a.amount - b.amount);
  return { picks, unreadable };
}

export interface TransferLine {
  bank: string; bankName: string; number: string; holder: string; amount: number;
  tradeCode: string; tradeName: string; picks: TransferPick[];
}
export interface Blocked { tradeCode: string; tradeName: string; amount: number; reason: string; picks: TransferPick[] }

/** 체크한 지급 → 파일 줄(거래처코드마다 한 줄로 합침)과 못 넣은 것. */
export function buildTransfer(picks: TransferPick[], book: AccountBook): { lines: TransferLine[]; blocked: Blocked[] } {
  const lines: TransferLine[] = [], blocked: Blocked[] = [];
  const groups = new Map<string, TransferPick[]>();
  for (const p of picks) {
    const k = tradeKey(p.tradeCode);
    if (!k) { blocked.push({ tradeCode: "", tradeName: p.tradeName, amount: p.amount, reason: "자금계획 줄에 거래처코드가 없음", picks: [p] }); continue; }
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(p);
  }
  for (const [k, ps] of groups) {
    const amount = ps.reduce((s, p) => s + p.amount, 0);
    const head = { tradeCode: ps[0]!.tradeCode, tradeName: ps[0]!.tradeName, amount, picks: ps };
    const block = (reason: string) => blocked.push({ ...head, reason });
    if (amount <= 0) { block("금액이 0 이하"); continue; }
    const accs = book.byCode.get(k) ?? [];
    if (!accs.length) { block(`계좌 목록에 거래처코드 ${head.tradeCode} 없음`); continue; }
    if (accs.length > 1) { block(`계좌 ${accs.length}개(${accs.map((a) => a.holder).join(", ")}) — 은행 화면에서 나눠 넣으세요`); continue; }
    const why = accountProblem(accs[0]!, amount);
    if (why) { block(why); continue; }
    const a = accs[0]!;
    lines.push({ ...head, bank: bankCode(a.bank)!, bankName: a.bank, number: digits(a.number), holder: a.holder });
  }
  lines.sort((a, b) => a.tradeName.localeCompare(b.tradeName, "ko"));
  return { lines, blocked };
}

const digits = (t: string) => t.replace(/[\s-]/g, "");

function accountProblem(a: AccountRow, amount: number): string | null {
  const n = digits(a.number);
  if (!a.holder) return "예금주 없음";
  if (!bankCode(a.bank)) return `은행 코드를 모름(${a.bank || "빈칸"})`;
  if (!holderCharsOk(a.holder) || nbytes(a.holder) > MAX_BYTES.holder) return "예금주 글자·길이 확인(한글 10자 이하)";
  if (!/^\d+$/.test(n) || n.length > MAX_BYTES.account) return "계좌번호 형식 확인(숫자 16자리 이하)";
  if (String(amount).length > MAX_BYTES.amount) return "금액 자릿수 초과";
  return null;
}

/** 파일 9칸. 예금주는 고객관리성명에만(옛 프로그램과 같음), 나머지 표시·메모 칸은 비운다. */
export const fileRows = (lines: TransferLine[]): string[][] =>
  lines.map((l) => [l.bank, l.number, l.holder, String(l.amount), "", "", "", "", ""]);

/** 화면 확인용 계좌 표시: 앞을 가리고 끝 4자리만. */
export const maskNumber = (n: string) => (n.length > 4 ? `…${n.slice(-4)}` : n);

/** 이번 금요일(오늘이 금요일이면 오늘). today: YYYYMMDD. */
export function comingFriday(today: string): string {
  const d = new Date(Date.UTC(+today.slice(0, 4), +today.slice(4, 6) - 1, +today.slice(6, 8)));
  d.setUTCDate(d.getUTCDate() + ((5 - d.getUTCDay() + 7) % 7));
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}
