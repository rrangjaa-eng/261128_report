// 자금 가정 바꿔 보기(제안 12, 사용자 2026-12-02 승인): 「입금이 늦어지면·덜 들어오면·출금이 더 생기면」 4주 잔액이 어떻게 되는지 본다.
// 이 화면에서만 계산한다. 장부·자금계획·대표 보고·저장된 값은 하나도 바꾸지 않는다(가정은 저장하지 않는다).
import type { ReportModel } from "./model";
import type { ViewState } from "./docs";
import { projection } from "./docs";
import { day, esc, md, won } from "./format";

export interface WhatIf {
  /** 입금 예정이 모두 며칠 늦어지나(0~60) */
  delayDays: number;
  /** 입금 예정 금액 중 몇 %가 들어오나(0~100) */
  inPct: number;
  /** 더 나가는 금액(원)과 그 날짜(YYYY-MM-DD, 4주 안) */
  extraOut: number; extraDate: string;
}
export const NO_WHATIF: WhatIf = { delayDays: 0, inPct: 100, extraOut: 0, extraDate: "" };
export const isNoWhatIf = (w: WhatIf) => !w.delayDays && w.inPct === 100 && !w.extraOut;

const DAY = 86_400_000;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(n) ? n : lo));

/** 입력 글자 → 가정(범위를 벗어나면 가장 가까운 값). */
export function readWhatIf(get: (name: string) => string | null, m: ReportModel): WhatIf {
  const num = (s: string | null) => Number(String(s ?? "").replace(/[^\d.-]/g, "")) || 0;
  const from = m.fourWeeks.weeks[0]?.from ?? m.asOf, to = m.fourWeeks.weeks.at(-1)?.to ?? m.asOf;
  const d = get("extraDate") ?? "";
  const pct = get("inPct");
  return {
    delayDays: Math.round(clamp(num(get("delayDays")), 0, 60)),
    inPct: pct === null || pct.trim() === "" ? 100 : clamp(num(pct), 0, 100),
    extraOut: Math.max(0, Math.round(num(get("extraOut")))),
    extraDate: /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= from && d <= to ? d : from,
  };
}

/** 가정을 입힌 모델 사본(4주 칸만 바꿈). moved: 4주 밖으로 밀려 이번 4주에 안 들어오는 입금. */
export function applyWhatIf(m: ReportModel, w: WhatIf): { model: ReportModel; moved: number; less: number } {
  const fw = m.fourWeeks;
  const end = fw.weeks.at(-1)?.to ?? m.asOf;
  const r = w.inPct / 100;
  let moved = 0, less = 0;
  const flows: ReportModel["fourWeeks"]["flows"] = [];
  for (const f of fw.flows) {
    if (f.out) flows.push({ date: f.date, in: 0, out: f.out });
    if (!f.in) continue;
    const amt = Math.round(f.in * r);
    less += f.in - amt;
    const d = addDays(f.date, w.delayDays);
    if (d > end) moved += amt; else flows.push({ date: d, in: amt, out: 0 });
  }
  if (w.extraOut) flows.push({ date: w.extraDate || (fw.weeks[0]?.from ?? m.asOf), in: 0, out: w.extraOut });
  // 예상 입금(자금계획에 없는 추정)도 같은 가정으로.
  const expected = fw.expected.flatMap((e) => {
    if (e.kind !== "들어옴") return [e];
    const amt = Math.round(e.amount * r);
    less += e.amount - amt;
    const d = addDays(e.date, w.delayDays);
    if (d > end) { moved += amt; return []; }
    return [{ ...e, date: d, amount: amt }];
  });
  return { model: { ...m, fourWeeks: { ...fw, flows, expected } }, moved, less };
}

const signed = (n: number) => (n === 0 ? "0" : `${n > 0 ? "+" : ""}${won(n)}`);

/** 결과 표: 지금 전망과 가정 전망을 주마다 나란히. */
export function whatIfResult(m: ReportModel, st: ViewState, w: WhatIf): string {
  if (isNoWhatIf(w)) return `<p class="meta">가정을 넣으면 지금 전망과 나란히 보입니다. 예: 입금이 14일 늦어지면, 입금 예정의 80%만 들어오면.</p>`;
  const base = projection(m, st);
  const x = applyWhatIf(m, w);
  const alt = projection(x.model, st);
  const hasExp = m.fourWeeks.expected.length > 0;
  const lowB = hasExp ? base.lowExp : base.low, lowA = hasExp ? alt.lowExp : alt.low;
  const endOf = (wk: (typeof base.weeks)[number]) => (hasExp ? wk.endExp : wk.end);
  const short = m.minCash ? lowA.balance - m.minCash : lowA.balance;
  const verdict = lowA.balance < 0
    ? `<b class="bad">이 가정이면 ${day(lowA.date)}에 잔액이 ${won(-lowA.balance)}원 모자랍니다.</b> 그 전에 입금 독촉·지급일 조정·차입 여부를 정해야 합니다.`
    : m.minCash && short < 0
      ? `<b class="warn">이 가정이면 ${day(lowA.date)}에 최소 보유현금보다 ${won(-short)}원 적어집니다.</b> 잔액이 바닥나지는 않습니다.`
      : `이 가정에서도 4주 동안 잔액이 ${m.minCash ? "최소 보유현금 위에" : "0원 위에"} 있습니다(가장 적은 날 ${day(lowA.date)} ${won(lowA.balance)}원).`;
  const rows = base.weeks.map((wk, i) => {
    const a = alt.weeks[i]!;
    return `<tr><td>${md(wk.from)}~${md(wk.to)}</td><td class="n">${won(endOf(wk))}</td><td class="n"><b>${won(endOf(a))}</b></td><td class="n">${signed(endOf(a) - endOf(wk))}</td></tr>`;
  }).join("");
  const parts = [
    w.delayDays ? `입금 예정일을 모두 ${w.delayDays}일 뒤로` : "",
    w.inPct !== 100 ? `입금 예정 금액의 ${w.inPct}%만` : "",
    w.extraOut ? `${md(w.extraDate)}에 ${won(w.extraOut)}원 더 출금` : "",
  ].filter(Boolean).join(", ");
  return `<p>${verdict}</p>
<table><thead><tr><th>주</th><th class="n">지금 전망 주말 잔액</th><th class="n">가정한 주말 잔액</th><th class="n">차이</th></tr></thead><tbody>${rows}</tbody>
<tfoot><tr><th>가장 적은 날</th><td class="n">${md(lowB.date)} ${won(lowB.balance)}</td><td class="n"><b>${md(lowA.date)} ${won(lowA.balance)}</b></td><td class="n">${signed(lowA.balance - lowB.balance)}</td></tr></tfoot></table>
<p class="meta">계산: 지금 4주 전망(자금계획${hasExp ? " + 예상 입출금" : ""}, 체크한 금요일 출금 포함)에서 ${esc(parts)} 바꿔 다시 더했습니다.${x.moved ? ` 4주 밖으로 밀려 이 기간에 안 들어오는 입금 ${won(x.moved)}원.` : ""}${x.less ? ` 덜 들어오는 것으로 본 금액 ${won(x.less)}원.` : ""} 출금 예정은 그대로 두었습니다. 이 화면에서만 보는 계산이며 장부·자금계획·대표 보고는 바뀌지 않고, 가정은 저장되지 않습니다.</p>`;
}

/** 가정 넣는 칸 + 결과 자리. 본인 확인표 「자금」 부분 맨 아래에 접어 둔다. */
export function whatIfBlock(m: ReportModel, st: ViewState, w: WhatIf, open: boolean): string {
  const from = m.fourWeeks.weeks[0]?.from ?? m.asOf, to = m.fourWeeks.weeks.at(-1)?.to ?? m.asOf;
  return `<details class="more no-print" id="r-o-whatif"${open ? " open" : ""}><summary>자금 가정 바꿔 보기 (입금이 늦어지거나 덜 들어오면 4주 잔액은?)</summary>
<form class="own-set" id="whatif">
<label for="wi-delay">입금이 모두</label><input id="wi-delay" name="delayDays" type="number" min="0" max="60" step="1" inputmode="numeric" value="${w.delayDays || ""}" placeholder="0"><span>일 늦어짐</span>
<label for="wi-pct">입금 예정의</label><input id="wi-pct" name="inPct" type="number" min="0" max="100" step="5" inputmode="numeric" value="${w.inPct === 100 ? "" : w.inPct}" placeholder="100"><span>%만 들어옴</span>
<label for="wi-out">출금이 더</label><input id="wi-out" name="extraOut" inputmode="numeric" autocomplete="off" value="${w.extraOut ? won(w.extraOut) : ""}" placeholder="0"><span>원</span>
<label for="wi-date">출금일</label><input id="wi-date" name="extraDate" type="date" min="${from}" max="${to}" value="${w.extraDate || from}">
<button type="reset" class="tool-btn">가정 지우기</button>
</form>
<div id="whatif-out" aria-live="polite">${whatIfResult(m, st, w)}</div>
</details>`;
}
