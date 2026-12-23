/** Stands in for the mixnet in UI tests. Every request goes to the test server, which plays each remote host. */
export const connectMixnet = async () => (url: string, init?: RequestInit) =>
  fetch(`/proxy?url=${encodeURIComponent(url)}`, init);
