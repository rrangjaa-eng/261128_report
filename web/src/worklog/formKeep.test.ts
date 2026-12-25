// 적던 글 지키기: 저장·자료 받기로 화면을 다시 그려도 적던 칸이 비지 않는다.
import { describe, expect, it } from "vitest";
import { keepForms } from "./formKeep";

const inp = (name: string, value: string, was = "", type = "text") => ({ name, id: "", type, value, defaultValue: was });
const root = (forms: { key: string; els: ReturnType<typeof inp>[] }[]) => ({ querySelectorAll: () => forms.map((f) => ({ dataset: { keep: f.key }, elements: f.els })), contains: () => false }) as unknown as HTMLElement;

describe("keepForms", () => {
  it("적던 칸만 새로 그린 같은 폼에 되살린다", () => {
    const back = keepForms(root([{ key: "log", els: [inp("text", "적던 글"), inp("result", "옛 값", "옛 값")] }]));
    const a = inp("text", ""), b = inp("result", "새 값", "새 값");
    back(root([{ key: "log", els: [a, b] }]));
    expect([a.value, b.value]).toEqual(["적던 글", "새 값"]);
  });
  it("숨은 값(고른 프로젝트)은 늘 되살리고, 다른 줄의 폼에는 넣지 않는다", () => {
    const back = keepForms(root([{ key: "e1", els: [inp("project", "26001", "26001", "hidden")] }]));
    const same = inp("project", "", "", "hidden"), other = inp("project", "", "", "hidden");
    back(root([{ key: "e2", els: [other] }, { key: "e1", els: [same] }]));
    expect([same.value, other.value]).toEqual(["26001", ""]);
  });
});
