// 손익 끝 날짜(사용자 카드 2026-12-17 「대표 보고도 전표 전부로」): 기준일 뒤 날짜로 이미 넣은 그해 전표까지 센다(위하고 결산자료입력과 같게).
import { describe, it, expect } from "vitest";
import { bookedTo } from "./statement";

describe("bookedTo: 손익을 셀 끝 날짜", () => {
  for (const y of [2026, 2027, 2028, 2029, 2030]) {
    it(`${y}: 기준일 뒤 같은 해 전표가 있으면 그 가장 늦은 날짜`, () => {
      expect(bookedTo([{ date: `${y}1210` }, { date: `${y}1231` }, { date: `${y}1218` }], `${y}1217`)).toBe(`${y}1231`);
    });
    it(`${y}: 다음 해 날짜는 세지 않는다`, () => {
      expect(bookedTo([{ date: `${y}1210` }, { date: `${y + 1}0105` }], `${y}1217`)).toBe(`${y}1217`);
    });
    it(`${y}: 뒤 날짜 전표가 없으면 기준일 그대로`, () => {
      expect(bookedTo([{ date: `${y}0301` }], `${y}1217`)).toBe(`${y}1217`);
      expect(bookedTo([], `${y}0115`)).toBe(`${y}0115`);
    });
  }
});
