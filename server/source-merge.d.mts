interface Part { at: string; put?: string; rows: unknown[]; info?: Record<string, string | number> }
interface Source { label: string; at?: string; parts: Record<string, Part>; removed?: Record<string, string> }
type Sources = Record<string, Source>;
export function stamp(p: Part | undefined): string;
export function newestAt(s: Source | undefined): string;
export function partYear(key: string): number;
export function keepsYear(y: number | null, last: number): boolean;
export function sigText(s: Source | undefined): string;
export function mergeSource<T extends Source>(sent: T, latest: T): { source: T; kept: number };
export function mergeUploaded<T extends Source>(sent: T, latest: T): { source: T; kept: number };
export function mergeSources<T extends Sources>(sent: { extension: T; uploads: T }, latest: { extension: T; uploads: T }): { extension: T; uploads: T; kept: string[] };
export const SIG_LEN: number;
export function restoredSources<T extends Sources>(target: T, current: T, at: string, side: "extension" | "uploads"): T;
