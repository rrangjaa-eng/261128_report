// 확정한 업무 보고만 모아 보는 목록(사용자 2026-12-28 「지난 보고서들을 확인할 수 있어?」 「넣어」). 테스트용 가상 자료.
import { describe, expect, it } from "vitest";
import { doneReportsHtml } from "./doneReports";
import type { Report } from "./model";

const R = (id: string, kind: Report["kind"], start: string, end: string, at: string | null, more: Partial<Report> = {}): Report =>
  ({ id, kind, start, end, version: 1, items: [], edits: {}, generatedAt: "2027-01-01T00:00:00.000Z", ...(at ? { confirmed: { at, items: [], html: "" } } : {}), ...more }) as unknown as Report;
const parse = (h: string) => [...h.matchAll(/<h2 class="rn-h">(.*?)<\/h2>(.*?)(?=<h2|<\/nav>)/gs)].map(([, t, body]) => [t, [...body!.matchAll(/data-rid="(.*?)"/g)].map((x) => x[1])]);

describe("확정한 업무 보고 목록", () => {
  it("확정한 것만 종류마다 늦은 기간 먼저 모으고, 초안·지운 것은 없다", () => {
    const h = doneReportsHtml([
      R("d1", "day", "2027-01-04", "2027-01-04", "2027-01-04T09:00:00.000Z"), R("d2", "day", "2027-01-05", "2027-01-05", "2027-01-05T16:00:00.000Z"),
      R("w1", "week", "2027-01-04", "2027-01-10", null), R("m1", "month", "2026-12-01", "2026-12-31", "2027-01-05T09:00:00.000Z"),
      R("y1", "year", "2026-01-01", "2026-12-31", "2027-01-05T09:00:00.000Z", { deleted: true }),
    ], "m1");
    expect(parse(h)).toEqual([["일일 2건", ["d2", "d1"]], ["주간 0건", []], ["월간 1건", ["m1"]], ["연간 0건", []]]);
    expect(h).toContain("확정한 보고 3건");
    expect(h).toContain("2026년 12월");
    expect(h).toContain("1. 6. 확정");   // 서울 날짜
    expect(h).toMatch(/<li class="is-sel"><a [^>]*data-rid="m1" aria-current="page"/);   // is-sel = 휴대폰 「더 보기」가 이 줄까지 펴 둔다(pager.ts isSelectedRow)
    expect(h.match(/is-sel/g)).toHaveLength(1);
    expect(h.match(/aria-current/g)).toHaveLength(1);
    expect(h).toContain("no-print");
  });
  it("같은 기간을 여러 판 확정했으면 판마다 한 줄, 늦은 판 먼저. 판 번호는 긴 주간 기간이 말줄임되어도 보이게 앞에", () => {
    const h = doneReportsHtml([R("a", "month", "2026-12-01", "2026-12-31", "2027-01-05T09:00:00.000Z"), R("b", "month", "2026-12-01", "2026-12-31", "2027-01-06T09:00:00.000Z", { version: 2 })], null);
    expect(parse(h)[2]).toEqual(["월간 2건", ["b", "a"]]);
    expect(h).toContain(">2판 · 2026년 12월<");
  });
  it("확정한 보고가 하나도 없으면 어떻게 모이는지 알려 준다", () => {
    const h = doneReportsHtml([], null);
    expect(h).toContain("확정한 보고 0건");
    expect(h).toContain("「확정」을 누르면 여기에 모입니다");
  });
});
