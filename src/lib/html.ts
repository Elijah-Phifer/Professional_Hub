/** Hub text (plain text + small markdown subset) → HTML, for the website. Mirrors latex.ts. */

export function escHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

const TOKEN = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*(.+?)\*\*|\*(.+?)\*|"([^"]+)"/g;

/** Inline markdown → HTML: [text](url) opens in a new tab, **bold**, *italic*, "curly quotes". */
export function mdHtml(s: string): string {
  let out = "";
  let last = 0;
  for (const m of s.matchAll(TOKEN)) {
    out += escHtml(s.slice(last, m.index));
    const [, linkText, url, bold, italic, quoted] = m;
    if (url !== undefined) out += `<a href="${escHtml(url)}" target="_blank">${mdHtml(linkText!)}</a>`;
    else if (bold !== undefined) out += `<strong>${mdHtml(bold)}</strong>`;
    else if (italic !== undefined) out += `<em>${mdHtml(italic)}</em>`;
    else out += `“${mdHtml(quoted!)}”`;
    last = m.index! + m[0].length;
  }
  return out + escHtml(s.slice(last));
}

/** Blank-line separated paragraphs → <p> blocks. */
export function paragraphs(s: string): string {
  return s
    .split(/\n\s*\n/)
    .map((p) => p.trim().replace(/\s*\n\s*/g, " "))
    .filter(Boolean)
    .map((p) => `<p>${mdHtml(p)}</p>`)
    .join("\n");
}

/** Strip the markdown subset, leaving plain text. */
export function mdPlain(s: string): string {
  return s.replace(TOKEN, (_m, linkText, _url, bold, italic, quoted) => linkText ?? bold ?? italic ?? `“${quoted}”`);
}

const SHORT_MONTHS = ["Jan.", "Feb.", "March", "April", "May", "June", "July", "Aug.", "Sept.", "Oct.", "Nov.", "Dec."];

/** "2025-08" → "Aug. 2025", "present" → "present" (the template's style). */
export function shortDate(d: string): string {
  if (d === "present") return "present";
  const [y, m] = d.split("-");
  return m ? `${SHORT_MONTHS[Number(m) - 1]} ${y}` : y!;
}

export function shortRange(item: { start?: string; end?: string; dateLabel?: string }): string {
  if (item.dateLabel) return item.dateLabel;
  return [item.start, item.end].filter((x): x is string => !!x).map(shortDate).join(" - ");
}
