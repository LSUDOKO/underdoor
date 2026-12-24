import { expect, test } from "bun:test";

/** A visitor compares the file with this fingerprint, so the one in the repository may never be out of date. */
test("the published fingerprint is the one of the offline copy that this source builds", async () => {
  const published = await Bun.file("docs/offline.json").json();
  expect(await Bun.spawn(["bun", "scripts/build.ts"], { stdout: "ignore" }).exited).toBe(0);
  const file = Bun.file(`dist/${published.file}`);
  const sha256 = new Bun.CryptoHasher("sha256").update(await file.bytes()).digest("hex");
  expect(published).toEqual({ file: "underdoor-offline.html", bytes: file.size, sha256 });
}, 30_000);
