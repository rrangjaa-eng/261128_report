import { describe, it, expect } from "vitest";
import { renderOverview, ALL_SOURCES } from "./view";
import type { Summary } from "./profile";

const s: Summary = {
  source: "wehago_journal", label: "위하고 분개장", rows: 1234, parts: 2, updatedAt: "2026-11-30T02:00:00Z",
  dateRange: { column: "da_date", from: "2026-01-05", to: "2026-11-20" },
  columns: [{ name: "nm_<b>", filled: 2 / 3, kind: "글자" }],
};

describe("자료 살펴보기 화면", () => {
  it("모은 자료는 줄 수·기간·칸 표를 보인다", () => {
    const html = renderOverview([s]);
    expect(html).toContain("위하고 분개장");
    expect(html).toContain("1,234줄");
    expect(html).toContain("2026-01-05 ~ 2026-11-20");
    expect(html).toContain("67%");
  });
  it("칸 이름의 글자는 그대로 보이게 바꾼다(태그로 해석하지 않음)", () => {
    expect(renderOverview([s])).toContain("nm_&lt;b&gt;");
  });
  it("아직 안 모은 자료도 목록에 '아직 없음'으로 보인다", () => {
    const html = renderOverview([s]);
    for (const label of Object.values(ALL_SOURCES)) expect(html).toContain(label);
    expect(html.match(/아직 없음/g)?.length).toBe(Object.keys(ALL_SOURCES).length - 1);
  });
});
