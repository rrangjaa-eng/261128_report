import { describe, expect, it } from "vitest";
import { guessType, setType, typeCounts, WORK_TYPES } from "./worktype";
import { emptyWorklog, type Entry, type Worklog } from "./model";
import { mergeWorklog } from "./store";

const NOW = "2099-01-05T01:00:00Z", LATER = "2099-01-06T01:00:00Z";
const en = (id: string, date: string, text: string, x: Partial<Entry> = {}): Entry => ({ id, date, area: "기타", text, qty: [], caseId: null, createdAt: NOW, updatedAt: NOW, ...x });
const wlOf = (...entries: Entry[]): Worklog => ({ ...emptyWorklog(), entries });
const t = (text: string, x: Partial<Entry> = {}, wl = wlOf()) => guessType({ text, ...x }, wl).type;

describe("업무 종류를 시스템이 묶음(사용자 2026-12-25)", () => {
  it("표현이 달라도 같은 일은 같은 종류", () => {
    const same: [string, string[]][] = [
      ["매출 세금계산서 발행", ["[26000] 가상전자 행사 매출세금계산서를 발행했다", "매출세금계산서발행_가상상사", "매출 세금계산서 발행·증빙 보관(가상상사)", "부가세 오류 세금계산서를 수정 발행했다", "부가세 포함 세금계산서를 재발행했다"]],
      ["매입 계산서·증빙 확인", ["기획1팀 매입세금계산서 수령 여부 확인 요청", "미수취 매입세금계산서를 업체에 발행 요청하도록 했다", "행사 증빙 수령 확인"]],
      ["법인카드 내역·영수증 정리", ["법인카드 구매 영수증 정리(6건)", "6월 법인카드 사용내역 등록을 전 직원에게 요청했다", "법인카드증빙 전체 수령"]],
      ["카드 결제·반출 지원", ["행사 대관비를 팀카드로 결제하도록 승인했다", "출장용 법인카드 반출 문의에 카드를 지정했다", "신한법인카드 선결제"]],
      ["급여·4대보험·퇴직연금", ["2월 급여대장 작성", "신규 입사자 4대보험 자격취득 신고(1명)", "퇴직연금서류수령", "연차신청서 입력 및 정리"]],
      ["정부 지원금 신청", ["인턴십 지원금 신청 보완서류(입금확인증) 재제출", "청년일자리도약장려금 참여신청용 4대보험 가입자명부를 제출했다"]],
      ["지급요청 확인·지급", ["페이먼트 2건을 반려하고 재등록을 안내했다", "이번 주 대량이체", "당일출금_기획2팀요청건"]],
      ["세금 신고", ["2분기 부가세 신고서와 납부서를 보고했다", "상반기 원천세 신고서 전달"]],
      ["자금계획·대표 보고", ["주간 자금보고서 작성·대표 결재 요청", "10월 월간보고서를 작성해 대표에게 보고했다"]],
    ];
    for (const [type, xs] of same) for (const x of xs) expect([x, t(x)]).toEqual([x, type]);
  });
  it("자동 초안은 글이 아니라 자료 종류로 정한다", () => {
    expect(t("장부 전표 4건 입력(전자세금계산서 4)", { drafts: [{ id: "초안|전표|2099-01-05", n: 4, made: "장부 전표 4건" }] })).toBe("전표 입력·장부 정리");
    expect(t("지급요청 대표 승인 2건(출금 완료 뒤)", { drafts: [{ id: "초안|대표 승인|2099-01-05", n: 2, made: "지급요청 2건" }] })).toBe("지급요청 확인·지급");
  });
  it("직접 쓴 일지에 근거로 붙인 초안은 쓴 글을 따른다", () => { expect(t("2월 급여대장 작성", { drafts: [{ id: "초안|전표|2099-01-05", n: 4 }] })).toBe("급여·4대보험·퇴직연금"); });
  it("맞는 말이 없으면 지어내지 않고 그 밖의 업무", () => { expect(guessType({ text: "가나다라" }, wlOf())).toEqual({ type: "그 밖의 업무", why: "맞는 단어 없음" }); });
  it("한 번 고치면 그 일지와 같은 표현이 모두 그 종류가 된다", () => {
    const wl = setType(wlOf(en("a", "2099-01-05", "가나다라 1차"), en("b", "2099-01-06", "가나다라 2차"), en("c", "2099-01-06", "마바사")), "a", "회의", LATER);
    expect(wl.entries.map((e) => guessType(e, wl).type)).toEqual(["회의", "회의", "그 밖의 업무"]);
  });
  it("고친 종류는 두 기기에서 고쳐도 나중 것이 남는다", () => {
    const base = wlOf(en("a", "2099-01-05", "가나다라")), x = setType(base, "a", "회의", NOW), y = setType(base, "a", "채용", LATER);
    for (const m of [mergeWorklog(x, y), mergeWorklog(y, x)]) expect(guessType({ text: "가나다라" }, m).type).toBe("채용");
  });
  it("기간 안 종류별 건수: 많은 것 먼저, 지운 일지·기간 밖은 뺌", () => {
    const wl = wlOf(en("a", "2099-01-05", "급여대장 작성"), en("b", "2099-01-06", "급여대장 수정"), en("c", "2099-01-06", "행사 회의 참석"), en("d", "2099-01-06", "급여", { deleted: true }), en("e", "2099-02-01", "급여"));
    expect(typeCounts(wl, "2099-01-01", "2099-01-31").map((x) => [x.type, x.entries.length])).toEqual([["급여·4대보험·퇴직연금", 2], ["회의", 1]]);
  });
  it("종류 이름은 겹치지 않는다", () => { expect(new Set(WORK_TYPES).size).toBe(WORK_TYPES.length); });
  it("실제 일지에서 잘못 묶이던 말", () => {
    const xs: [string, string][] = [["대표 보고 금요일 출금 고침", "자금계획·대표 보고"], ["위하고 전표정리_외상매출금입금", "전표 입력·장부 정리"], ["가상상사 부가세미수금 확인", "입금·미수 확인"],
      ["2025년 이자소득 원천징수영수증 발급(예금·대출)", "은행·대출·예금"], ["가상상사 현금영수증 발행 확인 요청", "매입 계산서·증빙 확인"], ["직원 1명 사직서 접수", "입퇴사 서류·증명서"], ["광고비 충전을 카드결제 요청과 증빙 공유로 처리", "카드 결제·반출 지원"]];
    for (const [x, type] of xs) expect([x, t(x)]).toEqual([x, type]);
  });
});
