/** 원자료 한 칸을 글자로 읽는다. 없는 값은 빈칸, 코드 앞의 0은 그대로 둔다. */
export const str = (v) => (v === null || v === undefined ? "" : String(v).trim());
