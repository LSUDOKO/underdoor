/** Builds the static site into dist/. `--local` swaps the mixnet for plain fetch, for UI tests on a local chain only. */
import { cp, mkdir, rm } from "node:fs/promises";
import { resolve } from "node:path";
import type { BunPlugin, PluginBuilder } from "bun";
import { CONNECTIONS } from "../src/core/connections.ts";
import { ECHO, RPC_HOSTS } from "../src/core/route.ts";
import { pages } from "../src/web/site/pages.ts";

const local = process.argv.includes("--local");
const outdir = local ? "dist-local" : "dist";
await rm(outdir, { recursive: true, force: true });

/** Pictures go into the script. The app may not ask the web host for anything once it is open. */
const pictures: BunPlugin = {
  name: "pictures",
  setup(build) {
    build.onLoad({ filter: /\.webp$/ }, async ({ path }) => ({
      contents: `export default "data:image/webp;base64,${(await Bun.file(path).bytes()).toBase64()}"`,
      loader: "js",
    }));
  },
};

const common = { outdir, target: "browser", format: "esm", minify: true } as const;
const app = await Bun.build({
  ...common,
  entrypoints: ["src/web/app.tsx", "src/web/test.tsx", "src/web/stamp.worker.ts"],
  splitting: true,
  naming: { entry: "[name].js", chunk: "[name]-[hash].js" },
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [
    pictures,
    ...(local
      ? [
          {
            name: "local-chain",
            setup(build: PluginBuilder) {
              build.onResolve({ filter: /(core|\.)\/(mixnet|config)\.ts$/ }, ({ path }) => ({
                path: resolve(
                  "test/browser",
                  path.endsWith("mixnet.ts") ? "mixnet.local.ts" : "config.local.ts",
                ),
              }));
            },
          },
        ]
      : []),
  ],
});
// The public pages have a script of their own, without Nym and without a wallet.
const site = await Bun.build({ ...common, entrypoints: ["src/web/site/site.ts"] });
for (const { success, logs } of [app, site]) if (!success) throw new AggregateError(logs, "Build failed");

const icon = `data:image/svg+xml;base64,${Buffer.from(await Bun.file("docs/brand/mark.svg").bytes()).toString("base64")}`;
const appPage = await Bun.file("src/web/app.html").text();
await Bun.write(`${outdir}/app.html`, appPage.replace("{{icon}}", icon));
/** The same page with another script. It may also reach the servers directly, to compare. */
const testPage = appPage
  .replace("{{icon}}", icon)
  .replace("./app.js", "./test.js")
  .replace("<title>Underdoor</title>", "<title>Test Underdoor yourself</title>")
  .replace("connect-src ", `connect-src ${[...RPC_HOSTS, ECHO].join(" ")} `);
await Bun.write(`${outdir}/test.html`, testPage);
for (const [name, html] of Object.entries(await pages())) await Bun.write(`${outdir}/${name}.html`, html);

for (const file of ["base.css", "app.css", "_headers"]) await cp(`src/web/${file}`, `${outdir}/${file}`);
await cp("src/web/site/site.css", `${outdir}/site.css`);
await cp("src/web/site/media", `${outdir}/media`, { recursive: true });
await cp("docs/brand/mark.svg", `${outdir}/mark.svg`);
await mkdir(`${outdir}/data`, { recursive: true });
await Bun.write(`${outdir}/data/connections.json`, `${JSON.stringify(CONNECTIONS, null, 2)}\n`);
for (const file of ["routing-report.json", "browser-check.json"])
  await cp(`docs/${file}`, `${outdir}/data/${file}`);
await cp(
  "node_modules/@fontsource-variable/outfit/files/outfit-latin-wght-normal.woff2",
  `${outdir}/outfit.woff2`,
);
const outputs = [...app.outputs, ...site.outputs];
console.log(`${outdir}/ ${outputs.map((o) => `${(o.size / 1024).toFixed(0)} KB`).join(", ")}`);
