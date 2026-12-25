// 업무 종류(사용자 2026-12-25 「업무의 종류를 카테고리화 해서 유사한 건은 같은 카테고리로 묶게」).
// 표현이 달라도 같은 일이면 한 종류로 묶는다. 분야(area.ts)는 보고서의 큰 갈래, 종류는 「무슨 일을 했나」.
// 저장하지 않고 그때그때 판단한다: 지난 일지도 같은 규칙으로 묶이고, 규칙이나 고친 표현이 바뀌면 함께 바뀐다.
// 규칙은 2026년 실제 일지 1,000건에 대어 보고 다듬었다. 외부 AI 없이 규칙으로만.
import { phraseKey } from "./area";
import type { Entry, Worklog } from "./model";

export const WORK_TYPES = ["매출 세금계산서 발행", "매입 계산서·증빙 확인", "법인카드 내역·영수증 정리", "카드 결제·반출 지원", "지급요청 확인·지급", "입금·미수 확인",
  "은행·대출·예금", "전표 입력·장부 정리", "자금계획·대표 보고", "세금 신고", "사업·기타소득 확인증", "연말정산", "급여·4대보험·퇴직연금", "입퇴사 서류·증명서", "채용", "정부 지원금 신청",
  "구매·대관·계약", "사무실·차량·보험", "회사 서류 발급·제출", "내부 절차·교육·안내", "회의", "그 밖의 업무"] as const;
export type WorkType = (typeof WORK_TYPES)[number];
export interface TypeGuess { type: WorkType; why: string }

/** 앞 줄이 먼저다: 좁은 일(지원금 서류의 「4대보험」·「입금확인증」)을 넓은 말보다 앞에 둔다. */
const RULES: [WorkType, RegExp][] = [
  ["자금계획·대표 보고", /대표 보고|주간\s?보고|자금\s?현황/],
  ["전표 입력·장부 정리", /전표\s?정리/],
  ["정부 지원금 신청", /지원금|장려금|인턴십|일경험|고용안정|지원사업/],
  ["연말정산", /연말정산|간소화\s?자료|인적공제/],
  ["매입 계산서·증빙 확인", /매입\s?(?:세금)?\s?계산서|매입매출|미수취/],
  ["매출 세금계산서 발행", /계산서/],
  ["입금·미수 확인", /미수금/],
  ["은행·대출·예금", /(?:이자|금융)소득/],
  ["세금 신고", /부가세|원천세|법인세|지방세|세무\s?조정|결산조정|세무\s?(?:대리인|법인|자료)|가산세|W-8BEN/i],
  ["사업·기타소득 확인증", /사업소득|기타소득|(?<!참여|입금|이수)확인증/],
  ["급여·4대보험·퇴직연금", /급여|보수총액|대\s?보험|고용보험|건강보험|퇴직연금|퇴직금|연차|휴가|휴직|상여|근로시간 단축/],
  ["채용", /채용|지원자|잡코리아|원픽|이력서|면접|헤드헌팅/],
  ["입퇴사 서류·증명서", /근로계약|재직증명|경력증명|입사|퇴사|사직서|연봉|명함|인사기록|원천징수영수증/],
  ["법인카드 내역·영수증 정리", /카드(?!\s?결제).{0,10}(?:내역|영수증|증빙|등록|청구|명세)|이용내역|청구명세/],
  ["카드 결제·반출 지원", /카드|키인|선결제/],
  ["구매·대관·계약", /구매|주문|발주|대관|견적|배송|택배|호텔|행사장|기념품|경품|트로피|물품|기프티콘|장바구니/],
  ["지급요청 확인·지급", /페이먼트|지급|스피커비|선입금|잔금|계약금|출금|이체|송금/],
  ["입금·미수 확인", /입금|미수|외화|인보이스|수금/],
  ["은행·대출·예금", /대출|예금|통장|잔액증명|기술보증|신용보증|이자|은행/],
  ["매입 계산서·증빙 확인", /증빙|영수증/],
  ["전표 입력·장부 정리", /전표|장부|분개|원장/],
  ["자금계획·대표 보고", /자금\s?(?:현황|보고|계획)|보고서|보고자료|비즈니스 리뷰|\bBR\b|결산자료|경영관리|대표 보고|월간 보고|지출 관리|예산/],
  ["사무실·차량·보험", /사무실|캐피탈|임차료|임대료|공유오피스|차량|보험|비품|명절|선물|건강검진/],
  ["회사 서류 발급·제출", /등기부|재무제표|사업자등록|인감|위임장|날인|직인|주주명부|중소기업|신용(?:평가|등급)|공급사|등록서류|법인 서류/],
  ["회의", /회의|미팅/],
  ["내부 절차·교육·안내", /공지|절차|양식|인트라넷|의무교육|규정|연구노트|연구소|협업|매뉴얼|전사/],
  ["지급요청 확인·지급", /결제|정산/],
];

type Target = Pick<Entry, "text"> & Partial<Pick<Entry, "drafts">>;
export function guessType(e: Target, wl: Pick<Worklog, "typeLearn">): TypeGuess {
  const learnt = wl.typeLearn?.[phraseKey(e.text)];
  if (learnt) return { type: learnt.type, why: "전에 고친 같은 표현" };
  // 초안 그대로 만든 일지만 자료 종류로. 직접 쓴 일지에 근거로 붙인 초안(made 없음)은 쓴 글을 따른다.
  const made = e.drafts?.find((d) => d.made)?.id;
  if (made) return { type: made.startsWith("초안|전표|") ? "전표 입력·장부 정리" : "지급요청 확인·지급", why: "전표·승인 기록" };
  for (const [type, re] of RULES) { const m = re.exec(e.text); if (m) return { type, why: `「${m[0].length > 12 ? `${m[0].slice(0, 11)}…` : m[0]}」` }; }
  return { type: "그 밖의 업무", why: "맞는 단어 없음" };
}

/** 종류 고치기: 그 일지의 표현을 기억해 같은 표현의 일지가 모두 그 종류가 된다. */
export function setType(wl: Worklog, entryId: string, type: WorkType, now: string): Worklog {
  const key = phraseKey(wl.entries.find((x) => x.id === entryId)?.text ?? "");
  if (!key || wl.typeLearn?.[key]?.type === type) return wl;
  return { ...wl, typeLearn: { ...(wl.typeLearn ?? {}), [key]: { type, at: now } } };
}

/** 기간 안에 한 일을 종류별로. 많은 것 먼저, 같으면 WORK_TYPES 순서. */
export function typeCounts(wl: Worklog, start: string, end: string): { type: WorkType; entries: Entry[] }[] {
  const by = new Map<WorkType, Entry[]>();
  for (const e of wl.entries) if (!e.deleted && e.date >= start && e.date <= end) { const { type } = guessType(e, wl), g = by.get(type); if (g) g.push(e); else by.set(type, [e]); }
  return [...by].map(([type, entries]) => ({ type, entries })).sort((a, b) => b.entries.length - a.entries.length || WORK_TYPES.indexOf(a.type) - WORK_TYPES.indexOf(b.type));
}
