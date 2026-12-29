import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { type Browser, type BrowserContextOptions, chromium, type Page } from "playwright";

/** The public pages, as they were built. They need no chain and no Nym. */
const SHOTS = "test/browser/shots";
const PAGES = ["/", "/evidence", "/security", "/test", "/offline", "/404"];

let server: ReturnType<typeof Bun.serve>;
let browser: Browser;

beforeAll(async () => {
  expect(await Bun.spawn(["bun", "scripts/build.ts", "--local"], { stdout: "ignore" }).exited).toBe(0);
  mkdirSync(SHOTS, { recursive: true });
  server = Bun.serve({
    port: 0,
    fetch: async (request) => {
      const { pathname } = new URL(request.url);
      const name = pathname === "/" ? "/index.html" : /\.\w+$/.test(pathname) ? pathname : `${pathname}.html`;
      const file = Bun.file(`dist-local${name}`);
      return (await file.exists()) ? new Response(file) : new Response("No such file", { status: 404 });
    },
  });
  browser = await chromium.launch(
    process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : { channel: "chrome" },
  );
}, 60_000);
afterAll(async () => {
  await browser.close();
  await server.stop(true);
});

const at = (path: string) => new URL(path, server.url).href;

/** Opens a page and notes everything that went wrong or went elsewhere. */
async function open(path: string, options: BrowserContextOptions = {}): Promise<[Page, string[]]> {
  const page = await (await browser.newContext(options)).newPage();
  const problems: string[] = [];
  page.on("console", (line) => {
    if (line.type() === "error") problems.push(line.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("request", (request) => {
    const { origin, protocol } = new URL(request.url());
    if (protocol !== "data:" && origin !== server.url.origin) problems.push(request.url());
  });
  await page.goto(at(path));
  return [page, problems];
}

for (const [device, viewport] of Object.entries({
  phone: { width: 375, height: 812 },
  desktop: { width: 1440, height: 900 },
})) {
  test(`every public page works on a ${device} and contacts nobody else`, async () => {
    await Promise.all(
      PAGES.map(async (path) => {
        const [page, problems] = await open(path, { viewport });
        const height = await page.evaluate(() => document.documentElement.scrollHeight);
        for (let y = 0; y < height; y += 700) {
          await page.mouse.wheel(0, 700);
          await page.waitForTimeout(60);
        }
        await page.waitForLoadState("networkidle");
        expect(problems).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
        const broken = await page.evaluate(() =>
          [...document.images].filter((image) => !image.naturalWidth).map((image) => image.src),
        );
        expect(broken).toEqual([]);
        await page.context().close();
      }),
    );
  }, 60_000);
}

test("every link to our own site leads somewhere", async () => {
  const targets = new Set<string>();
  for (const path of PAGES) {
    const [page] = await open(path);
    for (const href of await page
      .locator("a")
      .evaluateAll((links) => links.map((a) => (a as HTMLAnchorElement).href)))
      if (href.startsWith(server.url.origin)) targets.add(href);
    await page.context().close();
  }
  expect(targets.size).toBeGreaterThan(8);
  for (const href of targets) {
    const response = await fetch(href);
    expect([href, response.status]).toEqual([href, 200]);
    const { hash, pathname } = new URL(href);
    if (hash && pathname === "/") expect(await response.text()).toContain(`id="${hash.slice(1)}"`);
  }
}, 30_000);

test("the card shows what each party learns, and hides the rest", async () => {
  const [page] = await open("/");
  const card = page.locator(".card");
  await page.getByRole("button", { name: "Our relay" }).click();
  expect(await card.innerText()).toContain("A Nym exit's, not yours");
  expect(await card.innerText()).not.toContain("Everything you typed");
  await page.getByRole("button", { name: "The project" }).click();
  expect(await card.innerText()).toContain("Everything you typed");
  await page.context().close();
}, 30_000);

test("the menu closes on a phone, and leads to the first step", async () => {
  const [page] = await open("/", { viewport: { width: 375, height: 812 } });
  await page.getByRole("button", { name: "Menu" }).click();
  await page.locator("#menu").getByRole("link", { name: "Who sees what" }).click();
  await page.locator("#menu").waitFor({ state: "hidden" });
  await page.context().close();

  const [wide] = await open("/#sees", { viewport: { width: 1440, height: 900 } });
  await wide.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "How it works" }).click();
  await wide.waitForTimeout(1500);
  expect(await wide.getByText("Step 1 of 6").isVisible()).toBe(true);
  expect(await wide.getByText("Step 6 of 6").isVisible()).toBe(false);
  await wide.context().close();
}, 30_000);

test("the film waits for a click, then plays with sound and subtitles", async () => {
  const [page, problems] = await open("/", { viewport: { width: 1440, height: 900 } });
  const film = page.locator(".tour video");
  await film.scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelector("video")?.src.startsWith("blob:"));
  expect(await film.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
  await film.click();
  await film.evaluate((v: HTMLVideoElement) => {
    for (const track of v.textTracks) track.mode = "showing";
  });
  await page.waitForFunction(() => {
    const v = document.querySelector("video");
    return v && v.currentTime > 0.3 && !v.muted && (v.textTracks[0]?.cues?.length ?? 0) > 30;
  });
  expect(problems).toEqual([]);
  await page.context().close();
}, 30_000);

test("an old link into the app still opens the app", async () => {
  const [page] = await open("/#report");
  await page.waitForURL(at("/app#report"));
  await page.context().close();
}, 30_000);

for (const [name, options] of Object.entries({
  "without scripts": { javaScriptEnabled: false },
  "with reduced motion": { reducedMotion: "reduce" },
} satisfies Record<string, BrowserContextOptions>)) {
  test(`the front page shows everything ${name}`, async () => {
    const [page] = await open("/", options);
    for (const text of [
      "Found a hole?",
      "Seal it",
      "Prove it, if you have to",
      "Do not take our word for it",
    ])
      expect(await page.getByText(text, { exact: false }).first().isVisible()).toBe(true);
    await page.waitForTimeout(1200); // The light comes on in 1.1 seconds.
    const faded = await page
      .locator("main *")
      .evaluateAll((all) => all.filter((element) => getComputedStyle(element).opacity === "0").length);
    expect(faded).toBe(0);
    await page.screenshot({ path: `${SHOTS}/site-${name.replaceAll(" ", "-")}.png`, fullPage: true });
    await page.context().close();
  }, 30_000);
}
