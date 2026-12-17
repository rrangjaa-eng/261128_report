import { esc } from "../report/format";
import { wonT } from "../calc/money";
import { pairSteps, type TaxEstimate } from "./corptax";

/** 법인세 예상(결산·세금 2단계): 왼쪽 계산 표, 오른쪽 「선택한 항목」 풀이(디자인 개선 6단계, 2026-12-17 코덱스 04).
 *  세전이익 → 과세표준 → 산출세액 → 공제·감면 → 추가 납부세액은 한 계산 흐름이라 한 표로 둔다(사용자 2026-12-02 「한 페이지에」).
 *  줄마다 쉬운 풀이(steps.plain)와 계산식(steps.note)은 오른쪽 칸에만 — 표 칸에는 항목과 금액만. 격자·고른 줄 모양은 .md-cols 한 곳. */
export function estimateHtml(a: TaxEstimate, b: TaxEstimate, months: number, howRemain: string, sel = "payable") {
  const rows = pairSteps(a, b);
  const cur = rows.some((s) => s.key === sel) ? sel : "payable";
  const amt = (s?: { amount: number }) => (s ? wonT(s.amount, "모름") : "—");   // 그 계산에 없는 줄(익금불산입은 연말 추정에만)
  const row = (s: (typeof rows)[number]) => {
    const cls = `pick${s.label.startsWith("=") ? " sum" : ""}${s.key === cur ? " is-sel" : ""}`;
    return `<tr class="${cls}" data-step="${esc(s.key)}" tabindex="0"><td>${esc(s.label)}</td><td class="n">${amt(s.a)}</td><td class="n">${amt(s.b)}</td></tr>`;
  };
  const name = (l: string) => l.replace(/^[=+−±]\s*/, "");
  const help = (s: (typeof rows)[number]) => {
    const n = s.a?.note ?? "", t = s.b?.note ?? "";
    const how = [n && `지금까지: ${n}`, t && t !== n && `연말 추정: ${t}`].filter(Boolean) as string[];
    return `<div class="est-help" data-step="${esc(s.key)}"${s.key === cur ? "" : " hidden"}><h4>${esc(name(s.label))}</h4><p>${esc(s.plain)}</p>${how.map((x) => `<p class="meta">${esc(x)}</p>`).join("")}</div>`;
  };
  const head = `<thead><tr><th>계산 항목</th><th class="n">지금까지(1~${months}월)</th><th class="n">연말 추정</th></tr></thead>`;
  const used = `<h4>계산에 쓴 자료</h4><p class="meta">${esc(howRemain)} 결산 때 반영할 감가상각비·대손충당금도 반영했습니다. 감면·공제는 연말 추정에만 반영했습니다.</p>`;
  return `<div class="md-cols md-main est-cols"><div><table class="est">${head}<tbody>${rows.map(row).join("")}</tbody></table></div>
<aside class="est-side" aria-live="polite"><p class="meta">선택한 항목 · 표의 줄을 누르세요</p>${rows.map(help).join("")}${used}</aside></div>`;
}
