// 같은 전표인지는 calc/keys.ts voucherKey·groupByVoucher 한 곳에서만 정한다(전표번호는 날마다 새로 매겨 전표일 + 전표번호가 열쇠).
// 예전엔 파일마다 「날짜|번호」·「날짜-번호」 글자를 따로 만들었다(흩어진 곳 고치기 3묶음, 2026-12-25). 새로 생기면 실패한다.
import { expect, it } from "vitest";

type Fs = { readFileSync(p: URL, e: "utf8"): string; readdirSync(p: URL, o: { recursive: true }): string[] };
const fs = (await import("node:" + "fs")) as Fs;
const root = new URL("./", import.meta.url);
const KEY = /`\$\{\w+\.date\}(\||-|\\u0000)\$\{\w+\.voucher\}`/;

it("전표 열쇠 글자를 calc/keys.ts 밖에서 만들지 않는다", () => {
  const files = fs.readdirSync(root, { recursive: true }).map(String).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
  expect(files.filter((f) => KEY.test(fs.readFileSync(new URL(f, root), "utf8")))).toEqual(["calc/keys.ts"]);
});
