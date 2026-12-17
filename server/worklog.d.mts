// server/worklog.mjs 의 타입(화면 TS 가 읽는 것만).
export declare const WORKLOG_MAX: number;
export declare function goodWorklog(v: unknown): boolean;
/** 배열이 아닌 객체인지(서버·화면·확장이 함께 쓰는 한 함수, 중복 계산 묶음 12-다). */
export declare const isObj: (v: unknown) => v is Record<string, unknown>;
