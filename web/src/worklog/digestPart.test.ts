// 요약 글(주요 과제 묶음) 확인·고치기 칸. 가상 자료.
import { describe, expect, it } from "vitest";
import type { Digest } from "./digest";
import { digestAct, digestBox, digestFromForm, findRows, moveFolds } from "./digestPart";
import type { Entry } from "./model";

const t = "2099-03-05T01:00:00.000Z";
const en = (id: string, date: string, text: string): Entry => ({ id, date, area: "기타", kind: "정기", text, qty: [], createdAt: t, updatedAt: t });
const es = [en("a", "2099-01-05", "바람개비 지원금 신청"), en("b", "2099-02-05", "바람개비 증빙 제출"), en("c", "2099-04-05", "구름은행 대출 연장"), en("d", "2099-05-05", "명함 신청")];
const d: Digest = { kind: "year", start: "2099-01-01", at: t, sum: ["첫 문장"], topics: [{ name: "지원금", title: "지원금을 맡음", what: "신청했다.", ids: ["a", "b"], books: ["바람개비지원금"] }, { name: "대출", ids: ["c"] }], areas: { 기타: "신청" }, steps: [{ id: "a", text: "순서를 정함" }], open: [{ id: "c", what: "연장", left: "회신" }] };
const box = (x: Partial<Parameters<typeof digestBox>[0]> = {}) => digestBox({ id: "r", digest: { ...d, touched: "" }, newer: null, entries: es, books: ["바람개비지원금", "구름이자"], edit: true, folds: new Set(), kind: "year", ...x });
/** 그린 칸의 이름과 값을 브라우저가 폼을 읽는 것처럼 꺼낸다. */
const formOf = (h: string) => {
  const un = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"), f = new FormData();
  for (const [, tag, at, inner] of h.matchAll(/<(input|textarea)\b([^>]*)>(?:([^<]*)<\/textarea>)?/g)) {
    const name = /\bname="([^"]*)"/.exec(at!)?.[1], checkbox = /type="checkbox"/.test(at!);
    if (name && (!checkbox || / checked/.test(at!))) f.append(un(name), tag === "textarea" ? un(inner ?? "") : un(/\bvalue="([^"]*)"/.exec(at!)?.[1] ?? ""));
  }
  return f;
};

describe("고치는 칸", () => {
  it("그린 칸을 그대로 읽으면 같은 글이다", () => { expect(digestFromForm(d, formOf(box()))).toEqual(d); });
  it("고친 말과 고른 장부 적요만 바뀐다", () => {
    const f = formOf(box()); f.set("t.1.name", "은행 대출"); f.append("t.1.books.1", "구름이자"); f.delete("t.0.books.0");
    const x = digestFromForm(d, f);
    expect(x.topics[1]).toEqual({ name: "은행 대출", ids: ["c"], books: ["구름이자"] }); expect(x.topics[0]!.books).toBeUndefined(); expect(x.sum).toEqual(d.sum);
  });
  it("칸마다 이름이 달라 다시 그릴 때 적던 글이 서로 섞이지 않는다", () => {
    const names = [...box({ digest: { ...d, touched: "", sum: ["가", "나", "다"] } }).matchAll(/\bname="([^"]*)"/g)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(10); expect(new Set(names).size).toBe(names.length);
  });
  it("비운 줄도 차례를 지켜 이어서 누른 것이 엉뚱한 줄에 가지 않는다", () => {
    const x2: Digest = { ...d, steps: [{ id: "a", text: "가" }, { id: "b", text: "나" }, { id: "c", text: "다" }], open: [{ id: "a", what: "가", left: "" }, { id: "b", what: "나", left: "" }] };
    const f = formOf(box({ digest: { ...x2, touched: "" } })); f.set("s.0.text", ""); f.set("o.0.what", " "); f.set("t.0.name", ""); f.set("t.0.title", "");
    const y = digestFromForm(x2, f);
    expect(digestAct(y, { act: "del", at: "s.1" }, es).steps.map((s) => s.id)).toEqual(["a", "c"]);
    expect(digestAct(y, { act: "del", at: "o.1" }, es).open.map((s) => s.id)).toEqual(["a"]);
    expect(y.topics.map((t) => [t.name, t.ids])).toEqual([["새 과제", ["a", "b"]], ["대출", ["c"]]]);   // 이름을 비워도 묶은 일지는 남는다
  });
  it("펼친 주제는 옮기거나 지워도 그 주제를 따라간다", () => {
    const go = (act: "up" | "down" | "del", at: string) => [...moveFolds(new Set(["전표", "글t.1"]), { act, at }, 3)].sort();
    expect(go("up", "t.1")).toEqual(["글t.0", "전표"]); expect(go("down", "t.1")).toEqual(["글t.2", "전표"]); expect(go("up", "t.2")).toEqual(["글t.2", "전표"]);
    expect(go("del", "t.0")).toEqual(["글t.0", "전표"]); expect(go("del", "t.1")).toEqual(["전표"]); expect(go("del", "s.1")).toEqual(["글t.1", "전표"]);
  });
  it("일지를 넣으면 다른 주제에서 빠지고, 빼면 어느 주제에도 없다", () => {
    const x = digestAct(d, { act: "in", at: "t.1", ids: ["a", "d"] }, es);
    expect(x.topics.map((y) => y.ids)).toEqual([["b"], ["c", "a", "d"]]);
    expect(digestAct(x, { act: "out", at: "t.1", ids: ["a"] }, es).topics.map((y) => y.ids)).toEqual([["b"], ["c", "d"]]);
  });
  it("주제를 더하고 옮기고 지운다. 절차와 남은 일은 고른 일지의 글로 시작한다", () => {
    expect(digestAct(d, { act: "add" }, es).topics.at(-1)).toEqual({ k: expect.any(String), name: "새 과제", ids: [] });
    expect(digestAct(d, { act: "up", at: "t.1" }, es).topics.map((y) => y.name)).toEqual(["대출", "지원금"]);
    expect(digestAct(d, { act: "up", at: "t.0" }, es).topics.map((y) => y.name)).toEqual(["지원금", "대출"]);
    expect(digestAct(d, { act: "del", at: "t.0" }, es).topics.map((y) => y.name)).toEqual(["대출"]);
    expect(digestAct(d, { act: "in", at: "s", ids: ["d"] }, es).steps.at(-1)).toEqual({ k: "@d", id: "d", text: "명함 신청" });
    expect(digestAct(d, { act: "in", at: "o", ids: ["d"] }, es).open.at(-1)).toEqual({ k: "@d", id: "d", what: "명함 신청", left: "" });
    expect(digestAct(d, { act: "del", at: "s.0" }, es).steps).toEqual([]);
  });
  it("찾은 일지마다 지금 어느 주제에 있는지 보이고, 이미 든 것은 빼고 찾는다", () => {
    const h = findRows(d, "t.1", "바람개비", es); expect(h).toContain("바람개비 지원금 신청"); expect(h).toContain("지금 「지원금」"); expect(h).toContain("2건 모두 넣기");
    expect(findRows(d, "t.0", "바람개비", es)).toContain("찾은 일지 없음"); expect(findRows(d, "t.0", " ", es)).toBe("");
  });
});
describe("상태 줄", () => {
  it("확인 전·확인함·쓰지 않음·초안 없음마다 누를 것이 다르다", () => {
    const acts = (h: string) => [...h.matchAll(/data-dg="(\w+)"/g)].map((m) => m[1]);
    expect(acts(box({ edit: false }))).toEqual(["ok", "edit", "off"]);
    expect(box({ edit: false })).toContain("확인 전에는 확정본에 들어가지 않습니다");
    expect(acts(box({ edit: false, digest: { ...d, touched: t, ok: t } }))).toEqual(["edit", "off"]);
    expect(acts(box({ edit: true, digest: { ...d, touched: t, off: true } }))).toEqual(["on"]);
    expect(acts(box({ edit: false, digest: null }))).toEqual(["edit"]);
    expect(acts(box({ edit: false, digest: { ...d, touched: t, ok: t }, newer: d }))).toEqual(["fresh", "edit", "off"]);
  });
  it("글은 글자 그대로만 싣는다", () => { expect(box({ digest: { ...d, touched: "", sum: ['<img src=x> "'] } })).not.toContain("<img"); });
});
