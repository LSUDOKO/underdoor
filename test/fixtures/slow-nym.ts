/** Stands in for `src/agent/run.ts`. The search text says how it behaves. */
process.once("message", async ({ search }: { search: string }) => {
  if (search === "never") return setTimeout(() => {}, 60_000);
  process.send?.({ connected: true });
  if (search === "dies") process.exit(1);
  if (search === "bad exit") return process.send?.({ error: "The exit is silent." });
  if (search === "bad exit while sending") {
    process.send?.({ trace: { flow: "drop", host: "a", ms: 1, outcome: "failed", at: 0 } });
    return process.send?.({ error: "The exit is silent." });
  }
  // Longer than the limit for connecting, which no longer counts.
  setTimeout(() => process.send?.({ result: "done" }), 2_000);
});
