import { describe, expect, it } from "vitest";
import { adviceKind, groupOf, renderToday } from "./today";
import { TODO_LABEL } from "./report/checkActs";

describe("오늘 할 일(2026-12-01 시안)", () => {
  const t = "2026-12-01";   // 화요일
  it("기한이 있으면 기한으로, 없으면 급한 정도로 묶는다", () => {
    expect(groupOf({ due: "2026-11-30" }, t)).toBe("오늘");
    expect(groupOf({ due: "2026-12-06" }, t)).toBe("이번 주");   // 일요일까지
    expect(groupOf({ due: "2026-12-07" }, t)).toBe("나중");
    expect(groupOf({ level: "주의" }, t)).toBe("오늘");
    expect(groupOf({ level: "확인" }, t)).toBe("이번 주");
    expect(groupOf({ level: "참고" }, t)).toBe("나중");
  });
  it("확인할 것의 ref로 종류를 정한다", () => {
    expect(adviceKind("ar-x").kind).toBe("미수");
    expect(adviceKind("fw-low").kind).toBe("자금");
    expect(adviceKind("o-check").kind).toBe("점검");
    expect(adviceKind("chk-장부-합계").act).toBe("해당 행 보기");
    expect(adviceKind("proj-26014").kind).toBe("손익·프로젝트");
  });
  it("거르기·끝내기 단추와 지난 기한 표시", () => {
    const h = renderToday([{ id: "a", kind: "일지", title: "증빙 받기", due: "2026-11-28", acts: [{ label: "끝내기", todo: "a" }] },
      { id: "b", kind: "세금", title: "원천세 납부", due: "2026-12-10", acts: [{ label: "보기", hash: "#closing/pay" }] }], t, 2, "all");
    expect(h).toContain("오늘 끝낸 일 2건");
    expect(h).not.toContain("미처리");
    expect(h).toContain("11/28(토) 지남");
    expect(h).toContain('data-todo-done="a"');
    expect(h).toContain('data-tf="보고·세금"');
    // 처음엔 오늘 할 것이 있는 분류(내 할 일), 다른 분류 줄은 안 보임
    expect(h).toMatch(/data-tf="내 할 일" aria-pressed="true"/);
    expect(h).not.toContain("원천세 납부");
    expect(renderToday([{ id: "b", kind: "세금", title: "원천세 납부", due: "2026-12-10", acts: [] }], t, 0, "보고·세금")).toContain("원천세 납부");
    expect(renderToday([{ id: "c", kind: "점검", title: "거래처 잇기", acts: [{ label: "잇기", fix: "trades|x" }] }], t, 0, "all")).toContain('data-todo-fix="trades|x"');
    expect(renderToday([], t, 0, "all")).toContain("지금 할 일이 없습니다");
  });
  it("분류 탭 숫자는 단위(건)를 붙인다(무엇을 센 것인지 보이게, 2026-12-04 제안서 2번)", () => {
    const h = renderToday([{ id: "c", kind: "점검", title: "거래처 잇기", acts: [] }, { id: "d", kind: "점검", title: "프로젝트 잇기", acts: [] }], t, 0, "점검");
    expect(h).toMatch(/data-tf="점검"[^>]*>점검 <span class="n">2건<\/span>/);
  });
  it("할 일 단추 이름은 「일지 할 일로」, 「그 줄 보기」는 글 링크(제안서 9번)", () => {
    expect(TODO_LABEL).toBe("일지 할 일로");
    const h = renderToday([{ id: "x", kind: "점검", title: "가", level: "확인", acts: [{ label: TODO_LABEL, own: { act: "todo", key: "k", todo: "t" } }, { label: "그 줄 보기", hash: "#own/chk-a", link: true }] }], t, 0, "");
    expect(h).toContain(">일지 할 일로</button>");
    expect(h).toContain('<a class="today-link" href="#own/chk-a">그 줄 보기</a>');
  });
});
