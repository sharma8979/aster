/**
 * CSRF defence-in-depth for cookie-authenticated, state-changing API calls: if the browser sends an Origin header
 * it must match the host the request was addressed to (or an explicitly allowed app URL). Requests without an Origin
 * header (curl, server-to-server) are not browser-initiated cross-site requests and are left to normal auth.
 */
export function isAllowedOrigin(origin: string | null, hosts: (string | null | undefined)[], allowedUrls: (string | undefined)[] = []): boolean {
  if (!origin) return true;
  let o: URL;
  try { o = new URL(origin); } catch { return false; }
  if (o.protocol !== "http:" && o.protocol !== "https:") return false;
  const allowed = new Set<string>();
  for (const h of hosts) if (h) allowed.add(h.split(",")[0].trim().toLowerCase());
  for (const u of allowedUrls) { if (!u) continue; try { allowed.add(new URL(u).host.toLowerCase()); } catch { /* ignore bad config */ } }
  return allowed.has(o.host.toLowerCase());
}