// 예전 프로그램 입력 파일(입력/법인세신고.csv·주주.csv·고정자산.csv)을 결산 답 칸으로 옮긴다.
// 파일은 이 브라우저에서만 읽고 답(이 브라우저 저장소)에만 넣는다. 저장소(코드)에는 회사 숫자를 두지 않는다.
import type { PriorReturn } from "./credits";

/** 따옴표를 아는 간단한 CSV 읽기. 맨 앞 BOM 은 뺀다. */
export function readCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  const t = text.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]!;
    if (q) {
      if (ch === '"' && t[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && t[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.some((c) => c.trim()));
  if (!head) return [];
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}

const n = (v: string | undefined) => {
  const t = (v ?? "").replace(/[,\s원]/g, "");
  return t !== "" && Number.isFinite(Number(t)) ? Number(t) : undefined;
};

/** 신고서 칸 이름 → 답 열쇠(pr_*). */
export const PRIOR_FIELDS: [keyof PriorReturn, string, string][] = [
  ["base", "과세표준", "과세표준"], ["bookPretax", "장부세전이익", "장부 세전이익(결산서)"], ["computed", "산출세액", "산출세액"],
  ["reduction", "특별감면", "중소기업 특별세액감면"], ["empCredit", "고용공제", "고용 세액공제(쓴 것)"], ["carry", "공제이월", "다음 해로 넘긴 공제(공제 이월)"],
  ["nong", "농특세", "농어촌특별세"], ["total", "총부담세액", "총부담세액"], ["paid", "기납부세액", "기납부세액(원천징수 등)"],
  ["local", "지방소득세", "지방소득세"], ["carDep", "승용차상각비", "승용차 감가상각비"], ["carOver", "승용차상각초과", "승용차 감가상각 한도 초과(누계)"],
];

/**
 * 법인세신고.csv → 답. year = 결산할 해. (year−1) 해의 '확정' 줄을 작년 신고서 칸(pr_*)으로, year 해 '중간예납' 줄의 실제납부를 pr_interim 으로.
 * 찾은 것이 없으면 빈 답과 까닭.
 */
export function corpTaxCsvAnswers(text: string, year: number): { answers: Record<string, number>; note: string } {
  const rows = readCsv(text);
  const fin = rows.find((r) => n(r["연도"]) === year - 1 && r["구분"] === "확정");
  const mid = rows.find((r) => n(r["연도"]) === year && r["구분"] === "중간예납");
  const out: Record<string, number> = {};
  if (fin) for (const [k, col] of PRIOR_FIELDS) { const v = n(fin[col]); if (v !== undefined) out[`pr_${k}`] = v; }
  if (mid) { const v = n(mid["실제납부"]) ?? n(mid["차감납부세액"]); if (v !== undefined) out.pr_interim = v; }
  const got = [fin ? `${year - 1}년 확정 신고` : "", mid ? `${year}년 중간예납` : ""].filter(Boolean);
  return { answers: out, note: got.length ? `${got.join("·")}를 넣었습니다.` : `${year - 1}년 '확정' 줄을 찾지 못했습니다.` };
}

/**
 * 주주.csv(이름,지분율,미성년자,회사급여,다른금융소득,그밖소득) → sh_N_* 답. 회사급여가 '예'면 어느 사원인지 이름으로 짐작하지 않고 고르게 비워 둔다.
 */
export function shareholderCsvAnswers(text: string): { answers: Record<string, string | number>; note: string } {
  const rows = readCsv(text).filter((r) => r["이름"]);
  const out: Record<string, string | number> = {};
  let pick = 0;
  rows.forEach((r, i) => {
    out[`sh_${i}_name`] = r["이름"]!;
    const share = n(r["지분율"]); if (share !== undefined) out[`sh_${i}_share`] = share <= 1 ? share * 100 : share;
    if (r["미성년자"]) out[`sh_${i}_minor`] = r["미성년자"] === "예" ? "예" : "아니오";
    if (r["회사급여"] === "아니오") out[`sh_${i}_wage`] = "받지 않음";
    else if (r["회사급여"] === "예") pick++;
    const fin = n(r["다른금융소득"]); if (fin !== undefined) out[`sh_${i}_fin`] = fin;
    const other = n(r["그밖소득"]); if (other !== undefined) out[`sh_${i}_other`] = other;
  });
  return { answers: out, note: `${rows.length}명을 넣었습니다.${pick ? ` 회사 급여를 받는 ${pick}명은 사원 목록에서 골라 주세요.` : ""}` };
}

/** 고정자산.csv(기준연도,자산,계정,취득일,취득가,상각률,…,당기상각) → 그해 감가상각비 합(depAnnual)과 차량운반구 몫(depCar). */
export function fixedAssetCsvAnswers(text: string, year: number): { answers: Record<string, number>; note: string } {
  const rows = readCsv(text).filter((r) => n(r["기준연도"]) === year);
  if (!rows.length) return { answers: {}, note: `${year}년 줄을 찾지 못했습니다.` };
  const sum = (xs: Record<string, string>[]) => xs.reduce((s, r) => s + (n(r["당기상각"]) ?? 0), 0);
  // 계정 칸은 위하고 고정자산관리대장의 계정 이름 그대로라 차량운반구 몫만 이 글자로 나눈다(장부 줄과 잇는 데는 쓰지 않음).
  const car = rows.filter((r) => r["계정"] === "차량운반구");
  return { answers: { depAnnual: sum(rows), depCar: sum(car) }, note: `${year}년 자산 ${rows.length}개의 당기 상각비를 넣었습니다.` };
}

/** 답(pr_*) → 작년 신고서. 하나도 없으면 null. */
export function priorFrom(a: Record<string, unknown>): PriorReturn | null {
  const out: PriorReturn = {};
  for (const [k] of PRIOR_FIELDS) { const v = a[`pr_${k}`]; if (typeof v === "number") out[k] = v; }
  return Object.keys(out).length ? out : null;
}
