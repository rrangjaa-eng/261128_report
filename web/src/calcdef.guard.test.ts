import { describe, expect, it } from "vitest";
// 계산 정의 한 곳(중복 계산 묶음 8): 초기이월 → 거래처별 잔액은 calc/openingtrade.ts openingTradeBalances,
// 계산서 안 낸 매출(견적 − 장부 매출 전부)은 calc/projects.ts planOf 의 plan.unbilled. 다른 파일이 사본을 다시 만들지 않게 막는다.
type Dirent = { name: string; isDirectory(): boolean };
type Fs = { readFileSync(p: string, e: "utf8"): string; readdirSync(p: string, o: { withFileTypes: true }): Dirent[] };
const fs = (await import("node:" + "fs")) as Fs;
const path = (await import("node:" + "path")) as { join(...p: string[]): string };
const ROOT = new URL("../../", import.meta.url).pathname;
/** openingtrade.ts = 원천. keys.ts = 차입금 거래처 「있는지」만 보는 곳(금액을 더하지 않음, openingtrade 가 keys 를 읽어 거꾸로 부르면 순환).
 *  yearview.ts = 작년 장부로 올해 초기이월 줄을 「만드는」 곳(읽지 않음). */
const OWN = new Set(["web/src/calc/openingtrade.ts", "web/src/calc/keys.ts", "web/src/calc/yearview.ts"]);
/** 견적 − 장부 매출을 따로 세도 되는 곳과 까닭. */
const UNBILLED_OK: Record<string, string> = {
  "web/src/calc/projects.ts": "원천(planOf)",
  "web/src/calc/gapclues.ts": "차이 표의 원 단위로 맞춘 견적·매출(표 숫자와 같은 몫)",
  "web/src/calc/profitgap.ts": "차이 표의 원 단위로 맞춘 견적·매출(원인별 합 = 차이)",
  "web/src/calc/backlog.ts": "대표 보고에서 사용자가 고친 계약 금액(planRevenue) 위에서 셈",
};
const files: string[] = [];
const walk = (d: string) => { for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
  const p = `${d}/${e.name}`;
  if (e.isDirectory()) walk(p);
  else if (/\.(ts|mjs|js)$/.test(e.name) && !/\.test\.|\.d\.mts$/.test(e.name) && !p.includes("node_modules")) files.push(p);
} };
walk("web/src"); walk("server"); walk("extension/src");
describe("계산 정의 한 곳", () => {
  it("견적 − 장부 매출은 projects.ts planOf 밖에서 셈하지 않는다(정한 예외만)", () => {
    const hits: string[] = [];
    const re = [/(quote|planRevenue)!?\s*-\s*[\w.?()]*(\brev\b|[rR]evenue)/, /[rR]evenue\)?\s*-\s*[\w.?]*(quote|planRevenue)\b/];
    for (const f of files) {
      if (UNBILLED_OK[f]) continue;
      fs.readFileSync(path.join(ROOT, f), "utf8").split("\n").forEach((l, i) => { if (re.some((r) => r.test(l))) hits.push(`${f}:${i + 1}`); });
    }
    expect(hits).toEqual([]);
  });
  it("openingtrade.ts 밖에서 초기이월 금액(mn_amt)을 거래처로 묶어 읽지 않는다(파일 단위)", () => {
    const hits: string[] = [];
    for (const f of files) {
      if (OWN.has(f)) continue;
      const src = fs.readFileSync(path.join(ROOT, f), "utf8");
      if (/\bmn_amt\b/.test(src) && /\bcd_trade\b|\btradeKey\(/.test(src)) hits.push(f);
    }
    expect(hits).toEqual([]);
  });
  it("CSV·글자 읽기는 upload/csv.ts, 업무일지 전표 열쇠는 worklog/ledger.ts ledgerVoucherId 한 곳(중복 계산 묶음 10)", () => {
    const hits: string[] = [];
    for (const f of files) {
      const src = fs.readFileSync(path.join(ROOT, f), "utf8");
      if (f !== "web/src/upload/csv.ts" && (/TextDecoder\(\s*["']euc-kr/.test(src) || /function\s+parseCsv|const\s+(?:parse|read)Csv\s*=|cell \+= '"'|\\uFEFF|\uFEFF/.test(src))) hits.push(`${f} (CSV)`);
      if (/padStart\(\s*5\s*,\s*["'`]0["'`]\s*\)/g.test(src) && (f !== "web/src/worklog/ledger.ts" || (src.match(/padStart\(\s*5\s*,/g) ?? []).length > 1)) hits.push(`${f} (전표 열쇠)`);
      if (f !== "web/src/calc/keys.ts" && /\$\{\w+(?:\.\w+)*\.date\}-\$\{\w+(?:\.\w+)*\.voucher\}`/.test(src)) hits.push(`${f} (장부 전표 열쇠 — calc/keys voucherKey)`);
      if (/\\d\{4\}-\\d\{2\}-\\d\{2\}-\\d\+/.test(src)) hits.push(`${f} (전표 번호 꼴)`);
    }
    expect(hits).toEqual([]);
  });
  it("확장과 화면이 같은 함수: 개인정보 거르기·목록 번호·다른 해 목록 판정·조각 해 읽기·일지 모양(중복 계산 묶음 11)", () => {
    const hits: string[] = [];
    const rules: [RegExp, string][] = [
      [/DROP_KEY\s*=|ACCT_TAIL\s*=|RRN\s*=/, "web/src/upload/scrub.ts"],
      [/listNo\s*=\s*\(|function\s+listNo\b/, "web/src/calc/listgaps.ts"],
      [/sameAsThisYear|function\s+sameYearList\b/, "web/src/calc/parts.ts"],
      [/yearIn\(k,\s*"start_date"\)|function\s+journalPartYear\b/, "web/src/calc/yearview.ts"],
      [/version [!=]== 1 (?:&&|\|\|) !?Array\.isArray\(v\.entries\)/, "server/worklog.mjs"],
    ];
    for (const f of files) {
      const src = fs.readFileSync(path.join(ROOT, f), "utf8");
      for (const [re, own] of rules) if (f !== own && re.test(src)) hits.push(`${f} (${own})`);
    }
    expect(hits).toEqual([]);
  });
  it("업무일지·이체의 열쇠·작은 판정은 원래 파일 함수 하나(중복 계산 묶음 12-나)", () => {
    const hits: string[] = [];
    const rules: [RegExp, string][] = [
      [/fromEntry\}#\$\{|#\$\{[\w.]*[iI]dx\}|split\("#"\)/, "web/src/worklog/todos.ts|web/src/worklog/aggregate.ts"], // aggregate nextKey = 다른 열쇠(0번은 id만)                                   // 다음 할 일 ↔ 할 일 열쇠(nextTodoKey·todoNextKey)
      [/fromRoutine[!?]*\.(split|startsWith|slice)\b|\$\{r\.id\}\|/, "web/src/worklog/measures.ts"],              // 정기 업무 id(routineIdOf)
      [/:\s*`https:\/\/\$\{/, "web/src/worklog/tidy.ts"],                                  // 근거 주소 앞에 https(linkUrl)
      [/url\.startsWith\("#"\) \? "_self"/, "web/src/worklog/uiParts.ts"],                 // 근거 링크 그리기(evidenceLinks)
      [/function\s+checkArea\b/, "web/src/worklog/area.ts"],                                // 점검 열쇠 → 분야
      [/replace\(\/-\/g, ""\)\.slice\(2|slice\(2\)\.replace\(\/-\/g/, "web/src/report/format.ts"], // 문서번호(docNo)
      [/replace\(\/\[(\\s-|-\\s|\\s\\-)\]\/g, ""\)/, "web/src/transfer/bank.ts"],                     // 계좌 숫자만(acctDigits)
      [/KEEP_DAYS \* 86_400_000|400 \* 86_400_000\)\.toISOString\(\);\s*$/m, "web/src/transfer/history.ts"], // 이체 기록 보관 기간(logCut)
    ];
    for (const f of files) {
      const src = fs.readFileSync(path.join(ROOT, f), "utf8");
      for (const [re, own] of rules) if (!own.split("|").includes(f) && re.test(src)) hits.push(`${f} (${own})`);
    }
    expect(hits).toEqual([]);
  });
});
