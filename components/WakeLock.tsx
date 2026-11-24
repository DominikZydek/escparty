"use client";

import { useEffect, useRef } from "react";

export default function WakeLock() {
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);

  useEffect(() => {
    let active = true;

    const handleRelease = () => {
      wakeLockRef.current = null;
    };

    const requestWakeLock = async () => {
      if (!("wakeLock" in navigator) || !navigator.wakeLock || !active) return;

      try {
        const sentinel = await navigator.wakeLock.request("screen");
        if (!active) {
          sentinel.release().catch(() => {});
          return;
        }
        sentinel.addEventListener("release", handleRelease);
        wakeLockRef.current = sentinel;
      } catch {
        // Wake Lock may be rejected on low battery, background tabs, or unsupported browsers.
      }
    };

    void requestWakeLock();

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible" && !wakeLockRef.current) {
        void requestWakeLock();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      active = false;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      const current = wakeLockRef.current;
      if (current) {
        current.removeEventListener("release", handleRelease);
        wakeLockRef.current = null;
        current.release().catch(() => {});
      }
    };
  }, []);

  return null;
}