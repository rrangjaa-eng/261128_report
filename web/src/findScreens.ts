// 위 찾기 목록의 화면·서류 줄. 이름은 메뉴 표(shell.ts MENUS)와 서류 표(docs/sheet.ts DOC_LINES)에서 가져온다(2026-12-29).
// 여기에는 이름이 그대로면 헷갈리는 것의 풀이와 비슷한 말만 적는다. 새 메뉴는 MENUS 에 더하면 찾기에도 나온다.
import { DOC_LINES } from "./docs/sheet";
import { type FindItem, MENUS } from "./shell";

/** 주소 → 찾기에 보일 이름(메뉴의 부분 이름만으로는 무엇인지 모르는 것). */
const TITLE: Record<string, string> = {
  "today": "현황 · 주간 보고 확인", "today/month": "현황 · 월간 보고 확인", "reports/list": "보고서 목록", "money/cash": "자금 · 주별 예상", "results/proj": "프로젝트 수익률", "data/sources": "자료 수집",
};
/** 주소 → 화면 이름에 없는 비슷한 말. */
const MORE: Record<string, string> = {
  "money/cash": "통장 잔액 계좌 4주 자금 예상", "money/in": "미수 매출채권 받을 금액 연체", "money/req": "지급요청 출금 예정 결재", "money/pay": "이체 계좌 은행", "money/pchg": "자금계획 바뀐 일정",
  "results/clients": "미수 매출채권 미지급금 거래처별", "results/pl": "인쇄 손익계산서 이익", "results/cost": "인쇄 판관비 계정", "results/proj": "이익 원가 견적 실행가", "closing": "인쇄 법인세 부가세 세금 배당 신용평가", "watch": "인쇄 주의 비용 늘어난",
  "report": "인쇄 결재", "mgmt": "인쇄 근거", "data/sources": "수집 위하고 인트라넷 확장", "data/checks": "맞춰 보기 불일치", "data/upload": "올리기 되돌리기 복원", "log": "일지 인쇄",
};
/** 메뉴의 부분 단추로 없는 화면. */
const EXTRA: readonly [title: string, hash: string, sub: string, more?: string][] = [
  ["그 밖의 할 일", "#today/todo", "현황"], ["대표 주간 보고", "#report/week", "보고서 › 대표 보고", "인쇄 제출"], ["대표 월간 보고", "#report/month", "보고서 › 대표 보고", "인쇄 제출"], ["대표 연간 보고", "#report/year", "보고서 › 대표 보고", "인쇄 제출"],
  ["업무 보고", "#log/report", "업무일지", "인쇄 주간 월간 연간"],
];

export function screenItems(): FindItem[] {
  const one = (go: string, name: string, menu: string): FindItem => ({ kind: "화면", title: TITLE[go] ?? name, hash: `#${go}`, ...(menu ? { sub: menu } : {}), more: `${menu} ${name} ${MORE[go] ?? ""}` });
  return [
    ...MENUS.flatMap((m) => (m.parts.length ? m.parts.map((p) => one(p.go, p.name, m.name)) : [one(m.go, m.name, "")])),
    ...EXTRA.map(([title, hash, sub, more]) => ({ kind: "화면", title, hash, sub, more: more ?? "" })),
    ...DOC_LINES.map((d) => ({ kind: "서류", title: d.name, hash: "#data/docs", sub: "자료 › 서류", more: d.use })),
  ];
}
