// 적던 글 지키기: 저장·자료 받기로 화면을 다시 그려도, 다른 줄·다른 탭에 다녀와도 적던 칸이 비지 않는다.
import { describe, expect, it } from "vitest";
import { formKeeper } from "./formKeep";

const inp = (name: string, value: string, was = "", type = "text") => ({ name, id: "", type, value, defaultValue: was });
type F = { key: string; els: ReturnType<typeof inp>[] };
const root = (forms: F[]) => ({ querySelectorAll: () => forms.map((f) => ({ dataset: { keep: f.key }, elements: f.els })), contains: () => false }) as unknown as HTMLElement;
const form = (f: F) => { const el = { dataset: { keep: f.key }, elements: f.els, removeAttribute: () => { delete (el.dataset as { keep?: string }).keep; } }; return el as unknown as HTMLFormElement; };

describe("formKeeper", () => {
  it("적던 칸만 새로 그린 같은 폼에 되살린다", () => {
    const k = formKeeper(), back = k.keep(root([{ key: "log", els: [inp("text", "적던 글"), inp("result", "옛 값", "옛 값")] }]));
    const a = inp("text", ""), b = inp("result", "새 값", "새 값");
    back(root([{ key: "log", els: [a, b] }]));
    expect([a.value, b.value]).toEqual(["적던 글", "새 값"]);
  });
  it("다른 줄이나 다른 탭에 다녀와도 적던 글과 고른 프로젝트가 남는다", () => {
    const k = formKeeper(), first = [inp("text", "처음", "처음"), inp("project", "", "", "hidden")];
    k.keep(root([]))(root([{ key: "a", els: first }]));
    first[0]!.value = "고치던 글"; first[1]!.value = "26001";
    k.keep(root([{ key: "a", els: first }]))(root([]));   // 폼이 없는 화면
    const again = [inp("text", "처음", "처음"), inp("project", "", "", "hidden")], other = inp("project", "", "", "hidden");
    k.keep(root([]))(root([{ key: "b", els: [other] }, { key: "a", els: again }]));
    expect([again[0]!.value, again[1]!.value, other.value]).toEqual(["고치던 글", "26001", ""]);
  });
  it("고치지 않은 숨은 값은 보관하지 않는다(다른 창에서 고친 값을 덮지 않게)", () => {
    const k = formKeeper(), x = [inp("project", "26001", "", "hidden")];
    k.keep(root([]))(root([{ key: "a", els: x }]));
    k.keep(root([{ key: "a", els: x }]))(root([]));
    const now = inp("project", "26002", "", "hidden");
    k.keep(root([]))(root([{ key: "a", els: [now] }]));
    expect(now.value).toBe("26002");
  });
  it("저장하거나 닫은 폼은 비워진다", () => {
    const k = formKeeper(), f: F = { key: "log", els: [inp("text", "적은 글")] };
    k.keep(root([f]))(root([]));
    k.drop(form(f));
    const now = inp("text", "");
    k.keep(root([]))(root([{ key: "log", els: [now] }]));
    expect(now.value).toBe("");
  });
});
