// 점검에서 본인이 직접 정한 것(사용자 2026-12-01: "점검이 있으면 내가 수정할 수도 있어야").
// 원자료(위하고·인트라넷)와 장부 값(금액·계정·전표)은 그대로 두고, 자료끼리 잇는 방법과 확인 표시만 따로 저장해 계산에 쓴다.
// 이름으로 짐작해 잇지 않는다. 여기 든 것은 본인이 화면에서 고른 것이고(closed 만 시스템이 적는다), 새로 모은 자료에도 매번 그대로 적용된다.
//   trades    인트라넷 지급 요청 거래처 이름(적힌 그대로) → 위하고 거래처코드(cd_trade). 인트라넷에 거래처 코드가 없어 열쇠는 이름.
//   projects  장부 프로젝트 코드 → 인트라넷 프로젝트(pro_num). 그 프로젝트의 행사명 [코드]를 장부 코드로 읽는다.
//   지급 요청 열쇠는 quo_num(요청 고유번호, payreq.ts): 요청 id = pay:q<quo_num>. 목록 「번호」는 다시 매겨져 쓰지 않는다(2026-12-17).
//   번호로 저장돼 있던 예전 값은 사이트가 한 번 옮겨 저장한다(payreq.ts migratePayFixes, ownPage movePayKeys).
//   payDates  지급 요청 열쇠(q<quo_num>) → 지급요청일(YYYYMMDD). 날짜를 자료로 정할 수 없던 요청.
//   planPairs 지급 요청(pay:q<quo_num>) → 자금계획 지급 줄(planKey). 후보가 여럿이던 요청.
//   vouchers  지급 요청(pay:q<quo_num>) → 출금 전표(YYYYMMDD-전표번호). 후보가 여럿이던 요청.
//   amounts   지급 요청(pay:q<quo_num>) → 「이 금액으로 확인함」: 요청서 금액과 장부(원장) 금액이 다를 때 본인이 어느 쪽을 맞다고 보는지(side)와 그때의 두 금액. 금액이 바뀌면 다시 점검에 나온다. 계산은 그대로.
//   invoices  프로젝트 코드 → 계산서 답(calc/unbilled.ts): 더 끊을 것 / 이 금액으로 끝났음. sig = 답할 때의 견적·장부 매출, 바뀌면 다시 묻는다. 「더 끊을 것」은 30일 뒤 다시 묻는다.
//   oldPays   거래처코드(tradeKey) → 작년부터 그대로인 미지급비용의 답(calc/oldaccrual.ts): 줄 금액 / 줄 금액 아님. sig = 답할 때의 묵은 금액, 바뀌면 다시 묻는다.
//   seen      확인함(문제 없음): 중복 의심 전표 묶음(dup:날짜:전표들)·장부에서 못 찾은 승인 끝난 요청(stale:pay:q<quo_num>),
//             그 밖에 점검 줄마다 「확인함」(사용자 2026-12-02 「점검을 했으면 처리를 바로」). sig = 확인할 때의 금액·날짜 등. 지금 값과 다르면 다시 점검에 나온다.
//   closed    시스템이 스스로 끝낸 프로젝트 차이(gap:코드) → 처음 끝낼 때의 금액. 뒤에 금액이 바뀐 것을 알아보려고 적는다. 본인이 정한 것이 아니다.
//             seen 과 칸을 나눈 까닭: 확인함을 되돌리거나 다른 기기 기록과 합칠 때 본인 결정과 서로 덮지 않게.
import type { RawRow } from "./journal";
import { tradeKey } from "./keys";
import type { OldPayAnswer } from "./oldaccrual";
import type { InvoiceAnswer } from "./unbilled";
import { josa } from "./str";
import { cnt } from "./money";
import { isObj } from "../../../server/worklog.mjs";

export const FIXES_KEY = "checkFixes";

export type CheckFixes = {
  trades: Record<string, { code: string; name: string; at: string }>;
  projects: Record<string, { proNum: string; at: string }>;
  payDates: Record<string, { date: string; at: string }>;
  planPairs: Record<string, { key: string; at: string }>;
  vouchers: Record<string, { key: string; at: string }>;
  amounts: Record<string, { side: "ledger" | "request"; request: number; ledger: number; at: string }>;
  invoices: Record<string, InvoiceAnswer>;
  oldPays: Record<string, OldPayAnswer>;
  seen: Record<string, { at: string; sig?: string }>;
  closed: Record<string, { at: string; sig: string }>;
};
export type FixKind = keyof CheckFixes;
export const FIX_KINDS: FixKind[] = ["trades", "projects", "payDates", "planPairs", "vouchers", "amounts", "invoices", "oldPays", "seen", "closed"];
/** 수정 종류 이름(name)과 고치기 단추 글자(act) 한 곳. 첫 화면 할 일·점검 단추·고르기 창·「직접 정한 것」 표·저장점 목록이 모두 이것을 쓴다
 *  (사용자 카드 2026-12-18 「첫 화면 할 일 이름으로」). seen 은 중복 의심 전표만이 아니라 점검 줄마다의 「확인함」 전부라 그 뜻의 이름. */
export const FIX_NAMES: Record<FixKind, { name: string; act: string }> = {
  trades: { name: "거래처 연결", act: "연결" },
  projects: { name: "프로젝트 연결", act: "연결" },
  payDates: { name: "지급요청일 입력", act: "날짜 입력" },
  planPairs: { name: "자금계획 대응 전표 선택", act: "대응 전표 선택" },
  vouchers: { name: "출금 대응 전표 선택", act: "대응 전표 선택" },
  amounts: { name: "금액 다른 지급 요청 확인", act: "금액 확인" },
  invoices: { name: "계산서 답", act: "답하기" },
  oldPays: { name: "묵은 미지급비용 답", act: "답하기" },
  seen: { name: "확인함(문제 없음)", act: "내용 보고 확인" },
  closed: { name: "시스템이 끝낸 기록", act: "다시 열기" },
};
export const isFixKind = (k: string): k is FixKind => (FIX_KINDS as string[]).includes(k);

export const emptyFixes = (): CheckFixes => ({ trades: {}, projects: {}, payDates: {}, planPairs: {}, vouchers: {}, amounts: {}, invoices: {}, oldPays: {}, seen: {}, closed: {} });

const s = (v: unknown) => (typeof v === "string" ? v : "");

/** 점검 이름·내용 글을 바꿔 열쇠가 달라진 확인함: 읽을 때 지금 열쇠·값으로 옮긴다(저장값 옮기기는 여기 한 곳).
 *  [예전 열쇠, 지금 열쇠, [예전 값 글자 → 지금 글자]]. 2026-12-05 화면 문구 업무 용어화. */
const SEEN_MOVES: [string, string, [string, string][]][] = [
  ["chk:잇는 키 · 거래처별초기이월 거래처 줄 → 거래처코드", "chk:잇는 키 · 거래처별초기이월 거래처 행 → 거래처코드", [["칸이 없음", "항목이 없음"]]],
];

/** 저장소·백업에서 읽은 값을 형태가 맞는 것만 남긴다(모르는 값은 버림). */
export function readFixes(v: unknown): CheckFixes {
  const out = emptyFixes();
  if (!isObj(v)) return out;
  const each = (k: FixKind, f: (key: string, x: Record<string, unknown>) => void) => { if (isObj(v[k])) for (const [key, x] of Object.entries(v[k] as Record<string, unknown>)) if (key && isObj(x)) f(key, x); };
  each("trades", (k, x) => { if (tradeKey(s(x.code))) out.trades[k] = { code: s(x.code), name: s(x.name), at: s(x.at) }; });
  each("projects", (k, x) => { if (s(x.proNum)) out.projects[k] = { proNum: s(x.proNum), at: s(x.at) }; });
  each("payDates", (k, x) => { if (/^\d{8}$/.test(s(x.date))) out.payDates[k] = { date: s(x.date), at: s(x.at) }; });
  each("planPairs", (k, x) => { if (s(x.key)) out.planPairs[k] = { key: s(x.key), at: s(x.at) }; });
  each("vouchers", (k, x) => { if (s(x.key)) out.vouchers[k] = { key: s(x.key), at: s(x.at) }; });
  each("amounts", (k, x) => { const side = x.side === "ledger" || x.side === "request" ? x.side : null; if (side && Number.isFinite(x.request) && Number.isFinite(x.ledger)) out.amounts[k] = { side, request: Number(x.request), ledger: Number(x.ledger), at: s(x.at) }; });
  each("invoices", (k, x) => { if ((x.answer === "more" || x.answer === "done") && s(x.sig) && Number.isFinite(Date.parse(s(x.at)))) out.invoices[k] = { answer: x.answer, sig: s(x.sig), at: s(x.at) }; });
  each("oldPays", (k, x) => { if ((x.answer === "pay" || x.answer === "not") && s(x.sig)) out.oldPays[k] = { answer: x.answer, sig: s(x.sig), at: s(x.at) }; });
  each("seen", (k, x) => { out.seen[k] = { at: s(x.at), ...(s(x.sig) ? { sig: s(x.sig) } : {}) }; });
  each("closed", (k, x) => { if (s(x.sig)) out.closed[k] = { at: s(x.at), sig: s(x.sig) }; });
  for (const [from, to, words] of SEEN_MOVES) {
    const x = out.seen[from];
    if (!x) continue;
    delete out.seen[from];
    if (out.seen[to]) continue;
    out.seen[to] = { at: x.at, ...(x.sig ? { sig: words.reduce((t, [a, b]) => t.split(a).join(b), x.sig) } : {}) };
  }
  return out;
}

/** 본인이 직접 정한 것의 수(시스템이 스스로 끝낸 기록은 빼고). */
export const fixCount = (f: CheckFixes) => FIX_KINDS.reduce((n, k) => n + (k === "closed" ? 0 : Object.keys(f[k]).length), 0);

/** 한 건을 넣거나(value) 지운(null) 새 묶음. */
export function setFix<K extends FixKind>(f: CheckFixes, kind: K, key: string, value: CheckFixes[K][string] | null): CheckFixes {
  const next = { ...f[kind] } as Record<string, unknown>;
  if (value === null) delete next[key]; else next[key] = value;
  return { ...f, [kind]: next };
}

/** 한 번에 저장한 것 한 건(value 가 null 이면 지운 것). */
export type FixSet = { [K in FixKind]: { kind: K; key: string; value: CheckFixes[K][string] | null } }[FixKind];
/** 방금 저장한 것(mine)을 그 앞(was)의 값으로 돌린다(알림의 「되돌리기」, 문제 분석 7-4). 그사이 다른 창이 다시 정한 것은 건드리지 않는다.
 *  내가 쓴 값인지는 적은 때(at)로 견준다: 저장 뒤 stampSeen 이 확인함에 금액을 덧붙인다. */
export function takeBack(f: CheckFixes, was: CheckFixes, mine: FixSet[]): CheckFixes {
  return mine.reduce((g, x) => (g[x.kind][x.key]?.at === x.value?.at ? setFix(g, x.kind, x.key, was[x.kind][x.key] ?? null) : g), f);
}
/** 저장한 뒤 한 줄로 알리는 말. title = 그 건의 이름(모르면 빈 글). */
export function fixSaid(list: FixSet[], title: (kind: FixKind, key: string) => string): string {
  const x = list[0]!, one = list.length === 1 ? title(x.kind, x.key) : "", t = one && `「${one}」`;
  if (x.kind === "seen" && x.value) return `${t ? `${t}${josa(one, "을", "를")}` : list.length > 1 ? `${cnt(list.length)}건을` : "이 건을"} 확인함으로 저장했습니다.`;
  const name = x.kind === "seen" ? "확인함" : FIX_NAMES[x.kind].name;
  return `${t ? `${t} ` : ""}${name}${josa(name, "을", "를")} ${x.value ? "저장했습니다" : "지웠습니다"}.`;
}

const CODE = /^\s*\[([^\]]+)\]\s*/;
/**
 * 프로젝트 잇기: 본인이 장부 코드에 지정한 인트라넷 프로젝트(pro_num)의 행사명 [코드]를 그 장부 코드로 읽게 한다(계산에 쓰는 사본만).
 * 원래 행사명은 '행사명원래'에 남긴다. 그 pro_num 이 목록에 없으면 아무것도 바꾸지 않는다(다음 수집에 다시 생기면 적용됨).
 */
export function applyProjectLinks(rows: RawRow[], links: CheckFixes["projects"]): RawRow[] {
  const byPro = new Map(Object.entries(links).map(([code, x]) => [x.proNum, code]));
  if (!byPro.size) return rows;
  return rows.map((r) => {
    const code = byPro.get(String(r.pro_num ?? "").trim());
    if (!code) return r;
    const name = String(r.행사명 ?? "");
    return { ...r, 행사명: `[${code}] ${name.replace(CODE, "")}`, 행사명원래: name };
  });
}

/** 자금계획 줄의 변하지 않는 열쇠: 원전표(비고의 거래처코드-전표일자순번), 없으면 예정일·거래처코드·금액·자금항목. */
export const planKey = (p: { ref?: string | null; date: string; tradeCode: string; amount: number; itemCode?: string }) =>
  p.ref ? `ref:${p.ref}` : `row:${p.date}:${tradeKey(p.tradeCode)}:${p.amount}:${p.itemCode ?? ""}`;

/** 2026-12-25 전에는 값(sig) 없이 저장한 종류: 중복 의심 전표·장부에서 못 찾은 승인 끝난 요청. 값이 없으면 예전에 확인한 것으로 인정하고, stampSeen 이 지금 금액을 적는다. */
const NO_SIG_BEFORE = /^(dup|stale):/;
/** 확인함으로 내린 건인지(판정은 여기 한 곳): 열쇠가 있고, 확인할 때의 값(sig)이 지금 값과 같을 때만(값이 바뀌면 다시 나온다). */
export const isSeen = (f: Pick<CheckFixes, "seen">, key: string, sig = "") => {
  const x = f.seen[key];
  return !!x && ((x.sig ?? "") === sig || (x.sig === undefined && NO_SIG_BEFORE.test(key)));
};
/** 시스템이 새로 끝낸 것(열쇠 → 그때 금액)을 적는다. 이미 적힌 열쇠는 고치지 않는다(처음 끝낸 금액과 견줘야 바뀐 것을 안다). */
export function stampSettled(f: CheckFixes, settled: Record<string, string>, at: string): CheckFixes {
  const add = Object.entries(settled).filter(([k]) => !f.closed[k]);
  return add.length ? { ...f, closed: { ...f.closed, ...Object.fromEntries(add.map(([k, sig]) => [k, { at, sig }])) } } : f;
}
/** 값 없이 저장된 예전 확인함에 지금 값을 적는다(now: 열쇠 → 지금 금액). 이미 값이 있는 것은 그대로. 바꿀 것이 없으면 받은 것을 그대로 돌려준다. */
export function stampSeen(f: CheckFixes, now: Record<string, string>): CheckFixes {
  const add = Object.entries(now).filter(([k, sig]) => sig && f.seen[k] && f.seen[k]!.sig === undefined);
  return add.length ? { ...f, seen: { ...f.seen, ...Object.fromEntries(add.map(([k, sig]) => [k, { ...f.seen[k]!, sig }])) } } : f;
}
