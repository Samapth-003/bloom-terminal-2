/* Is this page open somewhere only its user can see it? A public website is not such a place. Reads the address, never changes it. */
export function isPrivatePlace(host) {
  const h = String(host ?? "").toLowerCase().replace(/^\[|\]$/g, "");
  return h === "localhost" || h === "::1" || h.endsWith(".localhost") || h.endsWith(".local") || /^127\.\d+\.\d+\.\d+$/.test(h) || /^10\.\d+\.\d+\.\d+$/.test(h) || /^192\.168\.\d+\.\d+$/.test(h) || /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(h);
}
