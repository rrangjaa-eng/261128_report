type Stamp = {at: string; del?: boolean};
type Stamps = Record<string,Stamp>;
type Dict = Record<string,unknown>;
export function pickSide(lv: unknown, ls: Stamp | undefined, cv: unknown, cs: Stamp | undefined): "local" | "cloud";
export function mergeCells(local: Dict, cloud: Dict, prefix: string, lt: Stamps, ct: Stamps, times: Stamps, restoreAt?: string): number;
export function payoutMembers(checks: unknown): Dict;
export function mergePayouts(local: unknown, cloud: unknown, lt: Stamps, ct: Stamps, times: Stamps): Record<string,{off:string[];add:string[]}>;
export function mergeStamped<T extends {savedAt?: Stamps; settings?: Dict; checkFixes?: Dict; reportEdits?: Dict}>(sent: T, latest?: unknown): T;
