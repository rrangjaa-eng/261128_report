export interface LogEntry { madeAt: string; payDate: string; file: string; items: { sig: string; tradeName: string; amount: number }[] }
export function logCut(at: string): string;
export function readLogs(input: unknown): LogEntry[];
export function mergeLogs(local: unknown, cloud: unknown): { merged: LogEntry[]; added: number };
