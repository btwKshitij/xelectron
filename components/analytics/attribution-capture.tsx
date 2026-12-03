"use client";

import { useEffect } from "react";
import {
  ATTRIBUTION_COOKIE,
  ATTRIBUTION_MAX_AGE_DAYS,
  mergeAttribution,
  parseAttributionCookie,
  serializeAttribution,
  touchFromLanding,
} from "@/lib/attribution";

function readCookie(name: string) {
  const match = document.cookie.split("; ").find((part) => part.startsWith(`${name}=`));
  return match ? match.slice(name.length + 1) : null;
}

/**
 * Records the landing touch (ad click, UTM link or external referrer) once per
 * full page load. Runs in the browser so CDN-cached pages are still attributed.
 */
export default function AttributionCapture() {
  useEffect(() => {
    try {
      const { hostname, href, protocol } = window.location;
      if (window.location.pathname.startsWith("/dashboard")) return;
      const next = touchFromLanding(href, document.referrer, hostname);
      if (!next) return;
      const merged = mergeAttribution(parseAttributionCookie(readCookie(ATTRIBUTION_COOKIE)), next);
      if (!merged) return;

      const domain = /(^|\.)xelectron\.com$/.test(hostname) ? "; Domain=.xelectron.com" : "";
      const secure = protocol === "https:" ? "; Secure" : "";
      document.cookie = `${ATTRIBUTION_COOKIE}=${serializeAttribution(merged)}; Path=/; Max-Age=${
        ATTRIBUTION_MAX_AGE_DAYS * 86400
      }; SameSite=Lax${domain}${secure}`;
    } catch {
      /* attribution must never break the storefront */
    }
  }, []);

  return null;
}
