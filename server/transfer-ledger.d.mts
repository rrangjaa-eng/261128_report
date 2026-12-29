export interface LogEntry { madeAt: string; payDate: string; file: string; items: { sig: string; tradeName: string; amount: number; /** 만들 때 서로 구분되지 않는 같은 지급이 모두 몇 건이었나(두 건 이상으로 나뉜 표에만). */ of?: number }[] }
export function logCut(at: string): string;
export function goodMade(v: unknown): boolean;
export function readLogs(input: unknown): LogEntry[];
export function mergeLogs(local: unknown, cloud: unknown): { merged: LogEntry[]; added: number };
