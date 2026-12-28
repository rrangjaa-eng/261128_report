// 「세금 납부」의 원천세 신고서 숫자: 원천징수이행상황신고서에 적는 근로·사업·기타 소득별 인원·총지급액·소득세·지방소득세.
// 자료: 위하고 인사 화면의 달별 합계(확장 0.9.6, 사원·소득자 이름과 번호는 받지 않음) + 장부 예수금(254).
// 사용자 결정(2026-12-01): 「신고서 내용을 채우기 위한 정도만」. 급여 점검·4대보험 계산에는 쓰지 않는다.
// 근로 소득세는 화면에서 받지 않는다(사원을 한 명씩 눌러야 하는 화면): 장부 예수금에서 사업·기타 몫을 뺀 값으로 보고 「어림」이라고 적는다.
import { sayHtml, say } from "../calc/how";
import { escapeHtmlValue as esc } from "../escape";
import { seoulDayOf, toIso, addMonths as addM } from "../calc/util";
import { termShow } from "../termShow";
import type { Captures } from "../localstore";
import { DIAG_PART, receivedAt, type Part } from "../profile";
import type { JournalLine } from "../calc/journal";
import { inGroup } from "../calc/accounts";
import { cnt, parseAmount, pct, pctT, withUnit, wonT } from "../calc/money";
import { tradeKey } from "../calc/keys";
import { personLocalRate, whtDueDate, withholdRates } from "./rules";

export interface WhtCell {
  /** 인원(달마다 센 사람 수의 합). 모르면 null. */
  people: number | null;
  /** 총지급액. 화면에서 그 칸을 못 찾으면 null. */
  pay: number | null;
  /** 소득세·지방소득세. 모르면 null. */
  tax: number | null; local: number | null;
  /** 어림(장부에서 빼서 구한 값)이면 true. */
  estimate?: boolean;
}
export interface WhtMonth { ym: string; wage: WhtCell; biz: WhtCell; other: WhtCell; bookTax: number | null; bookLocal: number | null }
export interface WhtHalf {
  label: string; from: string; to: string;
  /** 신고·납부 기한(반기 납부: 다음 반기 첫 달 10일, 쉬는 날이면 다음 영업일). */
  due: string;
  /** 장부일이 반기 끝보다 앞이면 그 날짜까지의 숫자. */
  partial: boolean;
  wage: WhtCell; biz: WhtCell; other: WhtCell;
  months: WhtMonth[];
}
export interface WhtFiling { period: string; kind: string; filed: number; book: number | null; state: "같음" | "다름" | "장부 줄 없음" }
export interface WhtForm {
  /** 인사 화면 자료마다 받은 때(없으면 null). */
  got: { label: string; at: string | null }[];
  halves: WhtHalf[];
  filings: WhtFiling[];
  /** 소득세·지방소득세 납부처를 장부로 나눴는지와 그 까닭. */
  split: { tax: string; local: string } | null; splitWhy: string;
  /** 화면 칸을 못 찾아 비워 둔 것(사람이 읽는 글). */
  unknown: string[];
  notes: string[];
}

/** 신고서가 보는 조각(장부일의 해와 그 앞 해). 그 밖의 해 조각은 견줄 장부가 없어 뺀다. */
const parts = (c: Captures, s: string, y: number): Part[] => Object.entries(c[s]?.parts ?? {}).filter(([k]) => { const p = /^year=(\d{4})$/.exec(k)?.[1]; return !p || +p === y || +p === y - 1; }).map(([, p]) => p);
/** 정상 자료로 받은 해(진단 조각·진단 줄만 있는 조각은 뺌). 조각의 해 = 기준연도 → 열쇠의 year= → 받은 날(서울). 코덱스 검토 M07. */
const yearsGot = (c: Captures, s: string): Set<string> => {
  const out = new Set<string>();
  for (const [k, p] of Object.entries(c[s]?.parts ?? {})) {
    if (k === DIAG_PART || (p.rows.length > 0 && p.rows.every((r) => r.진단))) continue;
    // 해: 기준연도 → 키의 year= → 행의 달(ym) → 받은 날. 받은 날은 1월에 작년 자료를 받으면 틀리므로 마지막에만 쓴다.
    const y = String(p.info?.기준연도 ?? "") || /year=(\d{4})/.exec(k)?.[1];
    const ys = y ? [y] : p.rows.length ? p.rows.map((r) => String(r.ym ?? "").slice(0, 4)) : [seoulDayOf(String(p.at ?? "")).slice(0, 4)];
    for (const v of ys) if (/^\d{4}$/.test(v)) out.add(v);
  }
  return out;
};
const num = (v: unknown) => parseAmount(v as string | number | null | undefined) ?? 0;


// 총지급액 칸 이름은 실제 수집으로 확인해야 한다(예전 프로그램은 소득세·지방소득세만 썼다). 후보 중 있는 것을 쓴다.
const PAY_KEYS = ["am_pay", "am_jigub", "am_jigup", "am_jigeup", "am_give", "am_total", "am_tot", "am_payment"];
const WAGE_PAY_KEYS = ["jigub", "jigup", "jigeup", "ji", "pay", "total", "tot"];

/**
 * payees: 「세금 납부」의 납부처 표(taxes.ts)에서 반기에 한 번 내는 납부처 코드와 이름.
 * lines: 작년 + 올해 분개장 줄(장부일까지).
 */
export function buildWhtForm(raw: Captures, lines: JournalLine[], asOf: string, payees: { code: string; name: string }[]): WhtForm {
  const [pr, bz, ot, fl] = ["wehago_payroll", "wehago_biz_income", "wehago_other_income", "wehago_wht_filings"].map((s) => parts(raw, s, +asOf.slice(0, 4))) as [Part[], Part[], Part[], Part[]];
  const got = [
    { label: "급여(월별급상여수당지급현황)", at: receivedAt(raw.wehago_payroll) || null }, { label: "사업소득조회", at: receivedAt(raw.wehago_biz_income) || null },
    { label: "기타소득조회", at: receivedAt(raw.wehago_other_income) || null }, { label: "원천세 신고 목록", at: receivedAt(raw.wehago_wht_filings) || null },
  ];
  const unknown: string[] = [], notes: string[] = [];

  // ── 화면 자료: 달마다 ──
  const wage = new Map<string, { people: number; pay: number | null }>();
  const prRows: Record<string, unknown>[] = pr.flatMap((p) => p.rows.filter((r) => !r.진단).map((r) => ({ ...r, ym: `${String(p.info?.기준연도 ?? p.at).slice(0, 4)}${String(r.월 ?? "")}` })));
  // 해·월에 따라 받은 칸이 바뀔 수 있다. 해당 월에서 찾지 못한 금액은 합산하지 않는다.
  const payment = (row: Record<string, unknown>, keys: string[], what: string) => {
    const key = keys.find((k) => k in row);
    const value = key ? parseAmount(row[key]) : null;
    if (value === null) {
      const fields = Object.keys(row).filter(k => !["월", "인원", "ym", "건수", "인원기준"].includes(k));
      unknown.push(`${row.ym} ${what} 총지급액 칸을 읽지 못했습니다(받은 칸: ${fields.join(", ") || "없음"}).`);
    }
    return value;
  };
  for (const r of prRows) wage.set(String(r.ym), { people: num(r.인원), pay: payment(r, WAGE_PAY_KEYS, "급여") });
  const income = (ps: Part[], what: string) => {
    const rows = ps.flatMap((p) => p.rows.filter((r) => !r.진단));
    const by = new Map<string, WhtCell>();
    for (const r of rows) {
      const n = parseAmount(r.인원);
      const people = r.인원기준 === "미확인" || r.인원기준 === "건수" || (n === 0 && num(r.건수) > 0) ? null : n;
      if (people === null) unknown.push(`${r.ym} ${what} 소득자 인원을 확인할 수 없어 월별·반기 인원을 비웠습니다. 지급명세서로 확인하세요.`);
      by.set(String(r.ym), { people, pay: payment(r, PAY_KEYS, what), tax: num(r.am_income), local: num(r.am_inhabit) });
    }
    return by;
  };
  const biz = income(bz, "사업소득"), other = income(ot, "기타소득");
  const bzY = yearsGot(raw, "wehago_biz_income"), otY = yearsGot(raw, "wehago_other_income");

  // ── 장부: 반기 납부처의 예수금(254) 대변을 달마다. 소득세 납부처와 지방소득세 납부처는 금액으로 나눈다(지방소득세 = 소득세 × 개인지방소득세 비율, 기준표). ──
  const codes = new Set(payees.map((p) => p.code));
  const credit = new Map<string, Map<string, number>>();   // 납부처 → 달 → 대변
  for (const l of lines) {
    const t = tradeKey(l.tradeCode);
    if (l.date > asOf || !inGroup(l.account, "withholding") || !codes.has(t) || !l.credit) continue;
    const m = credit.get(t) ?? credit.set(t, new Map()).get(t)!;
    m.set(l.date.slice(0, 6), (m.get(l.date.slice(0, 6)) ?? 0) + l.credit);
  }
  const tot = (c: string) => [...(credit.get(c)?.values() ?? [])].reduce((s, v) => s + v, 0);
  let split: WhtForm["split"] = null, splitWhy: string;
  const lr = personLocalRate(+asOf.slice(0, 4)), lrText = pctT(lr);
  const two = payees.filter((p) => tot(p.code) > 0).sort((a, b) => tot(b.code) - tot(a.code));
  if (two.length === 2 && Math.abs(tot(two[1]!.code) / tot(two[0]!.code) - lr) <= 0.01) {
    split = { tax: two[0]!.code, local: two[1]!.code };
    splitWhy = `반기 납부처 두 곳 중 「${two[1]!.name}」분의 원천징수액이 「${two[0]!.name}」분의 ${pct(tot(two[1]!.code) / tot(two[0]!.code), 1)}입니다. 지방소득세는 소득세의 ${lrText}이므로 소득세 납부처는 「${two[0]!.name}」, 지방소득세 납부처는 「${two[1]!.name}」로 보았습니다(이름이 아니라 금액으로 나눔).`;
  } else {
    splitWhy = two.length ? `반기 납부처 ${cnt(two.length)}곳의 금액 비율이 ${lrText}가 아니어서 소득세와 지방소득세를 나누지 못했습니다. 근로 소득세는 비워 둡니다.` : "반기에 한 번 내는 예수금 납부처가 장부에 없어 근로 소득세를 구하지 못했습니다.";
  }
  const book = (code: string | undefined, ym: string) => (code ? credit.get(code)?.get(ym) ?? 0 : null);

  // ── 반기: 장부일이 든 반기와 그 앞 반기 ──
  const half = (y: number, h: 1 | 2): WhtHalf => {
    const from = `${y}${h === 1 ? "01" : "07"}`, to = `${y}${h === 1 ? "06" : "12"}`, asM = asOf.slice(0, 6);
    const months: WhtMonth[] = [];
    for (let ym = from; ym <= to && ym <= asM; ym = addM(ym, 1)) {
      const b = biz.get(ym), o = other.get(ym), w = wage.get(ym);
      const bt = book(split?.tax, ym), bl = book(split?.local, ym);
      const hb = bzY.has(ym.slice(0, 4)), ho = otY.has(ym.slice(0, 4));
      const have = hb && ho;   // 그해 사업·기타를 모두 받았을 때만 근로 몫을 뺄 수 있다
      months.push({
        ym, bookTax: bt, bookLocal: bl,
        wage: { people: w?.people ?? null, pay: w?.pay ?? null, tax: bt !== null && have ? bt - (b?.tax ?? 0) - (o?.tax ?? 0) : null, local: bl !== null && have ? bl - (b?.local ?? 0) - (o?.local ?? 0) : null, estimate: true },
        biz: hb ? b ?? { people: 0, pay: 0, tax: 0, local: 0 } : { people: null, pay: null, tax: null, local: null },
        other: ho ? o ?? { people: 0, pay: 0, tax: 0, local: 0 } : { people: null, pay: null, tax: null, local: null },
      });
    }
    const sum = (f: (m: WhtMonth) => WhtCell, est?: boolean): WhtCell => {
      const s = (k: "people" | "pay" | "tax" | "local") => (months.length && months.every((m) => f(m)[k] !== null) ? months.reduce((n, m) => n + f(m)[k]!, 0) : null);
      return { people: s("people"), pay: s("pay"), tax: s("tax"), local: s("local"), ...(est ? { estimate: true } : {}) };
    };
    const dueYm = addM(to, 1);
    return { label: `${y}년 ${h === 1 ? "상" : "하"}반기(${h === 1 ? "1~6" : "7~12"}월)`, from, to, due: whtDueDate(dueYm), partial: asM <= to, wage: sum((m) => m.wage, true), biz: sum((m) => m.biz), other: sum((m) => m.other), months };
  };
  const y = +asOf.slice(0, 4), h: 1 | 2 = +asOf.slice(4, 6) <= 6 ? 1 : 2;
  const halves = [half(y, h), h === 2 ? half(y, 1) : half(y - 1, 2)].filter((x) => x.months.length);
  for (const x of halves) if ((x.wage.tax ?? 0) < 0 || (x.wage.local ?? 0) < 0) notes.push(`${x.label}: 화면의 사업·기타 소득세가 장부 예수금보다 많습니다. 사업·기타소득 전표의 원천세 행이 빠졌거나 납부처가 다르게 들어갔을 수 있습니다.`);

  // ── 지난 신고(위하고에 저장된 신고서 목록) ↔ 장부 ──
  const filings: WhtFiling[] = [];
  const seen = new Set<string>();
  for (const r of fl.flatMap((p) => p.rows)) {
    const a = String(r.ym_payfrom ?? "").replace(/\D/g, "").slice(0, 6), b = String(r.ym_payto ?? "").replace(/\D/g, "").slice(0, 6);
    if (a.length !== 6 || b.length !== 6 || seen.has(`${a}${b}`)) continue;
    seen.add(`${a}${b}`);
    const filed = num(r.am_incomrtntax);
    let bk: number | null = null;
    if (split) { bk = 0; for (const [ym, v] of credit.get(split.tax) ?? []) if (ym >= a && ym <= b) bk += v; }
    filings.push({ period: `${a.slice(0, 4)}-${a.slice(4)}~${b.slice(0, 4)}-${b.slice(4)}`, kind: String(r.mon_gu ?? r.singo_gu ?? "").trim(), filed, book: bk, state: bk === null || bk === 0 ? "장부 줄 없음" : Math.abs(bk - filed) <= 1000 ? "같음" : "다름" });
  }
  filings.sort((p, q) => q.period.localeCompare(p.period));
  return { got, halves, filings, split, splitWhy, unknown, notes };
}

// ── 화면 ──
const day = toIso;

/** 원천징수 용어(y 해 기준표 비율로 글을 만든다: 사업소득·기타소득 떼는 비율 = 소득세율 × (1 + 개인지방소득세 비율)). */
export const whtWords = (y: number): [string, string][] => [
  ["원천징수이행상황신고서", "회사가 급여·프리랜서 대금 등을 주면서 뗀 소득세를 소득 종류별로 적어 세무서에 내는 신고서. 반기 납부 회사는 1월 10일(7~12월분)·7월 10일(1~6월분)에 납부합니다."],
  ["인원·총지급액", "신고서에 소득 종류마다 적는 두 항목. 인원은 매월 지급받은 사람 수를 더한 것이고(같은 사람이 6개월 받으면 6), 총지급액은 세금을 떼기 전 금액입니다."],
  ["근로·사업·기타소득", `근로소득은 직원 급여·상여, 사업소득은 프리랜서(${pctT(withholdRates(y)[0] * (1 + personLocalRate(y)))}를 떼는 대금), 기타소득은 한 번뿐인 강연료·원고료 같은 것(보통 ${pctT(withholdRates(y)[1] * (1 + personLocalRate(y)))}를 뗌)입니다.`],
];
export const WHT_ASK = [
  "원천세 신고서의 인원·총지급액·소득세는 이 표를 초안으로 쓰고, 세무사가 급여대장·지급명세서로 마지막 확인을 합니다.",
];

export function renderWhtForm(f: WhtForm | null): string {
  if (!f) return "";
  const missing = f.got.filter((g) => !g.at);
  const cur = f.halves[0];
  const line = (name: string, c: WhtCell) => `<tr data-ft-row><td class="c-name">${esc(name)}${c.estimate && c.tax !== null ? ` <span class="tag">추정</span>` : ""}</td><td data-l="인원" class="n">${withUnit(c.people, "명")}</td><td data-l="총지급액" class="n">${wonT(c.pay)}</td><td data-l="소득세" class="n">${wonT(c.tax)}</td><td data-l="지방소득세" class="n">${wonT(c.local)}</td></tr>`;
  const tot = (h: WhtHalf, k: "tax" | "local") => ([h.wage, h.biz, h.other].every((c) => c[k] !== null) ? h.wage[k]! + h.biz[k]! + h.other[k]! : null);
  const table = (h: WhtHalf) => `<div class="ft-stack"><table><thead><tr><th>소득 종류</th><th class="n">인원</th><th class="n">총지급액</th><th class="n">소득세</th><th class="n">지방소득세</th></tr></thead><tbody>${line("근로소득(급여)", h.wage)}${line("사업소득(프리랜서)", h.biz)}${line("기타소득", h.other)}</tbody><tfoot><tr><td colspan="3">합계</td><td class="n">${wonT(tot(h, "tax"))}</td><td class="n">${wonT(tot(h, "local"))}</td></tr></tfoot></table></div>`;
  // 달별 내역: 소득마다 한 칸(소득세, 그 아래 인원·총지급액). 칸을 줄여 휴대폰에서도 읽히게.
  const cell = (c: WhtCell) => `${wonT(c.tax)}${c.people !== null || c.pay !== null ? `<div class="meta">${withUnit(c.people, "명")} · ${wonT(c.pay)}</div>` : ""}`;
  const monthRows = (h: WhtHalf) => h.months.map((m) => `<tr data-ft-row><td class="c-code">${esc(`${m.ym.slice(0, 4)}-${m.ym.slice(4)}`)}</td><td data-l="근로 소득세(추정)" class="n">${cell(m.wage)}</td><td data-l="사업 소득세" class="n">${cell(m.biz)}</td><td data-l="기타 소득세" class="n">${cell(m.other)}</td><td data-l="장부 예수금(소득세)" class="n">${wonT(m.bookTax)}</td></tr>`).join("");
  const monthTable = (h: WhtHalf) => `<details class="lines" data-key="wht-m-${h.from}"><summary>${esc(h.label)} 월별 내역</summary><p class="meta">금액 아래 작은 글씨는 그 달 인원과 총지급액입니다.</p><div class="ft-stack"><table class="wht-months"><thead><tr><th>달</th><th class="n">근로 소득세(추정)</th><th class="n">사업 소득세</th><th class="n">기타 소득세</th><th class="n">장부 예수금(소득세)</th></tr></thead><tbody>${monthRows(h)}</tbody></table></div></details>`;
  const none = missing.length === f.got.length;
  const head = !cur ? "" : none
    ? `인사 화면 자료를 아직 받지 않아 신고서 숫자를 채우지 못했습니다.`
    : tot(cur, "tax") !== null
      ? `${esc(cur.label)} 원천세 신고서에 적을 소득세는 ${cur.partial ? "지금까지 " : ""}<b>${wonT(tot(cur, "tax"))}</b>, 지방소득세는 <b>${wonT(tot(cur, "local"))}</b>입니다. ${esc(day(cur.due))}까지 신고하고 납부합니다.`
      : `${esc(cur.label)} 원천세 신고서 숫자 중 일부를 채우지 못했습니다(아래 사유).`;
  const todo: string[] = [];
  if (missing.length) todo.push(`받지 않은 자료: ${missing.map((g) => g.label).join(", ")}. 확장 0.9.6 이상으로 「지금 모으기」를 누르면 채워집니다. 사원·소득자 이름과 번호는 받지 않고 월별 합계만 받습니다.`);
  todo.push(...f.unknown, ...f.notes);
  for (const x of f.filings.filter((r) => r.state === "다름")) todo.push(`${x.period} 신고한 소득세 ${wonT(x.filed)}와 장부 예수금 ${wonT(x.book)}이 다릅니다. 급여·사업소득 전표의 원천세 행이 빠졌거나 금액이 다른지, 연말정산 환급·추가 납부가 신고서에 섞였는지 세무사에게 물어보세요.`);
  const fil = f.filings.length ? `<details class="lines" data-key="wht-filed"><summary>지난 신고 ${cnt(f.filings.length)}건과 장부 대조</summary><p class="meta">${sayHtml(`위하고에 저장된 신고서의 소득세와, 같은 기간 장부 예수금(소득세 납부처) 대변 합을 비교합니다. 1,000원 안이면 「같음」.`)}</p><div class="ft-stack"><table><thead><tr><th>기간</th><th>구분</th><th>상태</th><th class="n">신고한 소득세</th><th class="n">장부 예수금</th></tr></thead><tbody>${f.filings.map((x) => `<tr data-ft-row><td class="c-code">${esc(x.period)}</td><td data-l="구분">${esc(x.kind || "—")}</td><td data-l="상태"><span class="tag${x.state === "다름" ? " is-check" : ""}">${esc(termShow(x.state))}</span></td><td data-l="신고한 소득세" class="n">${wonT(x.filed)}</td><td data-l="장부 예수금" class="n">${wonT(x.book)}</td></tr>`).join("")}</tbody></table></div></details>` : "";
  return `<h3 id="c-wht">원천세 신고서에 적을 숫자</h3>
<p class="tax-head">${sayHtml(head)}</p>
<p class="meta">${sayHtml(`사업·기타소득은 위하고 인사 화면의 월별 합계 그대로입니다. 근로소득의 소득세는 추정입니다: 장부 예수금(254) 원천징수액에서 사업·기타소득분을 제외한 값. ${esc(f.splitWhy)}`)}</p>
${todo.length ? `<ul class="tax-advice">${todo.map((t) => `<li><span class="tag is-check">확인</span> ${say(t)}</li>`).join("")}</ul>` : ""}
${none ? "" : f.halves.map((h, i) => (i === 0 ? `<h4>${esc(h.label)}${h.partial ? " · 장부일까지" : ""}</h4>${table(h)}${monthTable(h)}` : `<details class="lines" data-key="wht-h-${h.from}"><summary>${esc(h.label)} 보기(${esc(day(h.due))} 신고분)</summary>${table(h)}${monthTable(h)}</details>`)).join("")}
${fil}
<p class="meta">받은 때: ${none ? "아직 없음" : say(f.got.map((g) => `${g.label} ${g.at ? seoulDayOf(g.at) : "없음"}`).join(" · "))}</p>`;
}
