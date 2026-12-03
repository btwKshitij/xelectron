import { Megaphone } from "lucide-react";
import { sanitizeAttribution, summarizeTouch, type AttributionTouch } from "@/lib/attribution";

const timestamp = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
});

const CHANNEL_STYLES: Record<string, string> = {
  "Paid ad": "bg-blue-50 text-blue-700 ring-blue-200",
  "Campaign link": "bg-violet-50 text-violet-700 ring-violet-200",
  Social: "bg-pink-50 text-pink-700 ring-pink-200",
  "Organic search": "bg-emerald-50 text-emerald-700 ring-emerald-200",
  Referral: "bg-slate-50 text-slate-700 ring-slate-200",
};

function Row({ label, value, mono }: { label: string; value?: string; mono?: boolean }) {
  if (!value) return null;
  return (
    <div className="grid grid-cols-[88px_minmax(0,1fr)] gap-2 text-xs">
      <dt className="text-black/50">{label}</dt>
      <dd className={`break-words text-black/85 ${mono ? "font-mono text-[11px]" : "font-medium"}`} title={value}>
        {value}
      </dd>
    </div>
  );
}

function TouchDetails({ touch, heading }: { touch: AttributionTouch; heading?: string }) {
  const summary = summarizeTouch(touch);
  const clickIds = [
    touch.fbclid && "Meta click ID (fbclid)",
    touch.gclid && "Google click ID",
    touch.ttclid && "TikTok click ID",
    touch.msclkid && "Microsoft click ID",
  ].filter(Boolean) as string[];

  return (
    <div className="space-y-2.5">
      {heading ? <p className="text-[11px] font-semibold uppercase tracking-wider text-black/45">{heading}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-black">{summary.platform}</span>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${CHANNEL_STYLES[summary.channel]}`}>
          {summary.channel}
        </span>
      </div>
      <dl className="space-y-1.5">
        <Row label="Campaign" value={summary.campaign} />
        <Row label="Ad set" value={summary.adset} />
        <Row label="Ad" value={summary.ad} />
        <Row label="Placement" value={touch.placement} />
        <Row label="Campaign ID" value={touch.campaignId} mono />
        <Row label="Ad set ID" value={touch.adsetId} mono />
        <Row label="Ad ID" value={touch.adId} mono />
        <Row label="Source" value={[touch.source, touch.medium].filter(Boolean).join(" / ") || undefined} />
        <Row label="Referrer" value={touch.referrer} />
        <Row label="Landed on" value={touch.landingPage} mono />
        <Row label="Click ID" value={clickIds.length ? `✓ ${clickIds.join(", ")}` : undefined} />
        <Row label="Visited" value={timestamp.format(new Date(touch.at))} />
      </dl>
    </div>
  );
}

function sameTouch(a: AttributionTouch, b: AttributionTouch) {
  return a.at === b.at;
}

export function OrderSourceCard({ attribution }: { attribution: unknown }) {
  const data = sanitizeAttribution(attribution);
  // null/missing: the order predates source tracking.
  const tracked = Boolean(attribution && typeof attribution === "object");
  const last = data?.last ?? data?.first;
  const first = data?.first;

  return (
    <div className="space-y-3 overflow-hidden rounded-xl border border-black/10 bg-white p-5 shadow-sm">
      <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-black/75">
        <Megaphone className="size-4 text-black/60" />
        <span>Order source</span>
      </h3>
      {!last ? (
        tracked ? (
          <div className="space-y-1">
            <p className="text-sm font-semibold text-black">Direct visit</p>
            <p className="text-xs text-black/55">
              The shopper did not arrive from an ad, campaign link or another website (typed the address, used a
              bookmark, or the app hid the referrer) in the last 90 days.
            </p>
          </div>
        ) : (
          <div className="space-y-1">
            <p className="text-sm font-semibold text-black/70">Not tracked</p>
            <p className="text-xs text-black/55">
              This order was placed before order-source tracking was enabled. Orders placed from now on will show
              their source here.
            </p>
          </div>
        )
      ) : (
        <>
          <TouchDetails touch={last} heading={first && !sameTouch(first, last) ? "Last click before order" : undefined} />
          {first && !sameTouch(first, last) ? (
            <div className="border-t border-black/10 pt-3">
              <TouchDetails touch={first} heading="First visit" />
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
