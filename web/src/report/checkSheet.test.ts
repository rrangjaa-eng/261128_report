import { describe, expect, it } from "vitest";
import { makeSample } from "../mock/sample";
import type { Judgement } from "../calc/judge";
import { AUTO_DONE, WATCHING } from "./checkActs";
import { checkBody, checkProof, renderChecks } from "./checkSheet";
import type { Check, ReportModel } from "./model";
import { chkRef } from "./format";

const model = (checks: Check[], judged?: Judgement[]): ReportModel => ({ ...makeSample(), checks, judged });
const v = (target: string, state: Judgement["state"], rule = "check-fail", why = ""): Judgement => ({ topic: "점검", target, name: target, rule, state, why });
const row = (h: string, title: string) => h.match(new RegExp(`<tr[^>]* id="r-${chkRef(title)}"[\\s\\S]*?</tr>`))![0];
const cell = (tr: string, label: string) => tr.match(new RegExp(`<td[^>]*data-l="${label}"[^>]*>([\\s\\S]*?)</td>`))![1]!.replace(/<[^>]+>/g, "");
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const seenRow = (key: string, won: number) => ({ 날짜: "2026-10-05", 전표: "11", "금액(원)": won, _seen: key, _sig: String(won), _look: key, _todo: `할 일 ${key}` });

describe("점검 표", () => {
  it("판단 결과로 묶는다: 내가 할 것(노란 줄) · 기다리면 맞춰지는 것 · 맞는 것(접어 둠)", () => {
    const cs: Check[] = [{ status: "fail", title: "가", detail: "가 다름" }, { status: "unknown", title: "나", detail: "나 모름" }, { status: "ok", title: "다", detail: "없음" }, { status: "ok", title: WATCHING, detail: "115건" }, { status: "ok", title: AUTO_DONE, detail: "14건" }];
    const h = renderChecks(model(cs, [v("가", "물어볼 것"), v("나", "판단 못 함", "check-unknown"), v("다", "끝남", "check-ok"), v(WATCHING, "끝남", "check-ok"), v(AUTO_DONE, "끝남", "check-ok")]));
    const by = (t: string) => row(h, t).match(/data-by-side="([^"]*)"/)![1];
    expect(["가", "나", "다", WATCHING, AUTO_DONE].map(by)).toEqual(["0|내가 할 것", "1|기다리면 맞춰지는 것", "2|맞는 것", "1|기다리면 맞춰지는 것", "2|맞는 것"]);
    expect(row(h, "가")).toMatch(/class="[^"]*\bnd\b/);
    expect(row(h, "나")).not.toMatch(/class="[^"]*\bnd\b/);
    expect(row(h, "나")).toContain('data-by-result="1|미확인"');
    expect(h).toContain("2|맞는 것&quot;");   // 처음에 접어 둘 묶음
    expect(text(h)).toContain("확인할 것 1가지(그중 불일치 1개)가 남았습니다. 나머지는 기다리면 맞춰지거나 이미 맞습니다.");
  });
  it("판단이 아직 없는 점검은 같은 규칙(calc/advice.ts)으로 가른다", () => {
    const h = renderChecks(model([{ status: "fail", title: "가", detail: "" }, { status: "unknown", title: "나", detail: "" }, { status: "unknown", title: "다", detail: "", rows: [{ 값: 1, _seen: "x" }] }], undefined));
    expect(["가", "나", "다"].map((t) => row(h, t).match(/data-by-side="(\d)/)![1])).toEqual(["0", "1", "0"]);
  });
  it("모두 맞거나 기다리면 되면 그렇게 말한다", () => {
    expect(text(renderChecks(model([{ status: "ok", title: "가", detail: "" }], [])))).toContain("1가지 모두 맞거나, 기다리면 맞춰집니다.");
  });
  it("이름은 label, 열쇠는 원래 제목. 까닭은 짧은 설명(brief)과 상태, 닿는 보고·건수·금액", () => {
    const t = "잇는 키 · 분개장 매출·원가 행 → 프로젝트 코드";
    const r = row(renderChecks(model([{ status: "fail", title: t, label: "장부 매출·원가 줄 → 프로젝트 코드", detail: "nm_project 1/2", brief: "코드가 붙은 줄 1/2\n코드가 없는 줄은 빠집니다.", rows: [{ 날짜: "a", "금액(원)": 1000 }, { 날짜: "b", "금액(원)": -300 }] }], [v(t, "물어볼 것")])), t);
    expect(r).toContain(`data-check="${t}"`);
    expect(text(r)).toContain("장부 매출·원가 줄 → 프로젝트 코드");
    expect(text(r)).not.toContain("nm_project");
    expect(text(r)).toContain("불일치 코드가 붙은 줄 1/2 · 코드가 없는 줄은 빠집니다.");
    expect([cell(r, "닿는 보고"), cell(r, "걸린 건수"), cell(r, "걸린 금액")]).toEqual(["모든 보고", "2건", "1,300"]);
  });
  it("걸린 금액: 차이 칸이 있으면 그 칸, 금액 칸이 없으면 줄표", () => {
    const h = renderChecks(model([{ status: "fail", title: "가", detail: "", rows: [{ "장부(원)": 100, "계획(원)": 70, "차이(원)": 30 }] }, { status: "fail", title: "나", detail: "", rows: [{ 이름: "x" }] }]));
    expect([cell(row(h, "가"), "걸린 금액"), cell(row(h, "나"), "걸린 금액")]).toEqual(["30", "—"]);
  });
  it("걸린 금액을 못 읽은 건은 0으로 세지 않고 「모름 N건」을 붙인다", () => {
    const won = (...xs: (number | string)[]) => cell(row(renderChecks(model([{ status: "fail", title: "가", detail: "", rows: xs.map((x) => ({ "차이(원)": x })) }])), "가"), "걸린 금액");
    expect([won(-100, "모름", 50), won("모름", "모름"), won("", 5)]).toEqual(["150 · 모름 1건", "모름 2건", "5"]);
    const mixed = renderChecks(model([{ status: "fail", title: "가", detail: "", rows: [{ "요청 합계(원)": "1,000 · 모름 2건", _sum: 1000, _unknown: 2 }, { "요청 합계(원)": 5 }] }]));
    expect(cell(row(mixed, "가"), "걸린 금액")).toBe("1,005 · 모름 2건");   // 여러 건을 합한 줄도 아는 금액은 더한다
  });
  it("제목의 확인할 것 수에 위 메뉴 배지와 같은 불일치 수를 함께 적는다", () => {
    const h = renderChecks(model([{ status: "fail", title: "가", detail: "" }, { status: "unknown", title: "나", detail: "" }], [v("가", "물어볼 것"), v("나", "물어볼 것")]));
    expect(text(h)).toContain("확인할 것 2가지(그중 불일치 1개)가 남았습니다.");
  });
  it("맞는 점검은 걸린 것이 0건, 볼 줄이 있으면 펼치면 몇 건인지", () => {
    const r = row(renderChecks(model([{ status: "ok", title: "가", detail: "맞음", rows: [{ 이름: "x", "금액(원)": 5 }] }])), "가");
    expect([cell(r, "걸린 건수"), cell(r, "걸린 금액")]).toEqual(["0건", "—"]);
    expect(text(r)).toContain("펼치면 1건");
  });
  it("처리할 줄이 하나면 그 단추를 줄에 바로, 여럿이면 「N건 처리」로 편다", () => {
    const h = renderChecks(model([{ status: "fail", title: "가", detail: "", rows: [{ 이름: "x", _fix: "trades|x" }] }, { status: "fail", title: "나", detail: "", rows: [seenRow("a", 1), seenRow("b", 2), { 이름: "볼 것만", _look: "c" }] }]));
    expect(row(h, "가")).toContain('data-fix="trades" data-key="x">연결</button>');
    expect(row(h, "나")).toContain(`data-xopen="${chkRef("나")}">2건 처리</button>`);
  });
  it("다른 점검이 이미 묻는 줄이면 그 까닭을 적는다", () => {
    const r = row(renderChecks(model([{ status: "fail", title: "가", detail: "긴 글" }], [v("가", "끝남", "check-part", "「나」 점검이 같은 줄을 이미 묻습니다.")])), "가");
    expect(text(r)).toContain("「나」 점검이 같은 줄을 이미 묻습니다.");
    expect(r).toContain('data-by-side="1|');
  });
  it("직접 정한 것은 옆 단추 「직접 정한 것」 표로: 종류마다 묶고 줄마다 되돌리기, 주소(#own/chk-…)로 찾아온다", () => {
    const h = renderChecks(model([{ status: "fail", title: "가", detail: "" }, { status: "ok", title: "직접 정한 것", detail: "2건", rows: [{ 종류: "확인함", 대상: "갑", 설정값: "", 상태: "적용 중", _undo: "seen|a|b" }, { 종류: "거래처 연결", 대상: "을", 설정값: "2 B", 상태: "적용 중", _undo: "trades|을" }] }]));
    expect(h).toContain('data-span="mine"');
    expect(text(h)).toContain("직접 정한 것 2건");
    expect(h).toContain('data-undo="seen" data-key="a|b">되돌리기</button>');
    expect(h.slice(h.indexOf('data-span-pane="mine"'))).toContain('id="r-chk-직접-정한-것"');
    expect(h).not.toContain('data-check="직접 정한 것"');
    expect(renderChecks(model([{ status: "ok", title: "가", detail: "" }]))).not.toContain("data-span=");
  });
});

describe("점검 펼침", () => {
  const body = (c: Check) => checkBody(model([c]), chkRef(c.title))!;
  const tbl = (h: string) => h.slice(h.indexOf('class="check-rows"'));
  const first = (h: string) => { const t = tbl(h), at = t.indexOf("<tbody>") + 7; return t.slice(at, t.indexOf("</tr>", at) + 5); };
  it("내용 전체와 건별 표(숨은 칸은 빼고), 근거 보기. 모르는 줄이면 null", () => {
    const h = body({ status: "fail", title: "가", detail: "nm 긴 글", brief: "첫 줄\n둘째 줄", rows: [{ 번호: "471", "금액(원)": 3575000, _info: 1 }], sources: ["위하고 분개장 · 3행"] });
    expect(text(h)).toContain("첫 줄 둘째 줄"); expect(h).toContain("<td>471</td>"); expect(h).toContain("3,575,000"); expect(h).not.toContain("_info");
    expect(h).toContain('<td>위하고 분개장</td><td>3행</td>'); expect(h).toContain('data-chk-ev="가"');
    expect(checkBody(model([]), "chk-없음")).toBeNull();
    expect(body({ status: "ok", title: "나", detail: "없음" })).not.toContain("check-rows");
  });
  it("날짜는 휴대폰에서도 줄표에서 끊기지 않음(전표번호는 다음 줄로 갈 수 있음)", () => {
    const r = first(body({ status: "fail", title: "가", detail: "1건", rows: [{ 거래처: "거래처 하나 둘 셋", "낸 전표": "2026-10-27 00007", "금액(원)": 1000 }] }));
    expect(r).toContain('<td><span class="nowrap">2026-10-27</span> 00007</td>');
  });
  it("건별 표: 고르기 칸은 맨 앞, 보기는 첫 칸 글 링크, 처리는 오른쪽 끝 글 단추(사용자 2026-12-07 시안)", () => {
    const h = body({ status: "fail", title: "가", detail: "2건", rows: [seenRow("a", 1000), { 날짜: "2026-10-06", 전표: "12", "금액(원)": 2000, _seen: "b", _sig: "2", _look: "b" }] }), r = first(h);
    expect(r).toMatch(/^<tr><td class="c-pick"><input type="checkbox" class="seen-pick"/);
    expect(r).toMatch(/<button type="button" class="link-btn" data-look="a"[^>]*>2026-10-05<\/button>/);
    expect(r).toMatch(/<td class="c-act"><div class="acts">.*<\/div><\/td><\/tr>$/);
    expect(h).toContain("data-seen-many");
  });
  it("칸 너비: 12자까지 글 칸은 제 너비(c-mid), 더 긴 글 칸만 남는 너비를 나눔(c-long), 번호·날짜(「없음(등록 …)」 포함)는 그냥(2026-12-08)", () => {
    const r = first(body({ status: "fail", title: "가", detail: "", rows: [
      { 구분: "계획에 없는 요청", 번호: "716", 행사명: "[26272] Manufacturing AI Day", 지급요청일: "없음(등록 11-26)", "금액(원)": 1000 },
      { 구분: "전표 후보 여럿", 번호: "714", 행사명: "[26259] AWS", 지급요청일: "2026-12-04", "금액(원)": 2000 }] }));
    expect(r).toContain('<td class="c-mid" title="계획에 없는 요청">계획에 없는 요청</td>');
    expect(r).toContain("<td>716</td>");
    expect(r).toContain('<td class="c-long" title="[26272] Manufacturing AI Day">');
    expect(r).toContain("<td>없음(등록 11-26)</td>");
  });
});

describe("점검 서랍", () => {
  it("상태·내용·건수와 걸린 건 처음 100줄, 처리 단추 없이", () => {
    const p = checkProof(model([{ status: "fail", title: "가", label: "이름", detail: "내용", rows: Array.from({ length: 103 }, (_, i) => seenRow(`k${i}`, i)) }]), "chk-가")!;
    expect(p.title).toBe("이름");
    expect(text(p.html)).toContain("불일치"); expect(text(p.html)).toContain("103건"); expect(text(p.html)).toContain("나머지 3행은 화면에서 봅니다.");
    expect(p.html).not.toContain("<button"); expect(p.html).not.toContain("_seen");
    expect(checkProof(model([]), "chk-가")).toBeNull();
  });
});
