import { describe, expect, it } from "vitest";
import { DOC_KINDS } from "../../../server/doc-kinds.mjs";
import { DOC_LINES, docState, renderDocs, type DocFile } from "./sheet";

const T = "2026-12-28";
const doc = (kind: DocFile["kind"], date: string, over: Partial<DocFile> = {}): DocFile => ({ id: `${kind}/x.pdf`, kind, name: "a.pdf", date, at: "2026-12-28T06:00:00.000Z", size: 1_300_000, ...over });
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const row = (h: string, x: string) => h.match(new RegExp(`<tr[^>]* data-up="${x}"[\\s\\S]*?</tr>`))![0];
const st = (kind: DocFile["kind"], date: string | null, today = T) => docState(kind, date === null ? undefined : doc(kind, date), today);

describe("서류 상태", () => {
  it("없으면 올릴 것", () => {
    expect(st("bizreg", null)).toEqual({ text: "아직 없음", need: true, nd: true });
    expect(st("shareholders", null).text).toBe("아직 없음. 주민번호 뒷자리를 가린 파일만 올리세요.");
    expect(st("paycap", null).text).toBe("아직 없음. 해마다 한 번");
  });
  it("정관·규정은 오래돼도 그대로", () => { expect(st("articles", "2020-01-13")).toEqual({ text: "가장 최근 것", need: false, nd: false }); });
  it("등기부등본은 석 달이 지나면 노란 줄. 은행에 낼 때 하면 되므로 올릴 것으로 세지 않는다", () => {
    expect(st("registry", "2026-09-29")).toEqual({ text: "가장 최근 것", need: false, nd: false });
    expect(st("registry", "2026-09-28").nd).toBe(true);
    expect(st("registry", "2026-05-27")).toEqual({ text: "발행한 지 7개월. 은행에 낼 때 새로 발급하세요.", need: false, nd: true });
    expect(st("registry", "2026-11-30", "2027-02-28").text).toBe("가장 최근 것");
  });
  it("유효기간이 있는 서류는 끝난 다음 날부터 올릴 것", () => {
    expect(st("sme", T).text).toBe("유효기간 안");
    expect(st("sme", "2026-12-27")).toEqual({ text: "유효기간이 끝났습니다. 새로 받아 올리세요.", need: true, nd: true });
  });
  it("임원 보수 한도는 정기 주주총회 기한이 지난 해의 결의가 없으면 올릴 것. 해가 바뀌어도 빠진 해는 사라지지 않는다", () => {
    for (const today of ["2026-12-31", "2027-01-01", "2027-03-31"]) expect(st("paycap", "2025-03-20", today)).toEqual({ text: "2026년 결의서가 없습니다. 해마다 한 번 올리세요.", need: true, nd: true });
    for (const [today, need] of [["2027-03-31", false], ["2027-04-01", true], ["2030-12-31", true]] as const) expect(st("paycap", "2026-03-20", today).need).toBe(need);
    expect(st("paycap", "2027-03-20", "2027-12-31").need).toBe(false);
    expect(st("paycap", "2026-03-20", "2027-04-01").text).toBe("2027년 결의서가 없습니다. 해마다 한 번 올리세요.");
  });
});

describe("서류 표", () => {
  it("승인 시안의 아홉 줄이 세 묶음으로, 서버 종류와 같다", () => {
    const h = renderDocs({ docs: [], today: T });
    expect([...h.matchAll(/<tr[^>]* data-up="([^"]+)"/g)].map((m) => m[1])).toEqual([...DOC_KINDS]);
    const by = [...h.matchAll(/data-by-group="([^"]+)"/g)].map((m) => m[1]);
    expect([...new Set(by)].map((g) => `${g} ${by.filter((x) => x === g).length}`)).toEqual(["0|회사 기본 4", "1|확인서·인증 3", "2|규정·결의 2"]);
    expect(h).toContain('type="search"');
    expect(DOC_LINES.map((l) => l.name)).toEqual(["정관", "등기부등본", "사업자등록증", "주주명부", "중소기업 확인서", "전담부서 인정서", "신용평가 확인서", "임원퇴직금 지급규정", "임원 보수 한도 결의서"]);
    expect(text(h)).toContain("올릴 서류가 9가지 있습니다");
  });
  it("올린 줄은 날짜·열기·새로 올리기, 없는 줄은 올리기만", () => {
    const h = renderDocs({ docs: [doc("articles", "2025-01-13")], today: T });
    expect(text(row(h, "articles"))).toBe("정관 결산·배당·임원 보수 2025-01-13 시행 가장 최근 것 열기 새로 올리기");
    expect(row(h, "articles")).toContain('href="/api/docs/file?id=articles%2Fx.pdf" target="_blank" rel="noopener"');
    expect(text(row(h, "bizreg"))).toBe("사업자등록증 은행·거래처 제출 아직 없음 올리기");
    expect(row(h, "bizreg")).toMatch(/class="[^"]*\bnd\b/);
    expect(text(h)).toContain("올릴 서류가 8가지 있습니다 등기부등본, 사업자등록증,");
  });
  it("맨 나중에 올린 것이 지금 것이고, 앞의 것은 펼친 곳에 남는다", () => {
    const h = renderDocs({ docs: [doc("sme", "2027-03-31", { id: "sme/new.pdf", name: "새<b>.pdf" }), doc("sme", "2028-03-31", { id: "sme/old.pdf", name: "옛.pdf" })], today: T });
    expect(text(row(h, "sme"))).toContain("2027-03-31까지");
    const x = h.slice(h.indexOf('id="x-sme"'), h.indexOf('data-up="rnd"'));
    expect(x.indexOf("new.pdf")).toBeLessThan(x.indexOf("old.pdf"));
    expect(x).toContain("새&lt;b&gt;.pdf");
    expect(text(x)).toContain("1.2MB");
  });
  it("모두 있으면 올릴 것이 없다고 말한다", () => {
    const h = renderDocs({ docs: DOC_KINDS.map((k) => doc(k, T)), today: T });
    expect(text(h)).toContain("지금 올릴 서류는 없습니다");
    expect(h).not.toMatch(/class="[^"]*\bnd\b/);
  });
  it("읽는 중이거나 못 읽었으면 「아직 없음」이라고 하지 않는다", () => {
    expect(text(renderDocs({ docs: null, today: T }))).toContain("서류 목록을 읽고 있습니다");
    const h = renderDocs({ docs: null, error: "저장 칸 없음", today: T });
    expect(text(h)).toContain("서류 목록을 읽지 못했습니다 저장 칸 없음");
    expect(h).toContain("data-doc-reload");
    expect(h).not.toContain("아직 없음");
  });
});
