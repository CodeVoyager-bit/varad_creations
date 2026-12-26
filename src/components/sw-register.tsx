"use client";
import { useEffect } from "react";
import { clearDrafts } from "@/lib/draft";

export function SwRegister() {
  useEffect(() => {
    clearDrafts(true);
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  return null;
}
