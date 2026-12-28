// 프로젝트별 장부·인트라넷 이익 차이를 읽는 공통 부품: 차이 큰 순 목록(gapRows)과 묶음 머리 설명(gapNote).
// 현황 확인표(report/readiness.ts)·「확인할 것」 목록(today.ts 묶음)·보고 기록이 함께 쓴다. 숫자는 손익·프로젝트 화면이 쓰는 모델 그대로(새 계산 없음).
import { howRows, howTable } from "./calc/how";
import type { ProfitGapModel } from "./report/model";
import { cnt, eok, signedEok } from "./calc/money";
import { gapTotals } from "./calc/profitgap";

/** 끝낸 차이(시스템이 스스로 끝냈거나 본인이 확인함): 표에는 남고 확인할 것에서는 뺀다. */
export const gapDone = (gap: ProfitGapModel | null | undefined) => (gap?.rows ?? []).filter((r) => r.diff !== 0 && r.v?.state === "끝남").length;

/** 계산서나 팀장 승인을 기다리느라 아직 묻지 않는 차이(calc/profitgap.ts invoice-wait·lead-wait). */
export const gapWait = (gap: ProfitGapModel | null | undefined) => (gap?.rows ?? []).filter((r) => r.diff !== 0 && r.v?.state === "지켜보는 중").length;

/** 차이 큰 순. 끝낸 것과 기다리는 것은 뺀다(물어볼 것만. 판정이 없는 지난 보고는 전부). 가장 큰 까닭 = 그 프로젝트의 까닭 가운데 금액이 가장 큰 것. */
export function gapRows(gap: ProfitGapModel | null | undefined) {
  return [...(gap?.rows ?? [])].filter((r) => r.diff !== 0 && (!r.v || r.v.state === "물어볼 것")).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || (a.code < b.code ? -1 : 1))
    .map((r) => ({ id: r.id, code: r.code, name: r.name, iProfit: r.iProfit, bProfit: r.bProfit, diff: r.diff, parts: r.parts, billed: r.billed, v: r.v, sig: r.sig, why: [...r.parts].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))[0]?.name ?? "" }));
}

/** 프로젝트 차이 묶음 머리 설명: 견준 프로젝트 전체 합계와 금액 큰 사유 두 개(예전 요약 표 아래 줄). invoicedOnly = 계산서 미발행 묶음에만 둔 프로젝트 수. held = 기대는 자료가 판단 보류. */
export function gapNote(gap: ProfitGapModel | null | undefined, invoicedOnly = 0, held = false): string {
  if (held) return "자료가 오래됐거나 일부만 와서 판단 보류 중입니다. 자료를 다시 모으면 나옵니다.";
  if (!gap) return "분개장과 인트라넷 프로젝트 목록을 수집하면 나옵니다.";
  const all = gap.rows ?? [], n = gapRows(gap).length, k = gapDone(gap), w = gapWait(gap);
  const { iProfit: ip, bProfit: bp } = gapTotals(all);
  const causes = [...(gap.summary ?? [])].filter((c) => c.n > 0 && !c.key.startsWith("out_")).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)).slice(0, 2);
  const table = howTable(howRows(
    ["비교한 프로젝트", `${cnt(all.length)}개`, `그중 ${cnt(n)}개 다름`],
    k > 0 && ["확인이 끝난 프로젝트", `${cnt(k)}개`, "제외"],
    w > 0 && ["계산서나 팀장 승인을 기다리는 프로젝트", `${cnt(w)}개`, "제외"],
    ["인트라넷 이익", eok(ip)], ["장부 이익", eok(bp)],
    ["= 차이", signedEok(bp - ip), causes.length ? `큰 사유: ${causes.map((c) => `${c.name} ${signedEok(c.amount)}`).join(", ")}` : undefined],
    invoicedOnly > 0 && ["계산서 미발행", `${cnt(invoicedOnly)}개`, "그 묶음에 있음"]));
  // 프로젝트별 차이 표 전체(원인 칸까지)는 손익·프로젝트의 본인 확인표 그 줄로. 다른 프로젝트가 없으면 프로젝트 표로.
  return `${table}<a href="${n + k + w ? "#own/gap-rows" : "#results/proj"}">차이 표 전부</a>`;
}
