// Reads every page of a Bloom v2 view, or any address that returns a list of records.
import { BloomError } from "../../shared/bloom-core.js";
import { MAX_ROWS } from "./index.js";

/**
 * fetchAll("https://host/v2/view?instrument=NSE%3AINFY", { key }) returns
 * { records, sample, collectedAt }. It fails rather than return part of the data.
 */
export async function fetchAll(address, { key, fetcher = fetch } = {}) {
  let base;
  try {
    base = new URL(address, globalThis.location?.href);
  } catch {
    throw new BloomError("INVALID_INPUT", "Enter a full address, starting with https://");
  }
  if (!/^https?:$/.test(base.protocol))
    throw new BloomError("INVALID_INPUT", "Enter a full address, starting with https://");
  const records = [];
  let total = null,
    sample = false,
    collectedAt = null;
  for (;;) {
    const page = new URL(base);
    if (records.length) page.searchParams.set("offset", records.length);
    let response;
    try {
      response = await fetcher(page.href, {
        headers: key ? { Authorization: "Bearer " + key } : {},
        cache: "no-store",
        signal: AbortSignal.timeout(30000),
      });
    } catch {
      throw new BloomError("UNAVAILABLE", "Could not reach that address, or it does not allow this page to read it");
    }
    if (response.status === 401 || response.status === 403)
      throw new BloomError("UNAUTHENTICATED", "That address needs a valid key");
    if (!response.ok)
      throw new BloomError("UPSTREAM_INVALID", "That address answered with error " + response.status);
    let body;
    try {
      body = await response.json();
    } catch {
      throw new BloomError("UPSTREAM_INVALID", "That address did not return JSON");
    }
    const rows = Array.isArray(body) ? body : body?.records;
    if (!Array.isArray(rows))
      throw new BloomError("UPSTREAM_INVALID", "That address did not return a list of records");
    // New rows arriving between pages would shift the offsets and repeat or lose some.
    if (total !== null && body.total !== total)
      throw new BloomError("CONFLICT", "The data changed while it was being read. Try again");
    total = body.total ?? null;
    sample ||= body.mode === "sample";
    collectedAt ??= body.collectedAt ?? null;
    for (const r of rows) records.push(r);
    if (records.length > MAX_ROWS)
      throw new BloomError("TOO_LARGE", "There are more than 1,00,000 rows. Narrow the request");
    if (!body.more) break;
    if (!rows.length)
      throw new BloomError("UPSTREAM_INVALID", "That address sent an empty page but says there is more");
  }
  return { records, sample, collectedAt };
}
