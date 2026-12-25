// 거래처 저절로 잇기(판단 구조 3단계, 사용자 카드 2026-12-25 「스스로 끝내기」 (나)).
// 인트라넷 지급 요청에는 거래처코드가 없다. 이름으로 코드가 하나로 정해지지 않을 때만, 요청의 프로젝트 코드와 금액으로 장부 원가 줄을 찾아
// 그 줄들이 2건 이상이고 모두 한 거래처코드이면 그 코드로 잇는다. 1건뿐이거나 갈리면 잇지 않고 물어본다(1건은 지난 자료에서 106곳 중 5곳이 틀렸다).
// 같은 전표를 다른 거래처의 요청도 설명하면 근거로 세지 않는다(남의 전표로 잇지 않게).
// 저장하지 않는다: 자료가 바뀔 때마다 다시 판단하므로 근거가 사라지면 저절로 풀린다. 본인이 이은 것이 늘 먼저다.
// 계산에 쓰는 연결은 이 파일의 tradeLinksFor 한 곳에서만 만든다(본인 것만 쓰는 계산이 남으면 화면마다 숫자가 달라진다).
import { isCost } from "./accounts";
import type { JournalLine, RawRow } from "./journal";
import { tradeKey } from "./keys";
import { parseLooseAmount } from "./money";
import { payProject } from "./payments";
import { isCardPay } from "./payreq";
import { plValue } from "./profit";
import { fitsPay } from "./projects";
import { str } from "./str";
import { buildTradeIndex, normTradeName, resolveTrade, type TradeLinks } from "./trades";
import { withholdOf } from "../closing/rules";

export interface AutoTradeInput {
  payments: readonly RawRow[]; projects: { code: string; proNum: string }[];
  lines: JournalLine[]; prevLines: JournalLine[] | null;
  /** 자금계획 줄(이름 → 코드 표에 함께 씀) */
  plan: { tradeCode: string; tradeName: string }[];
  /** 본인이 이은 것 */
  links: TradeLinks; year: number;
}
/** n = 근거 건수(서로 다른 요청과 서로 다른 전표 줄 중 적은 쪽), tradeName = 장부에 적힌 거래처 이름. */
export interface AutoTradeLink { code: string; tradeName: string; n: number }

/** 스스로 이을 때 필요한 최소 근거 건수. */
export const AUTO_TRADE_MIN = 2;
/** 여러 사람을 한 코드에 묶어 둔 거래처: 한 요청 거래처의 답이 될 수 없다(반대 근거로는 센다). */
const POOLED = /^(사업소득|기타소득)$/;

/** 저절로 이을 거래처: 인트라넷에 적힌 이름 → 위하고 거래처코드와 근거 건수. */
export function autoTradeLinks(inp: AutoTradeInput): Record<string, AutoTradeLink> {
  const idx = buildTradeIndex(inp.lines, inp.plan, inp.links), all = inp.prevLines?.length ? buildTradeIndex([...inp.prevLines, ...inp.lines], inp.plan, inp.links) : idx;
  const open = new Map<string, { name: string; pays: RawRow[] }>();
  for (const p of inp.payments) {
    const name = str(p.파트너), n = normTradeName(name);
    if (!n || isCardPay(name) || resolveTrade(idx, name).status === "ok") continue;
    (open.get(n) ?? open.set(n, { name, pays: [] }).get(n)!).pays.push(p);
  }
  if (!open.size) return {};
  const byProject = new Map<string, JournalLine[]>();
  for (const l of [...(inp.prevLines ?? []), ...inp.lines]) if (l.projectCode && isCost(l.account)) (byProject.get(l.projectCode) ?? byProject.set(l.projectCode, []).get(l.projectCode)!).push(l);
  const w = withholdOf(inp.year), out: Record<string, AutoTradeLink> = {};
  // 프로젝트마다 요청들(누가·얼마·이름으로 정해진 코드). 전표 하나를 다른 거래처 요청도 설명하면 누구 것인지 모르므로 근거로 세지 않는다.
  const asked = new Map<string, { n: string; amount: number; code: string }[]>();
  for (const p of inp.payments) {
    const n = normTradeName(str(p.파트너)), amount = parseLooseAmount(p.금액), code = payProject(p, inp.projects).code;
    if (!n || !amount || !code || isCardPay(str(p.파트너))) continue;
    const r = resolveTrade(all, str(p.파트너));
    (asked.get(code) ?? asked.set(code, []).get(code)!).push({ n, amount, code: r.status === "ok" ? r.code ?? "" : "" });
  }
  const shared = (l: JournalLine, n: string) => (asked.get(l.projectCode ?? "") ?? []).some((q) => q.n !== n && (!q.code || tradeKey(q.code) === tradeKey(l.tradeCode)) && fitsPay(plValue(l), q.amount, w));
  for (const [n, { name, pays }] of open) {
    const sure = new Map<string, { reqs: number; lines: Set<JournalLine> }>(), answers: Set<string>[] = [];
    for (const p of pays) {
      const amount = parseLooseAmount(p.금액), code = payProject(p, inp.projects).code;
      if (!amount || !code) continue;
      const hit = (byProject.get(code) ?? []).filter((l) => fitsPay(plValue(l), amount, w));
      const codes = new Set(hit.map((l) => tradeKey(l.tradeCode)));
      if (codes.size) answers.push(codes); // 근거에서 빼는 전표도 갈림은 따진다.
      if (codes.size !== 1) continue;
      const own = hit.filter((l) => !shared(l, n));
      if (!own.length) continue;
      const k = [...codes][0]!, s = sure.get(k) ?? sure.set(k, { reqs: 0, lines: new Set() }).get(k)!;
      s.reqs++; for (const l of own) s.lines.add(l);
    }
    if (sure.size !== 1) continue;
    const [code, s] = [...sure][0]!, count = Math.min(s.reqs, s.lines.size), named = all.get(n);
    if (!code || count < AUTO_TRADE_MIN || answers.some((c) => !c.has(code)) || (named && !named.has(code))) continue;
    if ([...s.lines].some((l) => POOLED.test(l.tradeName.trim()))) continue;
    out[name] = { code, tradeName: [...s.lines][0]!.tradeName, n: count };
  }
  return out;
}

/** 모든 계산이 쓰는 거래처 연결: 저절로 이은 것 위에 본인이 이은 것(본인 것이 먼저). */
export function tradeLinksFor(inp: AutoTradeInput): { links: TradeLinks; auto: Record<string, AutoTradeLink> } {
  const auto = autoTradeLinks(inp);
  return { links: Object.keys(auto).length ? { ...auto, ...inp.links } : inp.links, auto };
}
