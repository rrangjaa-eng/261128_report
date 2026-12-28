// server/planrow.mjs 의 타입(화면 TS 가 읽음).
export declare function tradeKey(v: unknown): string;
export type PlanOrigin =
  | { ok: true; code10: string; date: string; seq: string }
  | { ok: false; reason: "비고 없음" | "원전표 모양 아님" | "비고 거래처코드가 줄과 다름" | "원전표 날짜를 읽을 수 없음" };
export declare function planOriginOf(rmk: unknown, cdTrade: unknown): PlanOrigin;
export declare function planOriginKey(rmk: unknown, cdTrade: unknown): string | null;
export declare function planMonthOf(partKey: string): string | undefined;
export declare function planDue(r: Record<string, unknown>, ym: string | undefined): string | null;
export declare function planDirection(io: unknown): "in" | "out" | null;
export declare function planRowItem(r: Record<string, unknown>, partKey: string): string;
export declare function planItemIndex(listParts: unknown): (ym: string | undefined, code: string) => { io: string; name: string } | null;
export interface PlanNowLine { t: string; tn: string; f: string; io: string; d: string; a: number }
export declare function planLines(ext: unknown): {
  months: Record<string, { items: Record<string, string>; got: Record<string, true> }>;
  lines: Record<string, PlanNowLine>; noKey: number; at: string;
};
export declare function planMonthFirst(log: { months?: Record<string, string>; lines: Record<string, { h: [string, string, number][] }> }): Record<string, string>;
