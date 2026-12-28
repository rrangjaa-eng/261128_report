// 서울 날짜·시각 한 곳(연도 넘어갈 때 점검 다). 서버(Cloud Run)는 UTC 로 돌므로 날짜·파일 이름은 모두 이것으로 서울 기준으로 만든다.

/** 서울 시각을 UTC 꼴로 적은 글 "YYYY-MM-DDTHH:MM:SS.sssZ"(앞 23자까지 서울 날짜·시각). */
export const seoulStamp = (now) => new Date(now.getTime() + 9 * 3600 * 1000).toISOString();
/** 버킷 파일 이름에 쓰는 서울 시각 "YYYY-MM-DDTHH-MM-SS-sss". */
export const seoulFileStamp = (now) => seoulStamp(now).slice(0, 23).replace(/[:.]/g, "-");
/** 서울 날짜 "YYYY-MM-DD". */
export const seoulIso = (now) => seoulStamp(now).slice(0, 10);
/** 서울 날짜 "YYYYMMDD". */
export const seoulYmd = (now) => seoulIso(now).replace(/-/g, "");
