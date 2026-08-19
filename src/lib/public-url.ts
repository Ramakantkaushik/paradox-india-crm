/**
 * Where the app is reachable from the outside world.
 *
 * This matters more than it looks. A share link is sent to a business and stored
 * as a token in the database; if the origin is wrong the recipient gets a dead
 * link, and the CRM still records a successful send. So the origin is validated
 * before anything is minted, and a bad one is an error rather than a fallback.
 */

const LOCAL_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "0.0.0.0",
  "::1",
  "[::1]",
]);

function isUnreachableHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");

  if (LOCAL_HOSTS.has(h)) return true;
  if (h.endsWith(".local") || h.endsWith(".localhost")) return true;

  // RFC1918 and link-local. A machine on the same office network could open
  // these, but a business on the far end of a WhatsApp message cannot.
  if (/^10\./.test(h)) return true;
  if (/^192\.168\./.test(h)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return true;
  if (/^169\.254\./.test(h)) return true;
  if (/^127\./.test(h)) return true;

  return false;
}

export type PublicOrigin =
  | { ok: true; origin: string; source: "env" | "request" }
  | { ok: false; reason: string; detail: string };

/**
 * @param requestUrl used only as a fallback, and only if it is actually public
 */
export function publicOrigin(requestUrl?: string): PublicOrigin {
  const configured = (process.env.PUBLIC_BASE_URL ?? "").trim().replace(/\/+$/, "");

  const candidates: { value: string; source: "env" | "request" }[] = [];
  if (configured) candidates.push({ value: configured, source: "env" });
  if (requestUrl) {
    try {
      candidates.push({ value: new URL(requestUrl).origin, source: "request" });
    } catch {
      /* ignore an unparseable request URL */
    }
  }

  if (candidates.length === 0) {
    return {
      ok: false,
      reason: "no_public_url",
      detail:
        "PUBLIC_BASE_URL is not set, so there is no address a business could " +
        "open. Deploy the app, or point it at an https tunnel while testing.",
    };
  }

  for (const { value, source } of candidates) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      continue;
    }

    if (isUnreachableHost(url.hostname)) continue;

    // Plain http would work, but this link is a named business's own audit and
    // WhatsApp shows the URL to the recipient. https is not optional.
    if (url.protocol !== "https:") {
      return {
        ok: false,
        reason: "not_https",
        detail: `${url.origin} is not https, so the share link would not be safe to send.`,
      };
    }

    return { ok: true, origin: url.origin, source };
  }

  const shown = candidates[0].value;
  return {
    ok: false,
    reason: "local_url",
    detail:
      `${shown} is a local address — a business could never open it. ` +
      "Set PUBLIC_BASE_URL to the deployed URL (or an https tunnel) before sending.",
  };
}
