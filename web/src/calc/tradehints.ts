// 지급 요청 거래처 연결 후보(제안 6): 인트라넷 지급 요청에는 거래처코드가 없어 본인이 점검에서 위하고 거래처코드를 골라 잇는다.
// 고르기 쉽게 「계좌가 같은」 거래처코드를 후보로만 보인다. 자동으로 잇지 않는다(본인이 고른 것만 저장, calc/fixes.ts).
// 후보 = 지급 요청 상세의 (은행, 계좌 끝 4자리)가 거래처 계좌(본인 버킷 accounts/accounts.json)의 (은행, 계좌번호 끝 4자리)와 같은 거래처코드.
// - 이름이 비슷하다는 이유로는 후보를 만들지 않는다(RULES 4: 이름으로 맞추지 않음).
// - 같은 은행인지는 이체 파일이 쓰는 은행 코드표(transfer/bank.ts bankCode)로만 정한다. 양쪽 다 코드표에 있고 코드가 다르면 후보가 아니다.
//   한쪽이라도 코드표로 알 수 없으면 끝 4자리만 같은 것이라 「은행 표기 다름」(bankSure=false)으로 따로 표시한다.
// - 같은 (은행, 끝 4자리) 계좌가 여러 거래처코드에 있으면 모두 후보로 내고 「여러 곳」(multi)으로 표시한다.
// - 요청 상세 줄은 지급 요청 목록 줄과 pro_num·quo_num(인트라넷 고유번호)으로만 잇는다. 그 목록 줄의 파트너 이름이 점검 줄의 열쇠다.
// 계좌번호 원문은 돌려주지 않는다(끝 4자리만).
import { payDetailKey } from "./payreq";
import type { RawRow } from "./journal";
import { tradeKey } from "./keys";
import { BANK_CODES, bankCode } from "../transfer/bank";
import { cnt } from "./money";

/** 거래처 계좌 한 줄(본인 버킷 계좌 목록의 줄과 같은 칸). number 는 원문이지만 여기서는 끝 4자리만 쓴다. */
export interface HintAccount { code: string; bank: string; number: string; name?: string; deleted?: boolean }

/** 후보 한 개: 거래처코드(code)와 이름, 일치한 계좌(은행·끝 4자리), 근거(그 이름의 요청 상세 of 건 중 matched 건, 요청 번호 refs). */
export interface TradeHint {
  code: string;
  name: string;
  /** 거래처 계좌 쪽 은행 표기. */
  bank: string;
  /** 요청 상세 쪽 은행 표기(일치한 것 중 첫 번째). */
  reqBank: string;
  last4: string;
  /** 은행 코드표로 같은 은행임을 확인했나. false 면 「은행 표기 다름」. */
  bankSure: boolean;
  /** 같은 (은행, 끝 4자리) 계좌가 다른 거래처코드에도 있음(「여러 곳」). */
  multi: boolean;
  /** 이 이름의 요청 상세 중 계좌(은행·끝 4자리)를 읽을 수 있는 건수. */
  of: number;
  /** 그중 이 계좌와 일치한 건수. */
  matched: number;
  /** 일치한 요청 번호(목록 줄의 번호, 없으면 pro_num/quo_num). */
  refs: string[];
}

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const last4Of = (v: unknown) => { const d = str(v).replace(/\D/g, ""); return d.length >= 4 ? d.slice(-4) : ""; };

/** 두 은행 표기가 같은 은행인가: "same"(코드표로 같음), "diff"(코드표로 다름), "unknown"(한쪽이라도 코드표에 없음). */
export function bankMatch(a: string, b: string): "same" | "diff" | "unknown" {
  const x = bankCode(a), y = bankCode(b);
  if (!x || !y) return "unknown";
  if (x !== y) return "diff";
  // 저축은행은 여러 곳이 코드 하나를 함께 쓴다: 이름까지 같아야 같은 은행이다.
  const name = (t: string) => t.replace(/\s/g, "").toUpperCase();
  return x === BANK_CODES.저축 && name(a) !== name(b) ? "unknown" : "same";
}

/**
 * details: 인트라넷 지급 요청 상세 줄(pro_num, quo_num, 은행, 번호끝4 …). payments: 지급 요청 목록 줄(번호, 파트너, pro_num, quo_num).
 * accounts: 거래처 계좌 목록. names: 거래처코드(tradeKey) → 이름(장부·자금계획). 없으면 계좌 목록의 이름.
 * 돌려주는 것: 인트라넷 거래처 이름(파트너, 적힌 그대로) → 후보(은행 확인된 것, 일치 건수 많은 것 먼저).
 */
export function tradeHints(details: RawRow[], payments: RawRow[], accounts: HintAccount[], names: Map<string, string> = new Map()): Map<string, TradeHint[]> {
  const out = new Map<string, TradeHint[]>();
  const accs = accounts.filter((a) => !a.deleted).map((a) => ({ code: tradeKey(a.code), bank: str(a.bank), last4: last4Of(a.number), name: str(a.name) })).filter((a) => a.code && a.last4);
  if (!accs.length) return out;
  // 목록 줄: pro_num|quo_num → (파트너, 번호)
  const listOf = new Map<string, { name: string; no: string }>();
  for (const r of payments) {
    const k = payDetailKey(r);
    if (str(r.pro_num) && str(r.quo_num) && str(r.파트너)) listOf.set(k, { name: str(r.파트너), no: str(r.번호) });
  }
  // 이름마다 요청 상세(같은 상세가 여러 번 들어와도 한 번만)
  const byName = new Map<string, Map<string, { bank: string; last4: string; ref: string }>>();
  for (const d of details) {
    const k = payDetailKey(d), l = listOf.get(k);
    const last4 = /^\d{4}$/.test(str(d.번호끝4)) ? str(d.번호끝4) : "";
    if (!l || !last4) continue;
    const m = byName.get(l.name) ?? byName.set(l.name, new Map()).get(l.name)!;
    m.set(k, { bank: str(d.은행), last4, ref: l.no ? `${l.no}번` : k.replace("|", "/") });
  }
  for (const [name, reqs] of byName) {
    const hits = new Map<string, TradeHint>();
    for (const q of reqs.values()) {
      const group = accs.map((a) => ({ a, m: a.last4 === q.last4 ? bankMatch(q.bank, a.bank) : "diff" as const })).filter((x) => x.m !== "diff");
      const codes = new Set(group.map((x) => x.a.code));
      for (const { a, m } of group) {
        const key = `${a.code}|${bankCode(a.bank) ?? a.bank}|${a.last4}|${m}`;
        let h = hits.get(key);
        if (!h) hits.set(key, h = { code: a.code, name: names.get(a.code) || a.name, bank: a.bank, reqBank: q.bank, last4: a.last4, bankSure: m === "same", multi: false, of: reqs.size, matched: 0, refs: [] });
        if (codes.size > 1) h.multi = true;
        if (!h.refs.includes(q.ref)) { h.refs.push(q.ref); h.matched++; }
      }
    }
    if (hits.size) out.set(name, [...hits.values()].sort((x, y) => Number(y.bankSure) - Number(x.bankSure) || y.matched - x.matched || x.code.localeCompare(y.code, "ko", { numeric: true })));
  }
  return out;
}

/** 후보 한 개를 한 줄 글로(계좌번호는 끝 4자리만). 점검 표 「후보(계좌 일치)」 칸과 고르기 창이 쓴다. */
export function hintText(h: TradeHint): string {
  return [`${h.name || "이름 모름"} (${h.code})`, `${h.bank || "은행 모름"} 끝 ${h.last4}`, `요청 상세 ${cnt(h.of)}건 중 ${cnt(h.matched)}건 일치`,
    h.multi ? "여러 곳" : "", h.bankSure ? "" : "은행 표기 다름"].filter(Boolean).join(" · ");
}
