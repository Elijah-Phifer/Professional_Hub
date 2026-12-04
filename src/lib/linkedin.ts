/**
 * LinkedIn post URLs carry a numeric activity id whose top bits are the post's creation time
 * (milliseconds since 1970, shifted left 22 bits), so a pasted link tells us when it was posted.
 * Pure functions: used by the website generator and by the dashboard.
 */

export interface LinkedInPost {
  id: string;
  /** YYYY-MM-DD the post was published. */
  date: string;
  url: string;
}

export function parseLinkedIn(url: string): LinkedInPost | null {
  const m = url.match(/(?:activity|share|ugcPost)[:-](\d{16,20})/);
  if (!m) return null;
  const ms = Number(BigInt(m[1]!) >> 22n);
  // Sanity check: LinkedIn launched in 2003; anything outside 2003..next year is not a timestamp.
  if (ms < Date.UTC(2003, 0, 1) || ms > Date.now() + 365 * 864e5) return null;
  return { id: m[1]!, date: new Date(ms).toISOString().slice(0, 10), url: url.trim() };
}
