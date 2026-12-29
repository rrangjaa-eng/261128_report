// 확장 창(문제 분석 8-14·8-15): 줄 수만 보여 언제 받은 것인지, 마지막에 못 받았는지 알 수 없었다.
import { describe, expect, it } from "vitest";
import { listRows, missed } from "../src/popupview.js";
import html from "../popup.html?raw";
import src from "../src/popup.js?raw";

describe("확장 창", () => {
  it("자료마다 받은 때를 서울 시각으로 적고, 없으면 「아직 없음」", () => {
    const rows = listRows({ wehago_journal: { rows: 1200, at: "2026-12-29T00:30:00Z" } });
    expect(rows.find((r) => r.source === "wehago_journal")).toMatchObject({ rows: "1,200줄", at: "12월 29일 09:30" });
    expect(rows.find((r) => r.source === "wehago_card")).toMatchObject({ rows: "아직 없음", at: "" });
  });
  it("마지막으로 받아 봤을 때 못 받은 단계만 까닭과 함께, 그 뒤에 받았으면 빠진다", () => {
    expect(missed({
      card: { at: "2026-12-29T00:30:00Z", state: "못 함", note: "로그인이 풀렸습니다" },
      plan: { at: "2026-12-29T00:31:00Z", state: "끝", note: "" },
      intranet_payment_details: { at: "2026-12-28T00:31:00Z", state: "일부 못 함", note: "2건을 열지 못함" },
    })).toEqual([
      "위하고 신용카드(카드사 매입): 12월 29일 09:30에 받지 못함 · 로그인이 풀렸습니다",
      "인트라넷 지급 요청 상세: 12월 28일 09:31에 일부만 받음 · 2건을 열지 못함",
    ]);
    expect(missed(undefined)).toEqual([]);
  });
  it("모은 자료를 지우기 전에 먼저 묻는다", () => {
    const part = src.slice(src.indexOf('getElementById("clear")'));
    expect(part.indexOf("confirm(")).toBeGreaterThan(0);
    expect(part.indexOf("confirm(")).toBeLessThan(part.indexOf('type: "clear"'));
  });
  it("직접 연 화면이 쌓인다는 옛 설명이 없다", () => { expect(html).not.toContain("조회하면 여기에 쌓입니다"); });
});
