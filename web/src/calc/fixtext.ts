// 「직접 정한 것」 한 건을 읽히는 글로: 대상과 정한 값. 자료 점검의 「직접 정한 것」 표와 「직접 정한 값 되돌리기」의 견줌 표가 함께 쓴다.
// 이름은 지금 자료에서 찾아 준다(look). 찾지 못하면 코드·번호로 적는다.
import { tradeKey } from "./keys";
import type { CheckFixes, FixKind } from "./fixes";
import { INVOICE_ANSWERS } from "./unbilled";
import { OLD_PAY_ANSWERS } from "./oldaccrual";
import { wonT } from "./money";
import { toIso as iso } from "./util";

/** 한 건씩 정하는 종류(확인함과 시스템이 끝낸 기록은 건수만 본다). */
export type OneFix = Exclude<FixKind, "seen" | "closed">;
export interface FixLook {
  /** 지급 요청 열쇠(pay:… 또는 …) → 인트라넷 번호. */
  payNo: (id: string) => string | undefined;
  project: (proNum: string) => string | undefined;
  code: (code: string) => string | undefined;
  trade: (code: string) => string | undefined;
  plan: (key: string) => string | undefined;
}

/** 아직 자료를 받지 못했을 때(이름 대신 코드·번호로 적는다). */
export const NO_LOOK: FixLook = { payNo: () => undefined, project: () => undefined, code: () => undefined, trade: () => undefined, plan: () => undefined };

const req = (id: string, look: FixLook) => { const no = look.payNo(id.startsWith("pay:") ? id : `pay:${id}`); return no ? `요청 ${no}번` : "지금 자료에 없는 요청"; };

export function fixTarget(kind: OneFix, key: string, look: FixLook): string {
  switch (kind) {
    case "trades": return key;
    case "projects": return `장부 [${key}]`;
    case "invoices": return `[${key}] ${look.code(key) ?? ""}`.trim();
    case "oldPays": return look.trade(tradeKey(key)) ?? `거래처 ${key}`;
    default: return req(key, look);
  }
}

export function fixValue<K extends OneFix>(kind: K, x: CheckFixes[K][string], look: FixLook): string {
  const v = x as never;
  switch (kind) {
    case "trades": { const t = v as CheckFixes["trades"][string]; return `${t.code} ${t.name}`.trim(); }
    case "projects": { const n = (v as CheckFixes["projects"][string]).proNum; return look.project(n) ?? `인트라넷 ${n}번`; }
    case "payDates": return iso((v as CheckFixes["payDates"][string]).date);
    case "planPairs": { const k = (v as CheckFixes["planPairs"][string]).key; return look.plan(k) ?? "지금 자금계획에 없는 줄"; }
    case "vouchers": { const k = (v as CheckFixes["vouchers"][string]).key; return `${iso(k.slice(0, 8))} 전표 ${k.slice(9)}`; }
    case "amounts": { const a = v as CheckFixes["amounts"][string]; return a.side === "ledger" ? `장부 금액 ${wonT(a.ledger)}` : `요청서 금액 ${wonT(a.request)}`; }
    case "invoices": return INVOICE_ANSWERS[(v as CheckFixes["invoices"][string]).answer];
    default: return OLD_PAY_ANSWERS[(v as CheckFixes["oldPays"][string]).answer];
  }
}
