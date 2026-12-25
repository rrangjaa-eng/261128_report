// 대표 보고 8종 문서 정리(2026-12-01 승인 목업)의 규칙을 지킨다.
import { describe, expect, it } from "vitest";
import { makeSample } from "../mock/sample";
import { grid } from "./docs";
import { renderCeoMonth, renderCeoWeek, renderCeoYear } from "./views";
import { renderMgmtWeek } from "./mgmtDocs";

describe("문서 공통 양식", () => {
  it("금액 단위는 총괄 현황 제목 옆에 한 번만, 표마다 붙던 (금액: …)은 없음", () => {
    const m = makeSample();
    for (const h of [renderCeoWeek(m, { added: new Set() }), renderCeoMonth(m, { added: new Set() }), renderCeoYear(m, { added: new Set() })]) {
      expect(h.match(/금액 단위: 억·만 원/g)).toHaveLength(1);
      expect(h).not.toContain("(금액:");
    }
    const d = renderMgmtWeek(m, { added: new Set() }, { ceo: [], edits: [], missing: [] });
    expect(d.html).toContain("<th>금액 단위</th><td>원</td>");
    expect(d.html).not.toContain("(금액:");
  });
  it("총괄 현황: 상자 없이 1번 항목의 괘선 표 [구분 | 항목 | 금액 | 증감 | 내용], 결재 요청 줄은 음영", () => {
    const h = renderCeoWeek(makeSample(), { added: new Set() });
    expect(h).not.toContain("gist-box");
    expect(h).toContain("<h2>1. 총괄 현황");
    expect(h).toContain(`<th>구분</th><th>항목</th><th class="n">금액</th><th class="n">전주 대비</th><th>내용</th>`);
    expect(h).toContain(`<tr class="g1 tot"><th class="g">결재 요청</th>`);
  });
  it("4칸 이상 표는 휴대폰에서 줄마다 쌓도록 칸 이름을 붙이고, 마지막 금액 칸이 key", () => {
    const h = grid(["이름", "가|n", "나|n", "다"], [`<tr><td>A</td><td class="n">1</td><td class="n">2</td><td>x</td></tr>`]);
    expect(h).toContain(`class="grid stack"`);
    expect(h).toContain(`<td data-l="이름">A</td><td class="n" data-l="가">1</td><td class="n key" data-l="나">2</td><td data-l="다">x</td>`);
    // rowspan 뒤 줄은 오른쪽 끝에 맞춘다
    expect(grid(["구분", "항목", "금액|n"], [`<tr><td>B</td><td class="n">3</td></tr>`])).toContain(`<td data-l="항목">B</td><td class="n key" data-l="금액">3</td>`);
  });
  it("출금 표: 프로젝트 번호는 독립 칸, 합계 줄도 한 칸 넓힘", () => {
    const h = renderCeoWeek(makeSample(), { added: new Set() });
    expect(h).toContain("<th>거래처</th><th>번호</th><th>프로젝트</th><th>적요</th>");
    expect(h).toMatch(/<tr class="key-amt pay-total"><th colspan="4">출금 예정 계 \(\d+건\)<\/th>/);
    // 합계 줄은 표 맨 위(머리 바로 아래), 아래 합계(tfoot)는 없음(사용자 2026-12-02)
    expect(h).toMatch(/<th>적요<\/th><th class="n">금액<\/th><\/tr><\/thead><tbody><tr class="key-amt pay-total">/);
  });
});

describe("연간 보고", () => {
  const h = renderCeoYear(makeSample(), { added: new Set() });
  it("손익 실적 표는 한 해 칸만(이번 달 칸 없음)", () => {
    const at = h.indexOf("<h2>2. 손익 실적(결산 전)</h2>");
    expect(at).toBeGreaterThan(0);
    const head = h.slice(at, h.indexOf("영업이익률", at));
    expect(head).not.toMatch(/<th class="n">\d{1,2}월\*?<\/th>/);
  });
  it("월별 자금수지 표는 본문, 그림은 붙임 한 곳", () => {
    const y = makeSample().asOf.slice(0, 4);
    const at = h.indexOf(`<p class="annex-h">붙임 1</p>`), body = h.slice(0, at);
    expect(body).toContain(`${y}년(12월은 계획)`);
    expect(body).toContain("내년 상반기 계획");
    expect(body).not.toContain("<svg");
    expect(h.slice(at)).toContain(`<h2 class="annex-title">매출·자금 추이</h2>`);
  });
});

describe("주간 보고 제목에 기간(사용자 2026-12-02: 월간·연간과 같은 꼴)", () => {
  it("「2026년 12월 1주차 주간 자금 보고」: 그 주 목요일이 든 달의 몇째 주", async () => {
    const { makeSample } = await import("../mock/sample");
    const { renderCeoWeek, weekLabel } = await import("./docs");
    const m = makeSample();
    expect(renderCeoWeek(m, { added: new Set() })).toContain(`<h1 class="kdoc-title">${weekLabel(m.fourWeeks.weeks[0].from)} 주간 자금 보고</h1>`);
    expect(weekLabel("2026-11-30")).toBe("2026년 12월 1주차");   // 목요일 12.3
    expect(weekLabel("2026-11-23")).toBe("2026년 11월 4주차");   // 목요일 11.26
    expect(weekLabel("2026-12-28")).toBe("2026년 12월 5주차");   // 목요일 12.31
    expect(weekLabel("2027-01-01")).toBe("2026년 12월 5주차");   // 금요일이어도 그 주 목요일 기준
  });
});

describe("보고서에 상세 안내를 넣지 않음(사용자 2026-12-02)", () => {
  it("주간·월간·연간·팀장 보고에 「n항」 가리키기·「넣지 않음/넣으면」·「최소 보유현금 포함」·「자금계획은 ~까지만」·예상 붙임이 없음", async () => {
    const { renderTeam } = await import("./docs");
    const m = makeSample(), st = { added: new Set<string>() };
    for (const h of [renderCeoWeek(m, st), renderCeoMonth(m, st), renderCeoYear(m, st), renderTeam(m, m.teams[0]!.id)]) {
      const t = h.replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<[^>]+>/g, " ");   // 그림 범례(「예상까지 넣으면」)는 본문 그림이라 둔다
      expect(t).not.toMatch(/\d항[.)]|\(\d항\)|넣지 않음|넣으면|안 넣음|보유현금 [\d억만,\s]+원 포함|까지만 있어|매출채권 전체는|비용 전표가 아직|입금 예정일: 자금계획|계획 없음: /);
      expect(h).not.toContain("예상(추정) 금액</h2>");
    }
  });
});
