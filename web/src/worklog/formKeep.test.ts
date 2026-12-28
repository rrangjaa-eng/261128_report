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
  it("고르기 칸과 체크 칸도 남고, 고치지 않은 것은 보관하지 않는다", () => {
    const sel = (value: string) => ({ name: "every", id: "", type: "select-one", value, options: [{ value: "week", defaultSelected: false }, { value: "month", defaultSelected: false }] });
    const chk = (checked: boolean) => ({ name: "card", id: "", type: "checkbox", value: "on", checked, defaultChecked: false });
    const draw = (k: ReturnType<typeof formKeeper>, was: unknown[], now: unknown[]) => k.keep(root([{ key: "routine", els: was as never }]))(root([{ key: "routine", els: now as never }]));
    const s1 = sel("week"), c1 = chk(false);
    draw(formKeeper(), [sel("month"), chk(true)], [s1, c1]);
    expect([s1.value, c1.checked]).toEqual(["month", true]);
    const k = formKeeper(); draw(k, [sel("week"), chk(false)], [sel("week"), chk(false)]);
    expect(k.has(root([]), "routine")).toBe(false);
  });
  it("적던 글이 있는 폼을 안다(화면에 있으면 화면의 값, 없으면 보관한 값)", () => {
    const k = formKeeper(), x = inp("text", "고치던 글", "처음"), here = root([{ key: "a", els: [x] }]);
    expect([k.has(here, "a"), k.has(here, "b")]).toEqual([true, false]);
    k.keep(here)(root([]));
    expect(k.has(root([]), "a")).toBe(true);
    x.value = "처음";
    expect(k.has(here, "a")).toBe(false);
  });
});

// 화면에 그리는 폼은 모두 data-keep 을 단다. 빠뜨리면 다시 그릴 때 적던 글이 조용히 사라진다(2026-12-28).
describe("업무일지의 적는 칸", () => {
  it("적기 창(wl-form, Esc 보관)과 물음 창(ed-form)을 뺀 모든 폼에 data-keep 이 있다", () => {
    const files = import.meta.glob("./*.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    const src = Object.entries(files).filter(([f]) => !f.endsWith(".test.ts")).map(([, x]) => x).join("\n");
    const tags = src.match(/<form\b[^>]*/g) ?? [];
    expect(tags.length).toBeGreaterThan(5);
    expect(tags.filter((t) => !/data-keep=|id="wl-form"|class="ed-form"/.test(t))).toEqual([]);
  });
});
