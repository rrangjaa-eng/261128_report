import { describe, expect, it } from "vitest";
import type { JournalLine } from "./journal";
import { parseProjects, projectResults } from "./projects";
import { line } from "./testdata";

// 지급 요청 ↔ 장부 잇기의 성질: 예시 하나하나가 아니라, 어떤 장부·요청이 와도 지켜야 하는 것(2026-12-29).
// 가짜 장부를 정해진 씨앗으로 많이 만들어 본다. 실패하면 씨앗 번호로 같은 장부를 다시 만들 수 있다.
const TRADES = ["을", "병", "정"], NETS = [300, 500], P = parseProjects([{ 번호: "1", 행사명: "[P1]가", 행사일: "2026-11-25" }]).items;
type Pay = Record<string, string>;
function make(seed: number) {
  let s = seed;
  const n = (k: number) => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor((s / 2147483648) * k); };
  const ls: JournalLine[] = [], pays: Pay[] = [];
  let v = 0;
  const put = (d: number, no: number, acct: string, dr: number, cr: number, who: string) => ls.push({ ...line(`202611${String(d).padStart(2, "0")}`, String(no).padStart(5, "0"), acct, dr, cr), projectCode: "P1", tradeName: who, tradeCode: `C${who}`, accountName: "" });
  /** 거래처마다 살아 있는 전표의 요청액 합(부가세 넣어). */
  const live = new Map<string, number>();
  for (let i = 0, c = 1 + n(5); i < c; i++) {
    const who = TRADES[n(3)]!, acct = n(2) ? "45500" : "81100", nets = n(4) ? [NETS[n(2)]!] : NETS, d = 1 + n(12), no = ++v, sum = nets.reduce((a, x) => a + x * 1.1, 0), hasLiab = n(4) > 0;
    for (const x of nets) put(d, no, acct, x, 0, who);
    if (hasLiab) put(d, no, "25300", 0, Math.round(sum), who);
    const end = n(4);
    if (end === 0) { const no2 = ++v, d2 = d + 1 + n(6); for (const x of nets) put(d2, no2, acct, -x, 0, who); if (hasLiab) put(d2, no2, "25300", 0, -Math.round(sum), who); }
    else { live.set(who, (live.get(who) ?? 0) + Math.round(sum)); if (end === 1 && hasLiab) put(d + 1 + n(8), ++v, "25300", Math.round(sum), 0, who); }
  }
  for (let i = 0, c = 1 + n(6); i < c; i++) {
    const who = n(6) ? TRADES[n(3)]! : "모르는 이름";
    pays.push({ 번호: String(i + 1), 행사명: "[P1]가", 파트너: who, 금액: String(Math.round(NETS[n(2)]! * 1.1)), 등록일: "2026-11-05", ...(n(2) ? { 사장님승인: "수락완료" } : {}) });
  }
  return { ls, pays, live, mix: <T,>(xs: readonly T[]) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = n(i + 1); [a[i], a[j]] = [a[j]!, a[i]!]; } return a; } };
}
const run = (ls: JournalLine[], pays: Pay[]) => {
  const r = projectResults(ls, P, pays, "20261130"), p = r.projects.find((x) => x.code === "P1")!;
  const left = new Map<string, string>();   // 요청 → 못 이은 까닭
  for (const q of p.pending.items) if (!q.liab && !q.ahead) left.set(q.id, "승인 전, 장부에 없음");
  for (const q of r.stalePayments) left.set(q.id, "승인 끝남, 못 찾음");
  for (const id of p.ambiguous) left.set(id, "확인 필요");
  return { r, left };
};
const SEEDS = Array.from({ length: 3000 }, (_, i) => i + 1);

describe("지급 요청 ↔ 장부 잇기가 늘 지키는 것", () => {
  it("요청이 적힌 순서를 섞어도 못 이은 요청의 건수·금액이 같다", () => {
    const bad: string[] = [];
    for (const seed of SEEDS) {
      const { ls, pays, mix } = make(seed);
      const sum = (xs: Pay[]) => { const { left } = run(ls, xs), by = new Map(xs.map((x) => [`pay:n${x.번호}`, x.금액])); return JSON.stringify([...left].map(([id, why]) => `${why} ${by.get(id)}`).sort()); };
      const a = sum(pays);
      for (let k = 0; k < 3; k++) if (sum(mix(pays)) !== a) { bad.push(String(seed)); break; }
    }
    expect(bad.slice(0, 20)).toEqual([]);
  });
  it("전표 하나를 두 번 쓰지 않는다: 이은 요청 금액의 합이 살아 있는 전표 금액을 넘지 않는다", () => {
    const bad: string[] = [];   // 장부에 없는 이름은 거래처를 모르는 것이라 전체 합으로만 본다
    for (const seed of SEEDS) {
      const { ls, pays, live } = make(seed), { r, left } = run(ls, pays), lines = r.matched.map((m) => m.line);
      const all = pays.filter((x) => !left.has(`pay:n${x.번호}`)), total = (xs: Pay[]) => xs.reduce((a, x) => a + Number(x.금액), 0);
      const over = TRADES.some((t) => ls.some((l) => l.tradeName === t) && total(all.filter((x) => x.파트너 === t)) > (live.get(t) ?? 0)) || total(all) > [...live.values()].reduce((a, x) => a + x, 0);
      if (over || new Set(lines).size !== lines.length) bad.push(String(seed));
    }
    expect(bad.slice(0, 20)).toEqual([]);
  });
});
