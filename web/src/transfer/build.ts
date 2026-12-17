// 금요일 출금(자금계획 지급 줄) 중 본인이 체크한 것 → 신한 대량이체 파일 줄.
// 거래처코드(cd_trade ↔ 계좌 목록 거래처코드, tradeKey)로만 잇는다. 이름으로 맞추지 않는다.
// 못 넣는 줄은 짐작해 넣지 않고 이유와 함께 따로 돌려준다(돈이 엉뚱한 데로 가지 않게).
import { planFromParts } from "../calc/parts";
import { tradeKey } from "../calc/keys";
import { addDays as addDaysYmd } from "../calc/util";
import { thisWeekFriday } from "../calc/inflow";
import { planKey } from "../calc/fixes";
import type { RawRow } from "../calc/journal";
import type { AccountBook, AccountRow } from "./accounts";
import { bankCode, holderCharsOk, MAX_BYTES, nbytes } from "./bank";
import { cnt, wonT } from "../calc/money";

export interface TransferPick {
  /** 화면 체크 열쇠(자료 조각 + 줄 번호). */
  id: string;
  /** 금요일 출금 체크 열쇠(calc/fixes.ts planKey) — 본인 확인표와 같은 체크(payouts/checks.ts). */
  key: string;
  /** 같은 지급인지 알아보는 표 = 자금계획 줄 열쇠(planKey: 원전표, 없으면 예정일·거래처코드·금액·자금항목) + @금액, 같은 표가 또 있으면 #2…. 이체 기록에 남겨 두 번 보내는지 본다.
   *  금액을 붙이는 까닭: 한 원전표를 나눠 내면 두 줄의 원전표가 같다. 날짜만 옮긴 같은 금액은 같은 지급으로, 남은 몫(다른 금액)은 다른 지급으로 본다. */
  sig: string;
  /** 2026-12-17 전 꼴 표(예정일|거래처코드|금액|자금항목|순번). 그 전에 남은 이체 기록과 견줄 때만 쓴다(기록에 남기지 않음, 45일 뒤 2027-02-01부터 필요 없음). */
  oldSig?: string;
  date: string; tradeCode: string; tradeName: string; itemName: string; amount: number;
}


/** 자금계획 상세 조각들 → payDate(YYYYMMDD) 에 나갈 지급 줄. 조각 열쇠의 date(YYYYMM…)를 계획월로 쓴다. */
export function payoutsOn(parts: Record<string, { rows: RawRow[]; at?: string }>, payDate: string): { picks: TransferPick[]; unreadable: number } {
  const picks: TransferPick[] = [];
  const seen = new Map<string, number>(), oldSeen = new Map<string, number>();
  // 같은 줄이 다른 조각에 또 있으면 한 번만(두 번 이체하지 않게, calc/parts.ts).
  const { items, unreadable } = planFromParts(Object.entries(parts).map(([key, p]) => ({ key, at: p.at ?? "", rows: p.rows })));
  for (const p of items) {
    if (p.direction !== "out" || p.date !== payDate) continue;
    const key = planKey(p), base = `${key}@${p.amount}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    const old = [p.date, tradeKey(p.tradeCode), p.amount, p.itemCode].join("|"), m = (oldSeen.get(old) ?? 0) + 1;
    oldSeen.set(old, m);
    picks.push({ id: `${p.part}#${p.id.split("@")[0]}`, key, sig: n > 1 ? `${base}#${n}` : base, oldSig: `${old}|${m}`, date: p.date, tradeCode: p.tradeCode, tradeName: p.tradeName, itemName: p.itemName, amount: p.amount });
  }
  picks.sort((a, b) => a.tradeName.localeCompare(b.tradeName, "ko") || a.amount - b.amount);
  return { picks, unreadable };
}

export interface TransferLine {
  bank: string; bankName: string; number: string; holder: string; amount: number;
  tradeCode: string; tradeName: string; picks: TransferPick[];
  /** 거래처코드(tradeKey). 나눈 줄은 같은 key 가 여러 줄. */
  key: string;
  /** 쓴 계좌(저장된 계좌 id). */
  accountId?: string;
  /** 나눈 줄이면 [몇 번째, 몇 줄 중]. */
  part?: [number, number];
}
/** 못 넣은 까닭: noCode 자금계획에 거래처코드 없음 · noAccount 저장된 계좌 없음 · choose 계좌 여럿인데 기본 없음 · bad 계좌 칸 문제 · split 나눈 합계가 다름 · zero 금액 0 이하 */
export type BlockKind = "noCode" | "noAccount" | "choose" | "bad" | "split" | "zero";
export interface Blocked { tradeCode: string; tradeName: string; amount: number; reason: string; picks: TransferPick[]; kind: BlockKind; key: string; accountId?: string }

/** 거래처코드(tradeKey) → 계좌별 금액. 지급 화면에서 지급일마다 저장한다(splits.ts, 계좌번호 없이 id·금액만). */
export type Splits = Map<string, { id: string; amount: number }[]>;

/** 체크한 지급 → 파일 줄(거래처코드마다 한 줄로 합침, 나누면 계좌마다 한 줄)과 못 넣은 것. */
export function buildTransfer(picks: TransferPick[], book: AccountBook, splits: Splits = new Map()): { lines: TransferLine[]; blocked: Blocked[] } {
  const lines: TransferLine[] = [], blocked: Blocked[] = [];
  const groups = new Map<string, TransferPick[]>();
  for (const p of picks) {
    const k = tradeKey(p.tradeCode);
    if (!k) { blocked.push({ tradeCode: "", tradeName: p.tradeName, amount: p.amount, reason: "자금계획 행에 거래처코드가 없음", picks: [p], kind: "noCode", key: "" }); continue; }
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(p);
  }
  for (const [k, ps] of groups) {
    const amount = ps.reduce((s, p) => s + p.amount, 0);
    const head = { tradeCode: ps[0]!.tradeCode, tradeName: ps[0]!.tradeName, amount, picks: ps, key: k };
    const block = (kind: BlockKind, reason: string, accountId?: string) => blocked.push({ ...head, kind, reason, ...(accountId ? { accountId } : {}) });
    if (amount <= 0) { block("zero", "금액이 0 이하"); continue; }
    const accs = book.byCode.get(k) ?? [];
    if (!accs.length) { block("noAccount", `저장된 계좌 없음(거래처코드 ${head.tradeCode})`); continue; }
    const split = (splits.get(k) ?? []).filter((x) => x.amount !== 0);
    if (split.length) {
      const sum = split.reduce((s, x) => s + x.amount, 0);
      const use = split.map((x) => ({ x, a: accs.find((a) => a.id === x.id) }));
      const gone = use.find((u) => !u.a);
      if (gone) { block("split", "나누기에 사용한 계좌가 지워졌습니다. 다시 나눠 주세요"); continue; }
      if (split.some((x) => x.amount < 0 || !Number.isInteger(x.amount))) { block("split", "나눈 금액은 0보다 큰 원 단위로"); continue; }
      if (sum !== amount) { block("split", `나눈 합계 ${wonT(sum)}이 지급액과 ${wonT((amount - sum))} 다릅니다`); continue; }
      const why = use.map((u) => ({ u, why: accountProblem(u.a!, u.x.amount) })).find((v) => v.why);
      if (why) { block("bad", `${why.u.a!.holder || "계좌"}: ${why.why}`, why.u.a!.id); continue; }
      use.forEach((u, i) => lines.push({ ...head, amount: u.x.amount, bank: bankCode(u.a!.bank)!, bankName: u.a!.bank, number: digits(u.a!.number), holder: u.a!.holder, accountId: u.a!.id, part: [i + 1, use.length] }));
      continue;
    }
    const a = accs.find((x) => x.main) ?? (accs.length === 1 ? accs[0]! : null);
    if (!a) { block("choose", `계좌 ${cnt(accs.length)}개 — 기본 계좌를 고르거나 나눠 주세요`); continue; }
    const why = accountProblem(a, amount);
    if (why) { block("bad", why, a.id); continue; }
    lines.push({ ...head, bank: bankCode(a.bank)!, bankName: a.bank, number: digits(a.number), holder: a.holder, ...(a.id ? { accountId: a.id } : {}) });
  }
  lines.sort((a, b) => a.tradeName.localeCompare(b.tradeName, "ko") || (a.part?.[0] ?? 0) - (b.part?.[0] ?? 0));
  return { lines, blocked };
}

const digits = (t: string) => t.replace(/[\s-]/g, "");

export function accountProblem(a: AccountRow, amount: number): string | null {
  const n = digits(a.number);
  if (!bankCode(a.bank)) return `은행 코드 미확인(${a.bank || "빈칸"})`;
  if (a.holder && (!holderCharsOk(a.holder) || nbytes(a.holder) > MAX_BYTES.holder)) return "예금주 글자·길이 확인(한글 10자 이하)";
  if (!/^\d+$/.test(n) || n.length > MAX_BYTES.account) return "계좌번호 형식 확인(숫자 16자리 이하)";
  if (String(amount).length > MAX_BYTES.amount) return "금액 자릿수 초과";
  return null;
}

/** 파일 9칸. 예금주는 고객관리성명에만(옛 프로그램과 같음, 2026-12-01 사용자: 필수 아님 — 없으면 빈칸), 나머지 표시·메모 칸은 비운다. */
export const fileRows = (lines: TransferLine[]): string[][] =>
  lines.map((l) => [l.bank, l.number, l.holder, String(l.amount), "", "", "", "", ""]);

/** 화면 확인용 계좌 표시: 앞을 가리고 끝 4자리만. */
export const maskNumber = (n: string) => (n.length > 4 ? `…${n.slice(-4)}` : n);

/** 이번 금요일(오늘이 금요일이면 오늘). 공휴일이면 그 전 영업일, 그날이 지났으면 다음 주. today: YYYYMMDD. 자금 예상 출금 금요일과 같은 규칙(그날 포함). */
export const comingFriday = (today: string) => thisWeekFriday(addDaysYmd(today, -1));
