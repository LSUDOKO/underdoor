/** Builds the static site into dist/. `--local` swaps the mixnet for plain fetch, for UI tests on a local chain only. */
import { cp, mkdir, rm } from "node:fs/promises";
import { resolve } from "node:path";
import type { BunPlugin, PluginBuilder } from "bun";
import { CONNECTIONS } from "../src/core/connections.ts";
import { ECHO, RPC_HOSTS } from "../src/core/route.ts";
import { OFFLINE_FILE, offlinePage, pages } from "../src/web/site/pages.ts";

const local = process.argv.includes("--local");
const outdir = local ? "dist-local" : "dist";
await rm(outdir, { recursive: true, force: true });

/** Pictures go into the script. The app may not ask the web host for anything once it is open. */
const pictures: BunPlugin = {
  name: "pictures",
  setup(build) {
    build.onLoad({ filter: /\.(webp|svg)$/ }, async ({ path }) => ({
      contents: `export default "data:${path.endsWith("svg") ? "image/svg+xml" : "image/webp"};base64,${(await Bun.file(path).bytes()).toBase64()}"`,
      loader: "js",
    }));
  },
};

const common = { outdir, target: "browser", format: "esm", minify: true } as const;
const inApp = {
  ...common,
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
};
const app = await Bun.build({
  ...inApp,
  entrypoints: ["src/web/app.tsx", "src/web/test.tsx", "src/web/stamp.worker.ts"],
  splitting: true,
  naming: { entry: "[name].js", chunk: "[name]-[hash].js" },
});
// The public pages have a script of their own, without Nym and without a wallet.
const site = await Bun.build({ ...common, entrypoints: ["src/web/site/site.ts"] });
for (const { success, logs } of [app, site]) if (!success) throw new AggregateError(logs, "Build failed");

const icon = `data:image/svg+xml;base64,${Buffer.from(await Bun.file("docs/brand/icon.svg").bytes()).toString("base64")}`;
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
for (const file of ["mark.svg", "icon.svg"]) await cp(`docs/brand/${file}`, `${outdir}/${file}`);
await mkdir(`${outdir}/data`, { recursive: true });
await Bun.write(`${outdir}/data/connections.json`, `${JSON.stringify(CONNECTIONS, null, 2)}\n`);
for (const file of [
  "routing-report.json",
  "browser-check.json",
  "network-audit.json",
  "benchmark.json",
  "live-checks.json",
])
  await cp(`docs/${file}`, `${outdir}/data/${file}`);
await cp(
  "node_modules/@fontsource-variable/outfit/files/outfit-latin-wght-normal.woff2",
  `${outdir}/outfit.woff2`,
);

/** The app in one file that opens from disk. Nothing in it can load anything, and the policy names its only script. */
const { outdir: _, ...inMemory } = inApp;
const bundle = async (entry: string, format: "esm" | "iife") => {
  const { outputs, logs } = await Bun.build({ ...inMemory, entrypoints: [entry], format });
  if (!outputs[0]) throw new AggregateError(logs, "The offline copy failed to build");
  return inline(await outputs[0].text());
};
/** A script ends at the first closing tag, even inside a string. */
const inline = (code: string) => code.replaceAll("</script", "<\\/script").replaceAll("<!--", "<\\!--");
const sha256 = (text: string, as: "base64" | "hex") => new Bun.CryptoHasher("sha256").update(text).digest(as);
const code = await bundle("src/web/app.tsx", "esm");
const worker = await bundle("src/web/stamp.worker.ts", "iife");
const font = (await Bun.file(`${outdir}/outfit.woff2`).bytes()).toBase64();
const css = `${await Bun.file("src/web/base.css").text()}${await Bun.file("src/web/app.css").text()}`.replace(
  "./outfit.woff2",
  `data:font/woff2;base64,${font}`,
);
const offline = appPage
  .replace("{{icon}}", () => icon)
  .replace("script-src 'self'", `script-src 'sha256-${sha256(code, "base64")}'`)
  .replace("style-src 'self'", `style-src 'sha256-${sha256(css, "base64")}'`)
  .replace("font-src 'self'", "font-src data:")
  .replace("img-src 'self' data:", "img-src data:")
  .replace("worker-src 'self' blob:", "worker-src blob:")
  .replace('<link rel="stylesheet" href="./base.css" />', "")
  .replace('<link rel="stylesheet" href="./app.css" />', () => `<style>${css}</style>`)
  .replace('<script type="module" src="./app.js"></script>', "")
  .replace(
    "</body>",
    () =>
      `<script type="text/plain" id="stamper">${worker}</script><script type="module">${code}</script></body>`,
  );
await Bun.write(`${outdir}/${OFFLINE_FILE}`, offline);
const fingerprint = { file: OFFLINE_FILE, bytes: Buffer.byteLength(offline), sha256: sha256(offline, "hex") };
if (!local) await Bun.write("docs/offline.json", `${JSON.stringify(fingerprint, null, 2)}\n`);
await Bun.write(`${outdir}/data/offline.json`, `${JSON.stringify(fingerprint, null, 2)}\n`);
await Bun.write(`${outdir}/offline.html`, offlinePage(fingerprint));

const outputs = [...app.outputs, ...site.outputs];
console.log(`${outdir}/ ${outputs.map((o) => `${(o.size / 1024).toFixed(0)} KB`).join(", ")}`);
