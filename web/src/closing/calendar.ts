// 신고 일정(앞으로 1년): 12월 결산 법인이 해마다 챙기는 세금 신고·납부 기한. 기한이 쉬는 날이면 다음 영업일(결산일 12/31 은 기한이 아니라 옮기지 않음).
// 금액은 「납부 일정」 표에 있고, 여기는 언제 무엇을 해야 하는지만 보인다. 원천세는 반기 납부 회사 기준(매달 내는 회사는 다음 달 10일).
import { dueOn, holidaysKnown } from "../calc/bizday";
import { pctT, wonT } from "../calc/money";
import { agmDay, corpLocalDue, corpLocalRate, corpTaxDue, interimDue, interimMin, vatDueDate, whtDueDate } from "./rules";

export interface Filing { date: string; what: string; plain: string; who: "세무사" | "회사" }
const biz = (y: number, m: number, d: number) => dueOn(`${y}${String(m).padStart(2, "0")}${String(d).padStart(2, "0")}`);

/** y 해에 돌아오는 기한(12월 결산, 원천세 반기 납부). */
function yearly(y: number, halfYearWht: boolean): Filing[] {
  const out: Filing[] = [
    { date: vatDueDate(`${y}01`), what: `부가세 ${y - 1}년 2기 확정 신고·납부`, plain: `${y - 1}년 10~12월 매출·매입의 부가세를 신고하고 납부합니다.`, who: "세무사" },
    { date: biz(y, 3, 10), what: `${y - 1}년 근로·사업·퇴직소득 지급명세서 제출, 연말정산 신고`, plain: "지난해 준 급여·프리랜서 대금을 개인별로 알리는 서류입니다. 늦으면 가산세가 붙습니다.", who: "세무사" },
    { date: corpTaxDue(y - 1), what: `${y - 1}년 법인세 신고·납부`, plain: "결산을 끝내 법인세를 신고하고 납부합니다.", who: "세무사" },
    { date: agmDay(y - 1), what: `${y - 1}년 정기 주주총회`, plain: "주주총회에서 재무제표와 배당을 정합니다(결산일부터 3달 안, 쉬는 날이면 그 전 영업일).", who: "회사" },
    { date: vatDueDate(`${y}04`), what: `부가세 ${y}년 1기 예정 신고·납부`, plain: `${y}년 1~3월 부가세입니다.`, who: "세무사" },
    { date: corpLocalDue(y - 1), what: `${y - 1}년 법인지방소득세 신고·납부`, plain: `법인세의 ${pctT(corpLocalRate(y - 1))}를 구청에 따로 신고하고 납부합니다.`, who: "세무사" },
    { date: vatDueDate(`${y}07`), what: `부가세 ${y}년 1기 확정 신고·납부`, plain: `${y}년 4~6월 부가세입니다.`, who: "세무사" },
    { date: interimDue(y), what: `${y}년 법인세 중간예납`, plain: `올해 법인세의 절반쯤을 미리 납부합니다(작년 세금 기준, ${wonT(interimMin(y))} 미만이면 없음).`, who: "세무사" },
    { date: vatDueDate(`${y}10`), what: `부가세 ${y}년 2기 예정 신고·납부`, plain: `${y}년 7~9월 부가세입니다.`, who: "세무사" },
    { date: `${y}1231`, what: `${y}년 결산일`, plain: "올해 비용으로 반영할 것(상여·대손충당금 등)은 이날까지 정해져 장부에 들어가야 합니다.", who: "회사" },
  ];
  if (halfYearWht) out.push(
    { date: whtDueDate(`${y}01`), what: `원천세 ${y - 1}년 하반기 신고·납부`, plain: `${y - 1}년 7~12월 급여·프리랜서 대금에서 뗀 세금을 한 번에 납부합니다.`, who: "세무사" },
    { date: whtDueDate(`${y}07`), what: `원천세 ${y}년 상반기 신고·납부`, plain: `${y}년 1~6월 급여·프리랜서 대금에서 뗀 세금을 한 번에 납부합니다.`, who: "세무사" });
  return out;
}

/** asOf(YYYYMMDD) 다음 날부터 1년 안의 기한, 가까운 순서. */
export function filingCalendar(asOf: string, halfYearWht = true): Filing[] {
  const y = +asOf.slice(0, 4);
  const end = `${y + 1}${asOf.slice(4)}`;
  // 공휴일 표가 아직 없는 해의 기한은 토·일만 옮긴 날짜라 그렇다고 적는다(해마다 bizday.ts 에 더함, ROUTINE 매년).
  const noted = (f: Filing): Filing => (holidaysKnown(+f.date.slice(0, 4)) || f.who === "회사" ? f : { ...f, plain: `${f.plain} (${f.date.slice(0, 4)}년 공휴일 표가 아직 없어 토·일만 옮긴 날짜입니다.)` });
  return [...yearly(y, halfYearWht), ...yearly(y + 1, halfYearWht)].filter((f) => f.date > asOf && f.date <= end).map(noted).sort((a, b) => a.date.localeCompare(b.date) || a.what.localeCompare(b.what));
}
