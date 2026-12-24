// 머리칸 꼴 「이름|클래스」 읽기는 한 곳(전수 조사 묶음 8): 보고 표(table)와 괘선 표(grid)가 같은 headSplit 을 쓴다.
// 예전 grid 는 「|n」만 따로 읽어, 「이름|c-name」 같은 클래스는 머리칸 글자로 그대로 나왔다.
import { describe, expect, it } from "vitest";
import { grid, table } from "./docs";

describe("머리칸 꼴 한 곳", () => {
  it("grid 도 「|클래스」를 머리칸 클래스로, 칸 이름(data-l)은 이름만", () => {
    const h = grid(["거래처|c-name", "날짜", "메모", "금액|n"], ["<tr><td>가</td><td>1</td><td>x</td><td>9</td></tr>"]);
    expect(h).toContain('<th class="c-name">거래처</th>');
    expect(h).toContain('<th class="n">금액</th>');
    expect(h).toContain('data-l="거래처"');
    expect(h).not.toContain("|c-name");
  });
  it("table 과 grid 가 같은 머리칸을 낸다", () => {
    const cols = ["항목|c-name", "금액|n"];
    const th = (s: string) => s.match(/<thead>.*<\/thead>/)![0];
    expect(th(grid(cols, []))).toBe(th(table(cols, [])));
  });
});
