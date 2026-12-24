/** Stands in for `src/agent/run.ts`. The search text says how it behaves. */
process.once("message", async ({ search }: { search: string }) => {
  if (search === "never") return setTimeout(() => {}, 60_000);
  process.send?.({ connected: true });
  if (search === "dies") process.exit(1);
  // Longer than the limit for connecting, which no longer counts.
  setTimeout(() => process.send?.({ result: "done" }), 2_000);
});
