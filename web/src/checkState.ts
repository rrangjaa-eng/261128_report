// 점검 상태 이름 한 곳. 화면마다 같은 상태를 다른 말로 부르지 않게.
export const CHECK_STATE = { ok: "통과", fail: "불일치", unknown: "미확인" } as const;
/** 불일치이지만 더 넓은 점검이 같은 줄을 이미 말하는 점검(calc/advice.ts insideOf). 불일치 수에 넣지 않는다. */
export const CHECK_INSIDE = "다른 점검에 포함";
