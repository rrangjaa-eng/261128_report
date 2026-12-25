import { describe, expect, it } from "vitest";
// 계산 정의 한 곳(중복 계산 묶음 8): 초기이월 → 거래처별 잔액은 calc/openingtrade.ts openingTradeBalances,
// 계산서 안 낸 매출(견적 − 장부 매출 전부)은 calc/projects.ts planOf 의 plan.unbilled. 다른 파일이 사본을 다시 만들지 않게 막는다.
type Dirent = { name: string; isDirectory(): boolean };
type Fs = { readFileSync(p: string, e: "utf8"): string; readdirSync(p: string, o: { withFileTypes: true }): Dirent[] };
const fs = (await import("node:" + "fs")) as Fs;
const path = (await import("node:" + "path")) as { join(...p: string[]): string };
const ROOT = new URL("../../", import.meta.url).pathname;
/** 원천 파일(규칙의 주인)은 통째로 본다. 그 밖의 예외는 파일이 아니라 「그 줄 글 그대로」로 고정한다(전수 조사 뒤 남은 것 2, 2026-12-24):
 *  예외 파일에 새 사본 줄이 생겨도 잡히고, 줄이 바뀌거나 없어진 예외는 아래 「예외가 모두 살아 있다」가 실패한다. */
const OPENING_OWNER = "web/src/calc/openingtrade.ts";
const UNBILLED_OWNER = "web/src/calc/projects.ts";   // planOf 의 plan.unbilled
/** 초기이월 금액(mn_amt)을 거래처 열쇠가 있는 파일에서 읽어도 되는 줄과 까닭. */
const OPENING_LINE_OK: { file: string; text: string; why: string }[] = [
  { file: "web/src/calc/keys.ts", text: "...x.openingRows.filter((r) => isLoanAcct(r.cd_acctit) && (parseAmount(r.mn_amt) ?? 0) !== 0).map((r) => tradeKey(r.cd_trade)),", why: "차입금 거래처가 「있는지」만(금액을 더하지 않음, openingtrade 가 keys 를 읽어 거꾸로 부르면 순환)" },
  { file: "web/src/calc/yearview.ts", text: "const isReal = (e: Entry | null) => !!e && e.part.rows.some((r) => (parseAmount((r as RawRow).mn_amt) ?? 0) !== 0);", why: "올해 초기이월 자료가 비었는지만" },
  { file: "web/src/calc/yearview.ts", text: "for (const x of rows) opening.push({ cd_acctit: code, nm_acctit: name, mn_amt: sign * x.v + 0, cd_trade: x.code, nm_trade: x.name });", why: "작년 장부로 올해 초기이월 줄을 「만드는」 곳(읽지 않음)" },
  { file: "web/src/calc/yearview.ts", text: "opening.push({ cd_acctit: code, nm_acctit: name, mn_amt: amt });", why: "작년 장부로 올해 초기이월 줄을 「만드는」 곳(읽지 않음)" },
];
/** 견적 − 장부 매출을 따로 세도 되는 줄과 까닭. */
const UNBILLED_LINE_OK: { file: string; text: string; why: string }[] = [
  { file: "web/src/calc/gapclues.ts", text: "const short = r.quote - r.revenue;   // 차이 표(profitgap)의 원 단위 견적·매출로(표의 「매출 차이」와 같은 몫). 결산·보고의 안 낸 매출은 projects.ts plan.unbilled", why: "차이 표의 원 단위로 맞춘 견적·매출(표 숫자와 같은 몫)" },
  { file: "web/src/calc/profitgap.ts", text: "const dr = revenue - quote;", why: "차이 표의 원 단위로 맞춘 견적·매출(원인별 합 = 차이)" },
  { file: "web/src/calc/backlog.ts", text: "const revenue = ledgerRevenue(p), diff = p.planRevenue - revenue;", why: "대표 보고에서 사용자가 고친 계약 금액(planRevenue) 위에서 셈" },
];
const UNBILLED_RE = [/(quote|planRevenue)!?\s*-\s*[\w.?()]*(\brev\b|[rR]evenue)/, /[rR]evenue\)?\s*-\s*[\w.?]*(quote|planRevenue)\b/];
const isComment = (l: string) => /^\s*(\/\/|\*|\/\*)/.test(l);
const lineOk = (list: { file: string; text: string }[], f: string, l: string) => list.some((x) => x.file === f && x.text === l.trim());
/** 예외 한 줄은 그 파일에 꼭 한 번만: 같은 줄을 한 번 더 붙여 넣은 사본도 잡는다(리뷰 2026-12-24). */
const onceEach = (list: { file: string; text: string }[]) => list.flatMap((x) => { const n = fs.readFileSync(path.join(ROOT, x.file), "utf8").split("\n").filter((l) => l.trim() === x.text).length; return n === 1 ? [] : [`${x.file}: ${n}번 — ${x.text}`]; });
const files: string[] = [];
const walk = (d: string) => { for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
  const p = `${d}/${e.name}`;
  if (e.isDirectory()) walk(p);
  else if (/\.(ts|mjs|js)$/.test(e.name) && !/\.test\.|\.d\.mts$/.test(e.name) && !p.includes("node_modules")) files.push(p);
} };
walk("web/src"); walk("server"); walk("extension/src");
describe("계산 정의 한 곳", () => {
  it("견적 − 장부 매출은 projects.ts planOf 밖에서 셈하지 않는다(정한 예외 줄만)", () => {
    const hits: string[] = [];
    for (const f of files) {
      if (f === UNBILLED_OWNER) continue;
      fs.readFileSync(path.join(ROOT, f), "utf8").split("\n").forEach((l, i) => { if (UNBILLED_RE.some((r) => r.test(l)) && !lineOk(UNBILLED_LINE_OK, f, l)) hits.push(`${f}:${i + 1}`); });
    }
    expect(hits).toEqual([]);
  });
  it("openingtrade.ts 밖에서 초기이월 금액(mn_amt)을 거래처 열쇠가 있는 파일에서 읽지 않는다(정한 예외 줄만)", () => {
    const hits: string[] = [];
    for (const f of files) {
      if (f === OPENING_OWNER) continue;
      const src = fs.readFileSync(path.join(ROOT, f), "utf8");
      if (!/\bcd_trade\b|\btradeKey\(/.test(src)) continue;
      src.split("\n").forEach((l, i) => { if (/\bmn_amt\b/.test(l) && !isComment(l) && !lineOk(OPENING_LINE_OK, f, l)) hits.push(`${f}:${i + 1}`); });
    }
    expect(hits).toEqual([]);
  });
  it("예외 줄은 모두 아직 그대로 있고 규칙에 걸린다(죽은 예외 없음)", () => {
    const dead: string[] = [];
    for (const x of UNBILLED_LINE_OK) {
      const ls = fs.readFileSync(path.join(ROOT, x.file), "utf8").split("\n").filter((l) => l.trim() === x.text);
      if (!ls.length || !ls.every((l) => UNBILLED_RE.some((r) => r.test(l)))) dead.push(`${x.file}: ${x.text}`);
    }
    for (const x of OPENING_LINE_OK) {
      const src = fs.readFileSync(path.join(ROOT, x.file), "utf8");
      if (!/\bcd_trade\b|\btradeKey\(/.test(src) || !src.split("\n").some((l) => l.trim() === x.text && /\bmn_amt\b/.test(l))) dead.push(`${x.file}: ${x.text}`);
    }
    expect(dead).toEqual([]);
    expect([...onceEach(UNBILLED_LINE_OK), ...onceEach(OPENING_LINE_OK)]).toEqual([]);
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
      [/replace\(\/\[(\\s-|-\\s|\\s\\-)\]\/g, ""\)|\\p\{Pd\}/, "web/src/transfer/bank.ts"],                     // 계좌 숫자만(acctDigits)
      [/KEEP_DAYS \* 86_400_000|400 \* 86_400_000\)\.toISOString\(\);\s*$/m, "web/src/transfer/history.ts"], // 이체 기록 보관 기간(logCut)
    ];
    for (const f of files) {
      const src = fs.readFileSync(path.join(ROOT, f), "utf8");
      for (const [re, own] of rules) if (!own.split("|").includes(f) && re.test(src)) hits.push(`${f} (${own})`);
    }
    expect(hits).toEqual([]);
  });
  it("열쇠·작은 판정·같은 셈은 원래 파일 함수 하나(중복 계산 묶음 12-가)", () => {
    const hits: string[] = [];
    const rules: [RegExp, string][] = [
      [/`req_\$\{|["']req_["']\s*\+|startsWith\(\s*["']req_["']\s*\)/, "web/src/report/derive.ts"],
      [/\/\^법인카드\/|startsWith\(\s*["']법인카드/, "web/src/calc/payreq.ts"],
      [/\$\{str\(\w+\.pro_num\)\}\|\$\{str\(\w+\.quo_num\)\}|pro_num\)\s*\+\s*["']\|["']\s*\+/, "web/src/calc/payreq.ts"],
      [/\(\[\^_\\s\]\+\)_\(\\d\{3,4\}\)/, "web/src/calc/keys.ts"],
      [/\bNORMAL_DAYS\b|[dD]ays\s*[><]=?\s*60\b|[dD]ays\s*=\s*60\b|[dD]ays\s*(?:\?\?|\|\|)\s*60\b|[dD]ays:\s*60\b|\b(?!STALL_|PREPAID_)[A-Z_]*DAYS\s*=\s*60\b|\b60일 넘김|(?:작성일|매출일)[^"`'\n]{0,12}60일/, "web/src/calc/inflow.ts"],
      [/\/\s*VAT(?:_IN)?\b|\/\s*1\.1\b|\/\s*\(1 \+ VAT_RATE\)/, "web/src/calc/vat.ts"],
      [/\.find\(\(?\w+\)? => \w+ <= \w+\) \?\? \w+\[\w+\.length - 1\]/, "web/src/closing/rules.ts"],
      [/const (?:STEP|MIN) = 1_000_000/, "web/src/closing/dividend.ts"],   // 배당 파일(payout·divadvice·dividend)의 단위 이름만 본다
      [/founded[^;\n]{0,40}\.(?:slice\(0,\s*4\)|replace\(\/\\D)/, "web/src/closing/credits.ts"],
      [/carried - \(?(?:r\.)?interim|add\(i\.carriedForward/, "web/src/closing/surplusbook.ts"],
      [/\.endsWith\(["']_["']\) && \w+\.startsWith\(c\)/, "web/src/closing/build.ts"],
      [/parseLooseAmount\([^)]*금액\)\s*(?:\?\?|\|\|)\s*0\b|\+=\s*\w+\.amount\s*(?:\?\?|\|\|)\s*0\b/, "(없음)"],   // 지급요청 금액을 못 읽으면 모름, 0으로 채우지 않음(사용자 카드 Q3 2026-12-23)
      [/Math\.max\(\s*[\w.]*planCost\b|\b[bB]udget(?:Of\(\w+\))?\s*-\s*committed\b|\b[bB]udget\w*\s*-\s*\w*[sS]pent\s*-\s*\w*[rR]equested\b/, "web/src/calc/budget.ts"],   // 예산·남은 예산 식은 budgetOfParts·budgetLeft 한 곳(전수 조사 묶음 4)
    ];
    for (const f of files) {
      const src = fs.readFileSync(path.join(ROOT, f), "utf8");
      for (const [re, own] of rules) if (f !== own && re.test(src)) hits.push(`${f} (${own})`);
    }
    // 결산 질문 칸 그리기는 view.ts qField 한 벌.
    const view = fs.readFileSync(path.join(ROOT, "web/src/closing/view.ts"), "utf8");
    if ((view.match(/<option value="">미확인<\/option>\$\{q\.options/g) ?? []).length > 1) hits.push("web/src/closing/view.ts (qField)");
    expect(hits).toEqual([]);
  });
  it("확장·서버·검사 도구의 같은 도우미는 한 파일(중복 계산 묶음 12-다)", () => {
    const hits: string[] = [];
    const rules: [RegExp, string][] = [
      [/storage\.googleapis\.com|nextPageToken/, "server/worklog.mjs"],                     // 버킷 주소·목록 쪽 넘기기
      [/\bgunzip(?:Sync)?\b|\/\^history\\\/\\d|T\\d\{2\}-|\\\.json\\\.gz\$/, "server/cloudsave.mjs"], // 압축 풀기(unzipJson)·기록 이름 규칙(HISTORY_NAME·SNAPSHOT_NAME)
      [/history\/\$\{seoulStamp/, "server/worklog.mjs"],                                   // 칸 사본 이름(jsonHistoryName)
      [/\.ty_jungstat\b|자료: "엑셀"|=== "엑셀"/, "web/src/calc/recurring.ts"],                // 카드 전표상태(cardStateOf)·엑셀 표시
      [/(?:const|function) (?:goodInfo|goodCapture)\b/, "web/src/localstore.ts"],            // 자료 모양 검사
      [/k !== "진단"\)|at: \w+\.at, rows: \w+\.rows \|\| \[\]/, "extension/src/auto-lib.js"],          // 옛 조각 남기기(keepPart·keptParts)
      [/split\("\?"\)\[1\]/, "extension/src/lib.js"],                                       // 요청 값 읽기(reqTexts)
      [/(?:const|function) isObj\b/, "server/worklog.mjs"],                                  // 배열 아닌 객체 판정(서버·화면·확장 한 함수)
      [/"mousedown", "mouseup", "click"/, "extension/src/wehago-relay.js"],                   // 누르기 이벤트(press)
    ];
    for (const f of files) {
      const src = fs.readFileSync(path.join(ROOT, f), "utf8");
      for (const [re, own] of rules) if (f !== own && re.test(src)) hits.push(`${f} (${own})`);
    }
    for (const f of ["e2e/run.mjs", "e2e/style-diff.mjs"]) if (/page\.route\("\*\*\/api|const runtime = \{/.test(fs.readFileSync(path.join(ROOT, f), "utf8"))) hits.push(`${f} (e2e/server.mjs)`);
    expect(hits).toEqual([]);
  });
  it("보고서 화면은 모델·원래 파일 값을 읽고 다시 빼지 않는다(보고서 안 다시 빼기 묶음)", () => {
    const hits: string[] = [];
    const rules: [RegExp, string][] = [
      [/\brevenue - (?:[\w.]+\.)?(?:cost|cogs) - (?:[\w.]+\.)?sga\b|\brevenue - \((?:[\w.]+\.)?(?:cost|cogs) \+|매출 - [\w.]*원가 - [\w.]*판관비/, "web/src/calc/profit.ts"],
      [/\brevenue - (?:[\w.]+\.)?cost - \(?(?:[\w.]+\.)?sgaProject\b/, "web/src/calc/teamprofit.ts"],      // 팀 총이익(teamGp). 괄호 꼴 (x.sgaProject ?? 0) 도 잡는다(전수 조사 묶음 5: 보고 쪽 사본이 이 틈으로 빠져 있었음)                         // 영업이익(opProfit)
      [/\+ \w+\.(?:iProfit|bProfit), 0\)|\.filter\(\(\w+\) => \w+\.diff(?: !== 0)?\)\.length/, "web/src/calc/profitgap.ts"], // 프로젝트 차이 합(gapTotals)
      [/causes\.set\(c\.key|c\.n\+\+; c\.amount \+=/, "web/src/calc/profitgap.ts"],                    // 원인별 합(gapSummary)
      [/f\.month === (?:lm|m\.lastMonth)\.month\)\?\.end\b|- (?:\w+\.)?in(?:Total|S)\b \+ (?:\w+\.)?out(?:Total|S)\b/, "web/src/report/fromCalc.ts"], // 월초·월말 잔액(lastMonth.start·end)
      [/isCash\(\w+\.account\) && \w+\.date > /, "web/src/report/fromCalc.ts"],                           // 달말 잔액 거꾸로 빼기(cashEndOf)
      [/getUTCDay\(\) \+ 6\) % 7\) \+ 3/, "web/src/report/docs.ts"],                                       // 주차의 목요일(weekThu)
      [/(?:monthEnd|monthLast|isoMonthEnd)\([^)]*\) < [\w.]*asOf \? (?:monthEnd|monthLast|isoMonthEnd)\(/, "web/src/report/docs.ts"],             // 보고 기간 끝(periodEnd)
      [/(?:t|type|f\.type) === "bool"\)? (?:return \w+ |\? \(?)\w+ \? "예" : "아니오"/, "web/src/report/edits.ts"],                         // 고친 값 보이기(editValueText)
    ];
    for (const f of files.filter((x) => !x.startsWith("web/src/mock/"))) {   // 가짜 자료는 모델 모양만 흉내 냄
      const src = fs.readFileSync(path.join(ROOT, f), "utf8");
      for (const [re, own] of rules) if (f !== own && re.test(src)) hits.push(`${f} (${own})`);
    }
    // 한 파일 안에서도 한 번만: 주차 목요일·달말 잔액·지난 달 고르기.
    const once: [string, RegExp][] = [["web/src/report/docs.ts", /getUTCDay\(\) \+ 6\) % 7\) \+ 3/g], ["web/src/report/fromCalc.ts", /isCash\(\w+\.account\) && \w+\.date > /g],
      ["web/src/report/reportPage.ts", /period < \w+ \? endOfMonth\(|period < \(monthModel/g]];
    for (const [f, re] of once) if ((fs.readFileSync(path.join(ROOT, f), "utf8").match(re) ?? []).length > 1) hits.push(`${f} (한 번만)`);
    expect(hits).toEqual([]);
  });
  it("판정 기준 일곱은 원래 파일 하나(정할 규칙 묶음, 사용자 카드 2026-12-17)", () => {
    const hits: string[] = [];
    const rules: [RegExp, string][] = [
      [/(?:const|function) median\b|\.length % 2 \?|s\.length >> 1|Math\.floor\(\(?\w+\.length(?: - 1\))? \/ 2\)/, "web/src/calc/util.ts"],     // 중앙값
      [/daysLate\s*(?:>=?|<=?)\s*[1-9]\d|[1-9]\d\s*(?:>=?|<=?)\s*[\w.]*daysLate/, "web/src/report/derive.ts"],                          // 30일 넘게 연체
      [/(?:[Pp]rofit\w*|\bgp\w*|\bop|operating|[Gg]ross\w*)(?:\([^()]*\))? \/ \(?[\w.]*\b(?:revenue|rev|quote)\b|\((\w+) - \w+\) \/ \1\b|(?:revenue|rev)\w* - [\w.]*cost\w*\) \/ [\w.]*(?:revenue|rev)\b/, "web/src/calc/profit.ts"], // 이익률
      [/type\s*===\s*"이체 파일"[^;\n]*\.due\s*===|\.due\s*===[^;\n]*type\s*===\s*"이체 파일"/, "web/src/worklog/events.ts"],              // 이체 파일 만듦
      [/now - \w+ > \w*DAY\w*|> 24 \* 60 \* 60 \* 1000|> 864e5\b|> 86400000\b/, "web/src/collectPlan.ts"],                             // 오래된 자료
      [/due\s*<=\s*(?:addDays|isoAddDays)\(\w+(?:\(\))?, \d+\)/, "web/src/worklog/todos.ts"],                                                              // 곧 할 일
    ];
    for (const f of files) {
      const src = fs.readFileSync(path.join(ROOT, f), "utf8");
      for (const [re, own] of rules) if (f !== own && re.test(src)) hits.push(`${f} (${own})`);
    }
    expect(hits).toEqual([]);
  });
  it("결산 입력 칸·저장 칸 묶음 그리기는 closing/field.ts 하나(꼴 묶음 12-라)", () => {
    const own = "web/src/closing/field.ts";
    const re = /<label class="q"|<(?:select|input)\b[^>]*\bdata-(?:q|law-\w+)\b|<form class="closing-form"><h4>/;
    const hits = files.filter((f) => f !== own && re.test(fs.readFileSync(path.join(ROOT, f), "utf8")));
    expect(hits).toEqual([]);
  });
});
