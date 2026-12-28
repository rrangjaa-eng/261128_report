import { defineConfig } from "vitest/config";
import { readFileSync } from "node:fs";

// 사이트가 기대하는 확장 버전 = 확장 manifest 의 version (확장을 올리면 사이트가 자동으로 그 버전을 기대한다)
const extVersion: string = JSON.parse(readFileSync(new URL("./extension/manifest.json", import.meta.url), "utf8")).version;

// 화면 원본은 web/, 만든 결과는 dist/ (서버가 dist/ 를 내보냄)
export default defineConfig({
  root: "web",
  define: { __EXPECTED_EXT_VERSION__: JSON.stringify(extVersion) },
  build: { outDir: "../dist", emptyOutDir: true },
  test: { root: ".", include: ["server/test/**/*.test.mjs", "web/**/*.test.ts", "extension/test/**/*.test.{js,ts}", "e2e/**/*.test.mjs"] },
});
