import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";

const out = "dist";
const prod = process.argv.includes("--prod");
fs.rmSync(out, { recursive: true, force: true });

await build({
  entryPoints: { main: "src/main/main.ts", preload: "src/main/preload.ts" },
  outdir: out,
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  external: ["electron"],
  sourcemap: !prod,
  minify: prod,
});

await build({
  entryPoints: { renderer: "src/renderer/renderer.ts" },
  outdir: path.join(out, "renderer"),
  bundle: true,
  platform: "browser",
  format: "esm",
  target: "chrome140",
  sourcemap: !prod,
  minify: prod,
});

for (const f of ["index.html", "styles.css"]) fs.copyFileSync(path.join("src/renderer", f), path.join(out, "renderer", f));
fs.copyFileSync("node_modules/pdfjs-dist/build/pdf.worker.min.mjs", path.join(out, "renderer", "pdf.worker.mjs"));
console.log("built", out);
