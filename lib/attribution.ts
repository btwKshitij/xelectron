/**
 * Marketing attribution: where a shopper came from before placing an order.
 *
 * The browser records the landing touch (UTM tags, ad click IDs, Meta's dynamic
 * ad/adset/campaign parameters, external referrer) in a first-party cookie, and
 * order creation copies that cookie onto the order. Isomorphic: no Node or DOM
 * imports, so the client capture and the server reader share one parser.
 */

export const ATTRIBUTION_COOKIE = "xe_attr";
export const ATTRIBUTION_MAX_AGE_DAYS = 90;

/** Query keys that identify a marketing touch. These survive canonical URL cleanup. */
export const TRACKING_QUERY_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "utm_id",
  "fbclid",
  "gclid",
  "gbraid",
  "wbraid",
  "ttclid",
  "msclkid",
  "ad_id",
  "adset_id",
  "campaign_id",
  "ad_name",
  "adset_name",
  "campaign_name",
  "placement",
  "site_source_name",
] as const;

export type AttributionTouch = {
  /** ISO timestamp of the landing. */
  at: string;
  source?: string;
  medium?: string;
  campaign?: string;
  content?: string;
  term?: string;
  adId?: string;
  adsetId?: string;
  campaignId?: string;
  adName?: string;
  adsetName?: string;
  campaignName?: string;
  placement?: string;
  siteSource?: string;
  /** Click identifiers. Only the presence/value matters; they are opaque. */
  fbclid?: string;
  gclid?: string;
  ttclid?: string;
  msclkid?: string;
  referrer?: string;
  landingPage?: string;
};

export type Attribution = {
  first?: AttributionTouch;
  last?: AttributionTouch;
  /** Set when an order checked for a source and found none (direct visit). */
  checkedAt?: string;
};

const MAX_VALUE_LENGTH = 150;

function clean(value: unknown, max = MAX_VALUE_LENGTH): string | undefined {
  if (typeof value !== "string") return undefined;
  // Strip control characters; Meta's {{ad.name}} macros can contain anything else.
  const trimmed = value.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!trimmed || /^\{\{.*\}\}$/.test(trimmed)) return undefined; // unexpanded macro
  return trimmed.slice(0, max);
}

const TOUCH_KEYS: (keyof AttributionTouch)[] = [
  "at", "source", "medium", "campaign", "content", "term", "adId", "adsetId", "campaignId",
  "adName", "adsetName", "campaignName", "placement", "siteSource", "fbclid", "gclid", "ttclid",
  "msclkid", "referrer", "landingPage",
];

function sanitizeTouch(input: unknown): AttributionTouch | undefined {
  if (!input || typeof input !== "object") return undefined;
  const raw = input as Record<string, unknown>;
  const touch: Partial<AttributionTouch> = {};
  for (const key of TOUCH_KEYS) {
    const max = key === "fbclid" || key === "gclid" || key === "landingPage" || key === "referrer" ? 300 : MAX_VALUE_LENGTH;
    const value = clean(raw[key], max);
    if (value) touch[key] = value;
  }
  if (!touch.at || Number.isNaN(Date.parse(touch.at))) return undefined;
  return touch as AttributionTouch;
}

export function sanitizeAttribution(input: unknown): Attribution | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Record<string, unknown>;
  const first = sanitizeTouch(raw.first);
  const last = sanitizeTouch(raw.last);
  if (!first && !last) return null;
  return { ...(first ? { first } : {}), ...(last ? { last } : {}) };
}

export function parseAttributionCookie(value: string | null | undefined): Attribution | null {
  if (!value) return null;
  try {
    return sanitizeAttribution(JSON.parse(decodeURIComponent(value)));
  } catch {
    return null;
  }
}

export function serializeAttribution(attribution: Attribution): string {
  return encodeURIComponent(JSON.stringify(attribution));
}

/**
 * Builds a touch from a landing URL and document.referrer.
 * Returns `paid: true` when the URL carries campaign parameters or a click ID.
 */
export function touchFromLanding(
  href: string,
  referrer: string,
  ownHost: string,
): { touch: AttributionTouch; paid: boolean } | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  const q = (key: string) => clean(url.searchParams.get(key));
  const clickId = (key: string) => {
    const value = url.searchParams.get(key);
    return value && /^[A-Za-z0-9._-]{1,300}$/.test(value) ? value : undefined;
  };

  let externalReferrer: string | undefined;
  if (referrer) {
    try {
      const ref = new URL(referrer);
      const sameSite = (host: string) => host.replace(/^www\./, "") === ownHost.replace(/^www\./, "");
      if (/^https?:$/.test(ref.protocol) && !sameSite(ref.hostname)) {
        // Origin + path only: referrer query strings can carry other sites' tokens.
        externalReferrer = clean(`${ref.origin}${ref.pathname}`, 300);
      }
    } catch {
      /* ignore malformed referrer */
    }
  }

  const touch: AttributionTouch = {
    at: new Date().toISOString(),
    source: q("utm_source"),
    medium: q("utm_medium"),
    campaign: q("utm_campaign"),
    content: q("utm_content"),
    term: q("utm_term"),
    adId: q("ad_id"),
    adsetId: q("adset_id"),
    campaignId: q("campaign_id") || q("utm_id"),
    adName: q("ad_name"),
    adsetName: q("adset_name"),
    campaignName: q("campaign_name"),
    placement: q("placement"),
    siteSource: q("site_source_name"),
    fbclid: clickId("fbclid"),
    gclid: clickId("gclid") || clickId("gbraid") || clickId("wbraid"),
    ttclid: clickId("ttclid"),
    msclkid: clickId("msclkid"),
    referrer: externalReferrer,
    landingPage: clean(url.pathname, 300),
  };

  const paid = TRACKING_QUERY_KEYS.some((key) => url.searchParams.has(key));
  if (!paid && !externalReferrer) return null; // direct or internal navigation

  const compact = Object.fromEntries(Object.entries(touch).filter(([, v]) => v !== undefined)) as AttributionTouch;
  return { touch: compact, paid };
}

/**
 * First touch is kept for 90 days. Last touch is replaced by every campaign/ad
 * click, but a plain referral (e.g. returning from a payment gateway) never
 * overwrites an earlier touch.
 */
export function mergeAttribution(existing: Attribution | null, next: { touch: AttributionTouch; paid: boolean }): Attribution | null {
  if (!existing) return { first: next.touch, last: next.touch };
  if (!next.paid) return null; // no change
  return { first: existing.first ?? next.touch, last: next.touch };
}

// ─── Display helpers ─────────────────────────────────────────────────────────

export type TouchSummary = {
  platform: string;
  channel: "Paid ad" | "Campaign link" | "Organic search" | "Social" | "Referral";
  campaign?: string;
  adset?: string;
  ad?: string;
};

const SEARCH_ENGINES = /(^|\.)(google|bing|yahoo|duckduckgo|yandex|baidu|ecosia)\./i;
const SOCIAL = /(^|\.)(facebook|fb|instagram|messenger|whatsapp|youtube|t\.co|twitter|x|linkedin|pinterest|reddit|threads|snapchat)\./i;

function hostOf(url?: string) {
  if (!url) return "";
  try {
    return new URL(url).hostname.replace(/^(www|m|l|lm)\./, "");
  } catch {
    return "";
  }
}

function platformFromSource(source: string): string {
  const s = source.toLowerCase();
  if (/^(facebook|fb|meta|instagram|ig|an|msg|messenger)$/.test(s) || s.includes("facebook") || s.includes("instagram")) {
    return s.startsWith("ig") || s.includes("instagram") ? "Meta (Instagram)" : "Meta (Facebook)";
  }
  if (s.includes("google") || s === "adwords") return "Google";
  if (s.includes("youtube")) return "YouTube";
  if (s.includes("tiktok")) return "TikTok";
  if (s.includes("bing") || s.includes("microsoft")) return "Microsoft";
  if (s.includes("whatsapp")) return "WhatsApp";
  if (s.includes("email") || s.includes("newsletter")) return "Email";
  return source;
}

export function summarizeTouch(touch: AttributionTouch): TouchSummary {
  const campaign = touch.campaignName || touch.campaign;
  const adset = touch.adsetName || touch.term;
  const ad = touch.adName || touch.content;
  const isMetaSite = touch.siteSource ? /^(fb|ig|an|msg)$/i.test(touch.siteSource) : false;

  if (touch.fbclid || isMetaSite || touch.adId) {
    const hint = `${touch.siteSource || ""} ${touch.source || ""} ${touch.placement || ""}`.toLowerCase();
    const platform = /\big\b|instagram/.test(hint)
      ? "Meta (Instagram)"
      : /\bfb\b|facebook/.test(hint)
        ? "Meta (Facebook)"
        : "Meta";
    const paid = Boolean(touch.adId || touch.campaignId || /cpc|paid|ads?$/i.test(touch.medium || "") || touch.fbclid);
    return { platform, channel: paid ? "Paid ad" : "Social", campaign, adset, ad };
  }
  if (touch.gclid) return { platform: "Google Ads", channel: "Paid ad", campaign, adset, ad };
  if (touch.ttclid) return { platform: "TikTok Ads", channel: "Paid ad", campaign, adset, ad };
  if (touch.msclkid) return { platform: "Microsoft Ads", channel: "Paid ad", campaign, adset, ad };
  if (touch.source) {
    const paid = /cpc|ppc|paid|ads?$|display|cpm/i.test(touch.medium || "");
    return { platform: platformFromSource(touch.source), channel: paid ? "Paid ad" : "Campaign link", campaign, adset, ad };
  }
  const host = hostOf(touch.referrer);
  if (SEARCH_ENGINES.test(`${host}.`) || SEARCH_ENGINES.test(host)) {
    return { platform: host.split(".")[0].replace(/^./, (c) => c.toUpperCase()), channel: "Organic search" };
  }
  if (SOCIAL.test(`${host}.`) || SOCIAL.test(host)) {
    return { platform: platformFromSource(host.split(".")[0]), channel: "Social" };
  }
  return { platform: host || "Unknown", channel: "Referral" };
}
