/** Builds the static site into dist/. `--local` swaps the mixnet for plain fetch, for UI tests on a local chain only. */
import { cp, rm } from "node:fs/promises";
import { resolve } from "node:path";

const local = process.argv.includes("--local");
const outdir = local ? "dist-local" : "dist";
await rm(outdir, { recursive: true, force: true });

const result = await Bun.build({
  entrypoints: ["src/web/app.tsx", "src/web/stamp.worker.ts"],
  outdir,
  target: "browser",
  format: "esm",
  splitting: true,
  minify: true,
  naming: { entry: "[name].js", chunk: "[name]-[hash].js" },
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: local
    ? [
        {
          name: "local-chain",
          setup(build) {
            build.onResolve({ filter: /core\/(mixnet|config)\.ts$/ }, ({ path }) => ({
              path: resolve(
                "test/browser",
                path.endsWith("mixnet.ts") ? "mixnet.local.ts" : "config.local.ts",
              ),
            }));
          },
        },
      ]
    : [],
});
if (!result.success) throw new AggregateError(result.logs, "Build failed");

for (const file of ["app.css", "icon.svg", "_headers"]) await cp(`src/web/${file}`, `${outdir}/${file}`);
const page = await Bun.file("src/web/index.html").text();
await Bun.write(`${outdir}/index.html`, local ? page.replace("connect-src", "connect-src 'self'") : page);
await cp(
  "node_modules/@fontsource-variable/overpass/files/overpass-latin-wght-normal.woff2",
  `${outdir}/overpass.woff2`,
);
console.log(`${outdir}/ ${result.outputs.map((o) => `${(o.size / 1024).toFixed(0)} KB`).join(", ")}`);
