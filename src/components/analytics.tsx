"use client";
import Script from "next/script";
import { useEffect, useSyncExternalStore } from "react";

const ID = process.env.NEXT_PUBLIC_GA_ID; // G-…; without it nothing loads
const STAFF_KEY = "varad-staff-browser";

/** Rendered in Admin: visits from a browser the shop's team uses would drown out the customers'. */
export function StaffBrowser() {
  useEffect(() => localStorage.setItem(STAFF_KEY, "1"), []);
  return null;
}

const isStaff = () => {
  try {
    return localStorage.getItem(STAFF_KEY) !== null;
  } catch {
    return true; // storage blocked: this visitor doesn't want to be followed around either
  }
};

/**
 * Google Analytics 4 on the shop's pages only, never in Admin or Delivery. Later page views come from
 * the stream's "page changes based on browser history events" (keep it on in GA). Loaded once the
 * page has finished, so it doesn't slow the shop down. The privacy policy describes this.
 */
export function Analytics() {
  const off = useSyncExternalStore(() => () => {}, isStaff, () => true) || !ID;
  useEffect(() => {
    if (off) return;
    const flags = window as unknown as Record<string, boolean>;
    flags[`ga-disable-${ID}`] = false;
    return () => {
      flags[`ga-disable-${ID}`] = true; // moved on to Admin or Delivery without a reload
    };
  }, [off]);
  if (off) return null;
  return (
    <>
      <Script id="ga-setup" strategy="lazyOnload">
        {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag("js",new Date());gtag("config","${ID}",{allow_google_signals:false,allow_ad_personalization_signals:false})`}
      </Script>
      <Script src={`https://www.googletagmanager.com/gtag/js?id=${ID}`} strategy="lazyOnload" />
    </>
  );
}
