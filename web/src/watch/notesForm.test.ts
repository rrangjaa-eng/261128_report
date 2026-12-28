import { describe, expect, it } from "vitest";
import { idNotesFields, notesFormHtml, notesFromFields, notesProblems, saveNotes, writeNotesKind } from "./notesForm";
import { memoryBackend } from "../localstore";
import { WATCH_NOTES } from "../calc/watch";
import { readWatchNotes, type WatchNotes } from "../calc/watch";

const E: WatchNotes = { subsidy: [], leave: [], giftAcct: [], giftStock: [] };
const sub = (subsidy: WatchNotes["subsidy"]): WatchNotes => ({ ...E, subsidy });

describe("경영 살핌 정부지원금 조건 직접 넣는 칸", () => {
  it("입력 칸 값(달 2026-03·날 2027-02-28)을 저장 꼴(YYYYMM·YYYYMMDD)로, 꼴 검사는 readWatchNotes 한 곳", () => {
    const n = notesFromFields("subsidy", [
      { name: " 청년 일자리 ", start: "2026-03", until: "2027-02-28", terms: "6개월 고용 유지" },
      { name: "", start: "2026-01", until: "", terms: "이름 없는 줄은 버림" },
      { name: "두루누리", start: "", until: "2026-02-30", terms: "" },
    ]);
    expect(n).toEqual([
      { name: "청년 일자리", start: "202603", until: "20270228", terms: "6개월 고용 유지" },
      { name: "두루누리", start: "", until: "", terms: "" },   // 달력에 없는 날은 빈 칸
    ]);
    expect(readWatchNotes(sub(n as WatchNotes["subsidy"])).subsidy).toEqual(n);
  });

  it("넣은 값이 입력 칸에 그대로 돌아오고(달·날 꼴), 줄마다 지우기, 줄 더하기·저장 단추가 있다", () => {
    const h = notesFormHtml("subsidy", sub([{ name: "청년 <일자리>", start: "202603", until: "20270228", terms: "유지" }]));
    expect(h).toContain('value="청년 &lt;일자리&gt;"');
    expect(h).toContain('type="month"');
    expect(h).toContain('value="2026-03"');
    expect(h).toContain('type="date"');
    expect(h).toContain('value="2027-02-28"');
    expect((h.split("<template")[0]!.match(/data-wn-row/g) ?? []).length).toBe(1);
    expect(h).toContain("data-wn-del");
    expect(h).toContain("data-wn-add");
    expect(h).toMatch(/<button[^>]*type="submit"[^>]*>저장/);
  });

  it("넣은 것이 없으면 빈 줄 하나", () => {
    expect((notesFormHtml("subsidy", E).split("<template")[0]!.match(/data-wn-row/g) ?? []).length).toBe(1);
  });

  it("못 읽는 칸은 버리지 않고 막는다: 이름 없이 다른 칸만 넣은 줄, 달·날 꼴이 틀린 칸(빈 줄은 괜찮음)", () => {
    expect(notesProblems("subsidy", [
      { name: "", start: "", until: "", terms: "" },
      { name: "", start: "2026-03", until: "", terms: "유지" },
      { name: "가", start: "2026.3", until: "", terms: "" },
      { name: "나", start: "", until: "2026-02-30", terms: "" },
      { name: "다", start: "2026-03", until: "2027-02-28", terms: "" },
    ])).toEqual([
      { row: 1, field: "name", why: "「지원금」 칸을 넣어 주세요." },
      { row: 2, field: "start", why: "「받기 시작」 칸은 2026-03 꼴로 넣어 주세요." },
      { row: 3, field: "until", why: "「유지 기한」 칸은 달력에 있는 날(2027-02-28 꼴)로 넣어 주세요." },
    ]);
  });

  it("다시 그려도 적던 묶음을 통째로 지키게 이름(data-hold)이 있고, 막 저장했으면 「저장했습니다」", () => {
    expect(notesFormHtml("subsidy", E)).toContain('data-hold="wn-subsidy"');
    expect(notesFormHtml("subsidy", E, { msg: "저장했습니다." })).toContain("저장했습니다.");
  });

  it("저장된 조건을 못 읽었으면(null) 입력 표 대신 안내만: 빈 표로 저장해 지우지 않게", () => {
    const h = notesFormHtml("subsidy", null);
    expect(h).not.toContain("data-wn-form");
    expect(h).toContain("읽지 못해");
  });

  it("저장 순서: 쓰기가 끝난 뒤에만 저장됨 표시·다시 계산, 쓰기 실패면 둘 다 안 함", async () => {
    const log: string[] = [];
    const n = E;
    const okRun = await saveNotes("subsidy", n.subsidy, [], { write: async () => { log.push("write"); }, refresh: async () => { log.push("refresh"); }, done: () => log.push("done"), fail: () => log.push("fail") });
    expect(okRun).toBe(true);
    expect(log).toEqual(["write", "done", "refresh"]);
    log.length = 0;
    const bad = await saveNotes("subsidy", n.subsidy, [], { write: async () => { throw new Error("QuotaExceededError"); }, refresh: async () => { log.push("refresh"); }, done: () => log.push("done"), fail: () => log.push("fail") });
    expect(bad).toBe(false);
    expect(log).toEqual(["fail"]);
  });
  it("덜 넣은 달·날 칸(브라우저가 빈 값으로 주는 것)은 빈 칸으로 넘기지 않고 막는다", () => {
    expect(notesProblems("subsidy", [{ name: "가", start: "?", until: "", terms: "" }])[0]?.field).toBe("start");
    expect(notesProblems("subsidy", [{ name: "가", start: "", until: "?", terms: "" }])[0]?.field).toBe("until");
  });
  it("다른 종류도 같은 틀: 연차는 숫자 칸(0 이상), 경품 계정은 고르는 칸(보기에 없는 저장 값도 남김), 종류는 form 에 적힘", () => {
    expect(notesFromFields("leave", [{ dept: "행사1팀", days: "12.5", asOf: "2026-12-01" }, { dept: "", days: "", asOf: "" }])).toEqual([{ dept: "행사1팀", days: 12.5, asOf: "20261201" }]);
    expect(notesProblems("leave", [{ dept: "가", days: "-1", asOf: "" }, { dept: "나", days: "?", asOf: "" }]).map((x) => x.why))
      .toEqual(["「남은 연차(일)」 칸은 0 이상 숫자로 넣어 주세요.", "「남은 연차(일)」 칸은 0 이상 숫자로 넣어 주세요."]);
    const h = notesFormHtml("leave", { ...E, leave: [{ dept: "행사1팀", days: 3, asOf: "" }] });
    expect(h).toContain('data-wn-kind="leave"');
    expect(h).toContain('type="number"');
    expect(h).toContain('value="3"');
    const g = notesFormHtml("giftAcct", { ...E, giftAcct: [{ code: "84801" }, { code: "99999" }] }, { options: [{ value: "84801", label: "행사진행비 · 상품권" }, { value: "84802", label: "행사진행비 · 경품" }] });
    expect(g).toMatch(/<select name="code"[^>]*>/);
    expect(g).toContain('<option value="84801" selected>행사진행비 · 상품권</option>');
    expect(g).toContain('<option value="99999" selected>99999(장부에 없음)</option>');
    expect(notesProblems("giftStock", [{ asOf: "", amount: "1000", memo: "" }])[0]).toEqual({ row: 0, field: "asOf", why: "「확인한 날」 칸을 넣어 주세요." });
  });

  it("한 종류 저장은 저장 직전 값에 그 종류만 바꿔 쓴다(화면이 들고 있던 옛 값으로 다른 종류를 덮지 않음)", async () => {
    const b = memoryBackend();
    await b.set(WATCH_NOTES, { giftAcct: [{ code: "81100" }] });
    await writeNotesKind(b, "giftStock", [{ asOf: "20261201", amount: 5000, memo: "" }]);
    const got = await b.get(WATCH_NOTES) as Record<string, unknown>;
    expect(got.giftAcct).toEqual([{ code: "81100" }]);
    expect(got.giftStock).toMatchObject([{ asOf: "20261201", amount: 5000, memo: "" }]);
  });
  describe("고친 줄만 저장한다(사용자 2026-12-28 「둘 다 고치기」): 다른 탭·다른 PC에서 넣은 줄을 지우지 않게", () => {
    const L = (dept: string, days: number, id?: string) => ({ dept, days, asOf: "", ...(id ? { id } : {}) });
    const stored = async (b: ReturnType<typeof memoryBackend>) => readWatchNotes(await b.get(WATCH_NOTES)).leave.map((x) => [x.dept, x.days]);
    const open = async (...rows: ReturnType<typeof L>[]) => { const b = memoryBackend(); await b.set(WATCH_NOTES, { leave: rows }); return b; };
    it("저장본의 줄 이름(id)을 읽고, 입력 표에 실었다가 그대로 돌려준다(이름 없는 예전 줄은 내용이 이름)", () => {
      expect(readWatchNotes({ leave: [L("가", 1, "x")] }).leave).toEqual([L("가", 1, "x")]);
      const h = notesFormHtml("leave", { ...E, leave: [L("가", 1, "x"), L("나", 2)] });
      expect(h).toContain('data-wn-id="x"'); expect(h).toContain('data-wn-id="나|2|"');
      expect(notesFromFields("leave", [{ dept: "가", days: "5", asOf: "", id: "x" }])).toEqual([L("가", 5, "x")]);
    });
    it("새로 적은 줄에는 저장할 때 새 이름을 붙이고, 빈 줄과 이미 이름이 있는 줄은 그대로", () => {
      const rows: Record<string, string>[] = [{ dept: "가", days: "5", asOf: "", id: "x" }, { dept: "", days: "", asOf: "" }, { dept: "나", days: "2", asOf: "" }];
      const got = idNotesFields("leave", rows);
      expect(got.slice(0, 2)).toEqual(rows.slice(0, 2));
      expect(got[2]).toEqual({ ...rows[2], id: expect.stringMatching(/./) });
    });
    // 이름이 내용이면 두 PC가 우연히 같은 값을 넣은 두 줄이 한 줄이 되고, 한쪽이 고치면 다른 쪽 줄이 사라진다(코드 검토 2026-12-28).
    it("같은 내용을 두 번 새로 적어도 이름은 서로 다르다", () => {
      const add = () => idNotesFields("giftAcct", [{ code: "84801" }, { code: "84801" }]).map((r) => r.id);
      expect(new Set([...add(), ...add()]).size).toBe(4);
    });
    it("화면을 연 뒤 다른 탭에서 더한 줄·고친 줄은 남고, 지운 줄만 지운다", async () => {
      const was = [L("가", 1, "a"), L("나", 2, "b"), L("다", 3, "c")], b = await open(L("가", 1, "a"), L("나", 20, "b"), L("다", 3, "c"), L("라", 4, "d"));
      await writeNotesKind(b, "leave", [L("가", 10, "a"), L("나", 2, "b"), L("마", 5, "e")], was);   // 가를 고치고, 다를 지우고, 마를 더함
      expect(await stored(b)).toEqual([["가", 10], ["나", 20], ["라", 4], ["마", 5]]);
    });
    it("고친 줄은 다른 탭에서 지웠어도 남고, 안 고친 줄은 되살리지 않는다", async () => {
      const b = await open();
      await writeNotesKind(b, "leave", [L("가", 10, "a"), L("나", 2, "b")], [L("가", 1, "a"), L("나", 2, "b")]);
      expect(await stored(b)).toEqual([["가", 10]]);
    });
    it("이름 없는 예전 줄을 고치면 그 줄이 바뀌고(둘로 늘지 않음) 처음 이름을 지닌다", async () => {
      const b = await open(L("가", 1));
      await writeNotesKind(b, "leave", [L("가", 7, "가|1|")], [L("가", 1, "가|1|")]);
      expect(readWatchNotes(await b.get(WATCH_NOTES)).leave).toEqual([L("가", 7, "가|1|")]);
    });
  });
  it("숫자 칸: 브라우저가 받는 1e3·.5 는 받고, 음수는 막는다", () => {
    expect(notesProblems("leave", [{ dept: "가", days: "1e3", asOf: "" }])).toEqual([]);
    expect(notesProblems("leave", [{ dept: "가", days: ".5", asOf: "" }])).toEqual([]);
    expect(notesProblems("leave", [{ dept: "가", days: "-1", asOf: "" }])[0]?.field).toBe("days");
  });
});
