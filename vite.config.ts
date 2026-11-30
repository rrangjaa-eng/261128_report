import { defineConfig } from "vitest/config";

// 화면 원본은 web/, 만든 결과는 dist/ (서버가 dist/ 를 내보냄)
export default defineConfig({
  root: "web",
  build: { outDir: "../dist", emptyOutDir: true },
  test: { root: ".", include: ["server/test/**/*.test.mjs", "web/**/*.test.ts", "extension/test/**/*.test.js"] },
});
