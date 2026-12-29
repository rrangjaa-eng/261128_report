export interface LogEntry { madeAt: string; payDate: string; file: string; /** 서버에 먼저 적었지만 파일을 내려받은 것이 아직 확인되지 않음. 만든 것으로 세지 않는다. 이 브라우저 기록과 백업에는 들어가지 않는다. */ making?: true; items: { sig: string; tradeName: string; amount: number; /** 만들 때 서로 구분되지 않는 같은 지급이 모두 몇 건이었나(두 건 이상으로 나뉜 표에만). */ of?: number }[] }
export function logCut(at: string): string;
export function logId(e: LogEntry): string;
export function goodMade(v: unknown): boolean;
export function readLogs(input: unknown): LogEntry[];
export function mergeLogs(local: unknown, cloud: unknown): { merged: LogEntry[]; /** local 과 달라진 기록 수: 새로 더한 것과, 있던 기록이 더 채워진 것 */ changed: number };
