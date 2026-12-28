// 위하고 자금계획 줄 규칙 한 곳(중복 계산 묶음 7, 2026-12-17). 화면 계산(web/src/calc: keys.ts·cashflow.ts·planchanges.ts·plandir.ts·parts.ts)과
// 서버 자금계획 줄 기록(planlog.mjs)·확장이 같은 이 파일을 쓴다. 서버는 TS 를 못 읽고 실행 이미지엔 server/ 만 들어가므로 원천을 여기 둔다.
// 규칙:
//   · 조각 열쇠의 계획월: 열쇠의 date 칸 숫자 앞 6자리(YYYYMM), 아니면 없음.
//   · 예정일: 줄의 date 칸, 그것이 비었으면 계획월 + da_fplan(1~2자리 일), da_fplan 이 8자리면 그대로. 달력에 없는 날(2월 31일 등)은 못 읽음.
//   · 입금·지급: yn_inout 「입금」= 입금, 「지급」·「출금」= 지급, 그 밖은 모름(지급으로 짐작하지 않음).
//     상세 줄엔 yn_inout 이 없다(실제 2026-11-30 상세 142줄 모두) → 같은 달 목록의 같은 자금항목(cd_fitem) 값, 그 달 목록에 없으면 모든 달에서 그 코드 값이 하나뿐일 때만.
//   · 원전표 열쇠: 비고 rmk_fplan 「- 거래처코드10자리 - 원전표일자8자리+순번2자리 -」, 비고의 거래처코드가 그 줄 cd_trade 와 같고 날짜가 달력에 있을 때만.
import { normDate } from "./ymd.mjs";
import { isObj } from "./worklog.mjs";
import { parseAmount } from "./amount.mjs";
import { str } from "./str.mjs";

/** 거래처코드 비교용: 숫자 코드면 앞 0을 뗀다("0000000256" = "256"). 숫자 아닌 코드는 앞뒤 공백만 뗀 그대로. 비었거나 0뿐이면 "". */
export const tradeKey = (v) => {
  const s = str(v);   // 장부 줄마다 수십만 번 불려 정규식 대신 글자를 한 번만 본다
  let zeros = 0;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (c < 48 || c > 57) return s; if (c === 48 && zeros === i) zeros++; }
  return zeros ? s.slice(zeros) : s;
};

const ORIGIN = /-\s*(\d{10})\s*-\s*(\d{8})(\d{2})\s*-/;
/** 자금계획 비고 → 원전표(거래처코드 10자리·일자·순번). 못 믿으면 까닭. */
export function planOriginOf(rmk, cdTrade) {
  const s = str(rmk);
  if (!s) return { ok: false, reason: "비고 없음" };
  const m = ORIGIN.exec(s);
  if (!m) return { ok: false, reason: "원전표 모양 아님" };
  if (tradeKey(m[1]) !== tradeKey(cdTrade) || !tradeKey(cdTrade)) return { ok: false, reason: "비고 거래처코드가 줄과 다름" };
  const date = normDate(m[2]);
  if (!date) return { ok: false, reason: "원전표 날짜를 읽을 수 없음" };
  return { ok: true, code10: m[1], date, seq: m[3] };
}
/** 원전표 열쇠 "거래처코드(앞 0 뗌)-YYYYMMDDNN"(서버 자금계획 기록 planlog.json 꼴). 지난 기록과 견주는 열쇠라 꼴을 바꾸지 않는다. */
export function planOriginKey(rmk, cdTrade) {
  const o = planOriginOf(rmk, cdTrade);
  return o.ok ? `${tradeKey(cdTrade)}-${o.date}${o.seq}` : null;
}

/** 자금계획 조각 열쇠(…&date=YYYYMM…)의 계획월 YYYYMM. 없으면 undefined. */
export const planMonthOf = (partKey) => {
  const ym = (new URLSearchParams(partKey).get("date") ?? "").replace(/\D/g, "").slice(0, 6);
  return /^\d{6}$/.test(ym) ? ym : undefined;
};

/** 자금계획 줄의 예정일 YYYYMMDD. ym = 그 줄이 나온 조각의 계획월. 못 읽으면 null. */
export function planDue(r, ym) {
  const d = normDate(r.date);
  if (d || str(r.date)) return d;
  const f = str(r.da_fplan);
  if (/^\d{1,2}$/.test(f)) return ym ? normDate(ym + f.padStart(2, "0")) : null;
  return normDate(f);
}

/** yn_inout → "in"(입금)·"out"(지급·출금)·null(모름). */
export function planDirection(io) {
  const s = str(io);
  return s === "입금" ? "in" : s === "지급" || s === "출금" ? "out" : null;
}

/** 자금계획 목록 조각들 → (계획월, 자금항목 코드) → { io, name } | null. 같은 달 목록 먼저, 없으면 모든 달에서 그 코드 값이 하나뿐일 때만. */
/** 상세 줄의 자금항목 코드: 줄의 cd_fitem, 없으면 조각 열쇠(cd_fitem=…)의 것. */
export const planRowItem = (r, partKey) => str(r?.cd_fitem) || str(new URLSearchParams(String(partKey ?? "")).get("cd_fitem"));

export function planItemIndex(listParts) {
  const byMonth = new Map();
  const any = new Map();   // null = 달마다 달라 정할 수 없음
  for (const [key, p] of Object.entries(isObj(listParts) ? listParts : {})) {
    const ym = planMonthOf(key) ?? "";
    const m = byMonth.get(ym) ?? byMonth.set(ym, new Map()).get(ym);
    for (const r of Array.isArray(p?.rows) ? p.rows : []) {
      const code = str(r.cd_fitem), io = str(r.yn_inout);
      if (!code || !io) continue;
      const it = { io, name: str(r.nm_fitem) };
      m.set(code, it);
      const prev = any.get(code);
      any.set(code, prev === undefined || (prev && prev.io === io) ? (prev ?? it) : null);
    }
  }
  return (ym, code) => byMonth.get(ym ?? "")?.get(code) ?? any.get(code) ?? null;
}

/** 자금계획 줄 기록(planlog.mjs)에서 달마다 그 달 자금계획을 처음 다 받은 시각. 그때 이미 있던 줄은 언제 등록했는지 모른다.
 *  달을 적기 전의 기록(months 없음)은 그 달 줄이 처음 나온 때로 본다. months 가 있는데 없는 달은 아직 다 받지 못한 달. */
export function planMonthFirst(log) {
  if (log.months) return log.months;
  const first = {};
  for (const l of Object.values(log.lines)) for (const [at, d] of l.h) { const ym = d.slice(0, 6); if (!first[ym] || at < first[ym]) first[ym] = at; }
  return first;
}

/** 자금계획(목록 wehago_plan + 상세 wehago_plan_detail, 받은 자료·백업 extension 칸 꼴) → 줄 열쇠별 지금 줄과 받은 범위.
 *  같은 열쇠가 여러 조각에 있으면 늦게 받은 조각 것. 한 조각 안에 같은 열쇠가 또 있으면 #2, #3…. 0원 줄은 뺀다.
 *  months = 목록 조각이 있는 달(줄이 0이어도) → 그 달 목록의 자금항목(items)과 상세를 받은 자금항목(got). at = 조각을 받은 시각 중 가장 늦은 것. */
export function planLines(ext) {
  const list = isObj(ext?.wehago_plan?.parts) ? ext.wehago_plan.parts : {};
  const det = isObj(ext?.wehago_plan_detail?.parts) ? ext.wehago_plan_detail.parts : {};
  const itemOf = planItemIndex(list);
  const months = {};
  for (const [k, p] of Object.entries(list)) {
    const ym = planMonthOf(k);
    if (!ym) continue;
    const m = months[ym] ?? (months[ym] = { items: {}, got: {} });
    for (const r of Array.isArray(p?.rows) ? p.rows : []) if (str(r.cd_fitem)) m.items[str(r.cd_fitem)] = str(r.yn_inout);
  }
  const lines = {};
  let noKey = 0;
  const parts = Object.entries(det).sort((a, b) => String(b[1]?.at ?? "").localeCompare(String(a[1]?.at ?? "")));
  for (const [k, p] of parts) {
    const ym = planMonthOf(k), fi = str(new URLSearchParams(k).get("cd_fitem"));
    if (ym && fi && months[ym]) months[ym].got[fi] = true;
    const inPart = {};
    for (const r of Array.isArray(p?.rows) ? p.rows : []) {
      const base = planOriginKey(r.rmk_fplan, r.cd_trade), d = planDue(r, ym), a = parseAmount(r.mn_fplan);
      if (!base || !d || a === null) { noKey++; continue; }
      if (a === 0) continue;
      const n = (inPart[base] = (inPart[base] ?? 0) + 1);
      const key = n > 1 ? `${base}#${n}` : base;
      if (lines[key]) continue;   // 늦게 받은 조각이 먼저
      const f = planRowItem(r, k);
      lines[key] = { t: tradeKey(r.cd_trade), tn: str(r.nm_trade), f, io: str(r.yn_inout) || itemOf(ym, f)?.io || "", d, a };
    }
  }
  // 사이트를 여러 기기에서 쓰면 예전 자료를 가진 기기가 나중에 저장하기도 한다(실제 2026-12-01) → 저장 시각이 아니라 이 시각으로 줄 세운다.
  const ats = [...Object.values(list), ...Object.values(det)].map((p) => String(p?.at ?? "")).filter(Boolean).sort();
  return { months, lines, noKey, at: ats[ats.length - 1] ?? "" };
}
