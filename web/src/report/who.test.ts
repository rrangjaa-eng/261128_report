// 작성·수신 이름은 업무 보고와 대표 보고가 한 값(worklog.paper)을 함께 쓴다(사용자 카드 2026-12-28 「같은 값 함께 쓰기」).
import { describe, expect, it } from "vitest";
import { makeSample } from "../mock/sample";
import { renderCeoMonth, renderCeoWeek, renderCeoYear, renderTeam } from "./docs";
import { renderMgmtWeek } from "./mgmtDocs";
import { reportBar } from "./reportPage";
import { signBox, whoLine, whoText } from "./who";

const p = (dept: string, name: string, title: string) => ({ dept, name, title, at: "2099-01-01T00:00:00Z" });
const who = { from: p("가상팀", "가나다", "실장"), to: p("", "라<마", "사장") };
const st = { added: new Set<string>() };
/** 문서 정보 표의 칸(이름 → 글자). 이름은 화면에 보일 글로 바꿔(esc) 들어가야 한다. */
const info = (html: string) => Object.fromEntries([...html.matchAll(/<th>([^<]*)<\/th><td>([^<]*)<\/td>/g)].map((x) => [x[1]!, x[2]!]));

/** 결재란의 칸 이름(「결재」 세로 칸은 뺌). */
const signs = (html: string) => [...html.match(/<table class="approve".*?<\/table>/s)![0].matchAll(/<th>([^<]*)<\/th>/g)].map((x) => x[1]!);

describe("결재란은 적어 둔 직함(사용자 2026-12-28 「직함만 넣어」)", () => {
  const m = { ...makeSample(), who }, plain = makeSample(), mg = (x: typeof plain) => renderMgmtWeek(x, st, { ceo: [], edits: [], missing: [] }).html;
  it("대표 주간·월간·연간, 경영관리 보고: 직함만, 안 적으면 담당·대표이사", () => {
    for (const f of [(x: typeof plain) => renderCeoWeek(x, st), (x: typeof plain) => renderCeoMonth(x, st), (x: typeof plain) => renderCeoYear(x, st), mg]) {
      expect(signs(f(m))).toEqual(["실장", "사장"]);
      expect(signs(f(plain))).toEqual(["담당", "대표이사"]);
    }
  });
  it("팀장 보고: 작성만 바뀌고 받는 칸은 늘 팀장", () => {
    expect(signs(renderTeam(m, m.teams[0]!.id))).toEqual(["실장", "팀장"]);
    expect(signs(renderTeam(plain, plain.teams[0]!.id))).toEqual(["담당", "팀장"]);
  });
  it("이름·부서만 적고 직함을 비우면 기본, 글자는 esc", () => {
    expect(signs(signBox({ from: p("가상팀", "가나다", " "), to: p("", "", "사<장") }))).toEqual(["담당", "사&lt;장"]);
  });
});

describe("문서의 작성·수신", () => {
  const m = { ...makeSample(), who }, plain = makeSample();
  it("대표 주간·월간·연간에 적은 이름이 나오고, 안 적으면 기본 이름", () => {
    for (const f of [renderCeoWeek, renderCeoMonth, renderCeoYear]) {
      expect(info(f(m, st))["작성 / 수신"]).toBe("가상팀 가나다 실장 / 라&lt;마 사장");
      expect(info(f(plain, st))["작성 / 수신"]).toBe("재무 담당 / 대표이사");
    }
  });
  it("경영관리 보고도 같은 이름, 팀장 보고는 작성만 바뀌고 수신은 그 팀장", () => {
    const g = info(renderMgmtWeek(m, st, { ceo: [], edits: [], missing: [] }).html);
    expect([g["작성"], g["수신"]]).toEqual(["가상팀 가나다 실장", "라&lt;마 사장"]);
    const t = m.teams[0]!, h = info(renderTeam(m, t.id));
    expect([h["작성"], h["수신"]]).toEqual(["가상팀 가나다 실장", `${t.name}장`]);
  });
  it("비운 칸은 빼고 잇고, 모두 비면 기본 이름", () => {
    expect(whoText(p("", " 가 ", ""), "from")).toBe("가"); expect(whoText(p("", "", ""), "to")).toBe("대표이사");
    expect(whoLine(undefined)).toBe("재무 담당 / 대표이사");
  });
});

type Fs = { readFileSync(p: URL, e: "utf8"): string; readdirSync(p: URL, o: { recursive: true }): string[] };
const fs = (await import("node:" + "fs")) as Fs, root = new URL("../", import.meta.url);
it("기본 이름과 결재란은 who.ts 한 곳에만 있다(문서마다 박아 두지 않게)", () => {
  const files = fs.readdirSync(root, { recursive: true }).map((f) => String(f).replace(/\\/g, "/")).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
  const bad = files.filter((f) => f !== "report/who.ts" && /재무 담당|수신<\/th><td>(?!\$\{)|to: "대표이사"|"담당", ?"|<th>(담당|대표이사)<\/th>|class="approve"/.test(fs.readFileSync(new URL(f, root), "utf8")));
  expect(files.length).toBeGreaterThan(100);
  expect(bad).toEqual([]);
});

it("지금 보고의 조작 줄에만 「작성·수신 정보」가 있다", () => {
  const bar = (who?: boolean) => reportBar({ tab: "report", screen: "week", state: "", printId: "report-print", ...(who ? { who } : {}) });
  expect(bar(true)).toMatch(/id="report-who"[^>]*>작성·수신 정보</);
  expect(bar()).not.toContain("report-who");
});
