/** Helpers for turning hub text (plain text + a small markdown subset) into LaTeX. */

const SPECIAL: Record<string, string> = {
  "\\": "\\textbackslash{}",
  "&": "\\&",
  "%": "\\%",
  $: "\\$",
  "#": "\\#",
  _: "\\_",
  "{": "\\{",
  "}": "\\}",
  "~": "\\textasciitilde{}",
  "^": "\\textasciicircum{}",
};

/** Escape LaTeX special characters in plain text. */
export function esc(s: string): string {
  return s.replace(/[\\&%$#_{}~^]/g, (c) => SPECIAL[c]!);
}

/** Escape a URL for use inside \href{...}. */
export function escUrl(url: string): string {
  return url.replace(/[%#\\]/g, (c) => `\\${c}`);
}

/** A URL without its scheme and trailing slash, for display. */
export function displayUrl(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
}

const TOKEN = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*(.+?)\*\*|\*(.+?)\*|"([^"]+)"/g;

/**
 * Markdown subset → LaTeX: [text](url), **bold**, *italic*, "quotes" (curly quotes).
 * Everything else is escaped. Markup can nest (e.g. a quote inside italics).
 */
export function md(s: string): string {
  let out = "";
  let last = 0;
  for (const m of s.matchAll(TOKEN)) {
    out += esc(s.slice(last, m.index));
    const [, linkText, url, bold, italic, quoted] = m;
    if (url !== undefined) out += `\\href{${escUrl(url)}}{${md(linkText!)}}`;
    else if (bold !== undefined) out += `\\textbf{${md(bold)}}`;
    else if (italic !== undefined) out += `\\textit{${md(italic)}}`;
    else out += `\`\`${md(quoted!)}''`;
    last = m.index! + m[0].length;
  }
  return out + esc(s.slice(last));
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** "2025-08" → "August 2025", "2024" → "2024", "present" → "Present". */
export function formatDate(d: string): string {
  if (d === "present") return "Present";
  const [y, m] = d.split("-");
  return m ? `${MONTHS[Number(m) - 1]} ${y}` : y!;
}

export function dateRange(item: { start?: string; end?: string; dateLabel?: string }): string {
  if (item.dateLabel) return item.dateLabel;
  const parts = [item.start, item.end].filter((x): x is string => !!x).map(formatDate);
  return parts.join(" - ");
}

/** Add a trailing period unless the text already ends in sentence punctuation. */
export function sentence(latex: string, raw: string = latex): string {
  return /[.?!]$/.test(raw.trim()) ? latex : `${latex}.`;
}
