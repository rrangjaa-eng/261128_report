import { describe, expect, it } from "vitest";
import type { Captures } from "../localstore";
import { renderUpload, type UploadView } from "./sheet";

const part = (at: string, n: number, info?: Record<string, string>) => ({ at, rows: Array.from({ length: n }, () => ({})), ...(info ? { info } : {}) });
const view = (over: Partial<UploadView> = {}): UploadView => ({ all: {}, uploads: {}, checks: [], extension: true, ...over });
const row = (h: string, x: string) => h.match(new RegExp(`<tr[^>]* data-up="${x}"[\\s\\S]*?</tr>`))![0];
const xr = (h: string, x: string) => h.match(new RegExp(`<tr class="xr" id="x-${x}"[\\s\\S]*?(?=<tr[^>]* data-up=|<tr class="sum"|</tbody></table>(?!<p))`))![0];
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const J: Captures = { upload_journal: { label: "위하고 분개장(엑셀)", parts: { "b.xlsx": part("2026-12-02T01:00:00Z", 1200), "a.xlsx": part("2026-11-02T01:00:00Z", 30) } } };

describe("엑셀 올리기·백업 표", () => {
  it("올리는 자료 여섯 줄과 백업 세 줄. 올릴 것이 없으면 그렇게 말한다", () => {
    const h = renderUpload(view());
    expect([...h.matchAll(/<tr[^>]* data-up="([^"]+)"/g)].map((m) => m[1])).toEqual(["upload_journal", "upload_sales_purchase", "upload_tax_invoice", "upload_fundplan", "card", "upload_old_projects", "save", "restore", "saved"]);
    expect(text(h)).toContain("지금 올릴 파일은 없습니다 롯데카드만 위하고에 올리고, 나머지는 자동으로 받고 있습니다. 자동으로 못 받을 때만 여기서 올립니다.");
    expect(h).not.toMatch(/class="[^"]*\bnd\b/);
    expect(h).not.toContain("data-up-del");   // 올린 것이 없으면 지울 것도 없다
  });
  it("올린 자료: 가장 늦은 때·줄 수·지우기, 펼치면 파일마다(새것부터)", () => {
    const h = renderUpload(view({ uploads: J })), r = row(h, "upload_journal"), b = xr(h, "upload_journal");
    expect(text(r)).toContain("12월 2일");
    expect(text(r)).toContain("1,230");
    expect(r).toContain('data-up-del="upload_journal"');
    expect(b.indexOf("b.xlsx")).toBeLessThan(b.indexOf("a.xlsx"));
    expect(b).toContain('data-up-del="upload_journal" data-file="a.xlsx"');
    expect(text(r)).toContain("그 뒤 자동으로 받은 자료를 씁니다.");
  });
  it("클라우드 자료를 보는 중(읽기 전용)이면 지우기 단추가 없다", () => {
    const h = renderUpload(view({ uploads: J, readOnly: true, points: [{ name: "x", madeAt: "2026-12-25T05:10:00Z", has: { fixes: [], settings: [], edits: 0, transfers: false } }] }));
    expect(h).not.toContain("data-up-del");
    for (const b of h.match(/<button[^>]*data-(?:up-pick|bk="restore"|bk="swap")[^>]*>/g)!) expect(b).toContain(" disabled");   // 바꿔도 저장되지 않는 일은 누를 수 없다
    expect(text(h)).toContain("읽기 전용 보기라 여기서는 올릴 수 없습니다");
  });
  it("분개장이 계산에 쓰이면 어느 달인지, 보류면 노란 줄과 제목", () => {
    expect(text(row(renderUpload(view({ uploads: J, note: "계산에 씀: 2026년 10월" })), "upload_journal"))).toContain("계산에 씀: 2026년 10월");
    const h = renderUpload(view({ uploads: J, note: "a.xlsx 계산 반영 보류 · 다시 올려 주세요", held: true }));
    expect(row(h, "upload_journal")).toMatch(/class="[^"]*\bnd\b/);
    expect(text(h)).toContain("올릴 파일이 1가지 있습니다 분개장");
  });
  it("계산에 쓰지 않는 자료는 쓰는 것처럼 말하지 않는다", () => {
    const h = renderUpload(view({ uploads: { upload_fundplan: { label: "", parts: { f: part("2026-11-02T01:00:00Z", 52) } } } }));
    expect(text(row(h, "upload_fundplan"))).toContain("보관만 합니다. 계산에는 쓰지 않습니다.");
  });
  it("롯데카드는 위하고에 올린 것을 자동으로 받으므로 받은 때와 줄 수만", () => {
    const h = renderUpload(view({ all: { wehago_card: { label: "", parts: { x: part("2026-12-08T01:00:00Z", 116, { 자료: "엑셀" }), y: part("2026-12-20T01:00:00Z", 900) } } } })), r = row(h, "card");
    expect(text(r)).toContain("12월 8일");
    expect(text(r)).toContain("116");
    expect(text(xr(h, "card"))).toContain("위하고에 올린 엑셀");   // 안쪽 칸 이름(조회 조건)은 보이지 않는다
    expect(r).not.toContain("<button type=\"button\" class=\"btn");
  });
  it("점검이 예전 인트라넷 파일을 기다리면 그 줄이 노랗고 제목이 말한다", () => {
    const h = renderUpload(view({ checks: [{ status: "unknown", title: "가", detail: "", rows: [{ _upload: "upload_old_projects" }] }] }));
    expect(row(h, "upload_old_projects")).toMatch(/class="[^"]*\bnd\b/);
    expect(text(h)).toContain("올릴 파일이 1가지 있습니다 예전 인트라넷 프로젝트");
    expect(text(xr(h, "upload_old_projects"))).toContain("old_projects_2025.csv");
  });
  it("확장이 없으면 자동으로 받지 못한다고 말한다", () => {
    expect(text(renderUpload(view({ extension: false })))).toContain("확장 프로그램이 없어 자동으로 받지 못합니다");
  });
  it("확장이 있는지 아직 모르면 없다고도 받고 있다고도 하지 않는다", () => {
    const h = text(renderUpload(view({ extension: null })));
    expect(h).toContain("확장 프로그램을 확인하고 있습니다");
    expect(h).not.toContain("자동으로 받지 못합니다");
  });
  it("백업: 언제 받고 되돌렸는지, 이 PC 밖으로 옮기지 말라는 말", () => {
    const h = renderUpload(view({ backup: { save: "2026-12-18T01:00:00Z" } }));
    expect(text(row(h, "save"))).toContain("12월 18일");
    expect(text(row(h, "save"))).toContain("이 PC 밖으로 옮기지 마세요.");
    expect(text(row(h, "save"))).toContain("업무일지도 들어 있습니다. 거래처 계좌·회사 서류는 들어 있지 않습니다.");
    expect(text(row(h, "restore"))).toContain("업무일지는 지금 것을 두고 없는 것만 채웁니다.");
    expect(text(row(h, "restore"))).toContain("한 적 없음");
  });
  it("직접 정한 값: 기록을 읽으면 시점마다 「지금 값과 견주기」, 파일 이름은 글자로만", () => {
    expect(text(xr(renderUpload(view()), "saved"))).toContain("고른 값만 그때 값으로");
    const h = renderUpload(view({ points: [{ name: "x<1>", madeAt: "2026-12-25T05:10:00Z", has: { fixes: [], settings: ["최소 보유현금"], edits: 0, transfers: false } }] }));
    expect(text(row(h, "saved"))).toContain("1곳");
    expect(xr(h, "saved")).toContain('data-point="0"');
    expect(text(xr(h, "saved"))).toContain("최소 보유현금");
  });
  it("기록을 고르면 지금 값과 그때 값이 나란히 나오고, 고른 것만 바꾼다고 말한다", () => {
    const point = { name: "x", madeAt: "2026-12-25T05:10:00Z", has: null }, rows = [{ path: "s:minCash", kind: "최소 보유현금", name: "", now: "", then: "100원", blank: true }, { path: "f:trades/<a>", kind: "거래처 연결", name: "<a>", now: "1 가", then: "2 나", blank: false }];
    const h = renderUpload(view({ points: [point], compare: { point, rows, picked: new Set(["s:minCash"]) } }));
    expect(text(h)).toContain("다른 곳 2가지"); expect(text(h)).toMatch(/최소 보유현금 ?빈 칸 ?100원/); expect(text(h)).toMatch(/1 가 ?2 나/);
    expect(h).toContain('data-cell="s:minCash" aria-label="최소 보유현금 고르기" checked');
    expect(h).not.toContain("<a>"); expect(h).not.toContain("data-point");
    expect(h).toContain("고른 1가지를 그때 값으로 바꾸기");
    expect(renderUpload(view({ compare: { point, rows, picked: new Set() } }))).toMatch(/data-bk="swap" disabled/);
    expect(text(xr(renderUpload(view({ compare: { point, rows: [], picked: new Set() } })), "saved"))).toContain("지금 값과 같습니다");
    expect(text(renderUpload(view({ compare: { point, rows: [], picked: new Set() } })))).toContain("4주 예상 잔액 기록은 시스템이 스스로 남기는 것이라 여기서 견주지 않습니다");
  });
  it("미리 고른 수를 적고, 이을 수 없는 옛 번호는 고르는 칸 없이 까닭을 적고, 긴 값은 줄인다", () => {
    const point = { name: "x", madeAt: "2026-12-25T05:10:00Z", has: null }, row = { kind: "지급일", now: "", was: "" };
    const rows = [{ ...row, path: "s:a", name: "", then: "가".repeat(200), blank: true }, { ...row, path: "f:payDates/12", name: "예전 번호 12", then: "2026-12-25", blank: false, stuck: true as const }];
    const h = renderUpload(view({ compare: { point, rows, picked: new Set(["s:a"]) } }));
    expect(text(h)).toContain("지금 비어 있는 1가지는 미리 골라 두었습니다");
    expect(h).not.toContain('data-cell="f:payDates/12"'); expect(text(h)).toContain("예전 번호라 지금 요청과 이을 수 없어");
    expect(text(h)).toContain(`${"가".repeat(80)}…`); expect(text(h)).not.toContain("가".repeat(81));
  });
  it("기록을 읽는 중이거나 못 읽었으면 목록 자리에서 바로 말한다", () => {
    const b = text(xr(renderUpload(view({ pointsNote: "기록을 읽지 못했습니다: 503" })), "saved"));
    expect(b).toContain("기록을 읽지 못했습니다: 503");
    expect(b).not.toContain("누르면 클라우드에서 읽습니다");
  });
});
