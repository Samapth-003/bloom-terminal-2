// Turns a person's own text into searchable records.
import { BloomError } from "../../shared/bloom-core.js";

const SIZE = 900;
/** Long text is split at paragraphs, so each result points to a part and not to a whole book. */
export function fromText(text, { id, title, source, at, instrument } = {}) {
  const clean = String(text ?? "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (!clean.trim()) throw new BloomError("INVALID_INPUT", "There is no text to add");
  if (clean.includes("\0")) throw new BloomError("INVALID_INPUT", "This is not a text file");
  if (clean.length > 5_000_000) throw new BloomError("TOO_LARGE", "Add 50 lakh characters or fewer at a time");
  const parts = [];
  for (const p of clean.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean)) {
    for (let rest = p; rest; ) {
      let cut = rest.length;
      if (cut > SIZE * 2) {
        const stop = Math.max(rest.lastIndexOf(". ", SIZE * 2), rest.lastIndexOf("। ", SIZE * 2), rest.lastIndexOf("\n", SIZE * 2));
        cut = stop > SIZE / 2 ? stop + 1 : Math.max(rest.lastIndexOf(" ", SIZE * 2), 0) || SIZE * 2;
      }
      const piece = rest.slice(0, cut).trim();
      const last = parts.length - 1;
      if (last >= 0 && parts[last].length + piece.length < SIZE) parts[last] += "\n\n" + piece;
      else parts.push(piece);
      rest = rest.slice(cut).trim();
    }
  }
  return parts.map((body, i) => ({
    uid: `${id}-${i + 1}`,
    ...(instrument ? { instrument } : {}),
    at,
    source: { name: source || title || "Your document" },
    quality: "user",
    title: parts.length > 1 ? `${title}, part ${i + 1} of ${parts.length}` : title,
    body,
  }));
}
