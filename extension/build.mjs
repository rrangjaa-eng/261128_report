// 확장을 dist-ext/ 로 묶는다. 크롬에 "압축해제된 확장 프로그램 로드"로 이 폴더를 고르면 된다.
import { build } from "esbuild";
import { cp, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

const out = here("../dist-ext/");
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await build({
  entryPoints: ["background", "wehago-watch", "wehago-relay", "intranet-read", "popup"].map((n) => here(`./src/${n}.js`)),
  bundle: true, format: "iife", target: "chrome120", outdir: out, logLevel: "warning",
});
await cp(here("./manifest.json"), join(out, "manifest.json"));
await cp(here("./popup.html"), join(out, "popup.html"));
console.log("dist-ext/ 만듦");
