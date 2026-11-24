"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { GameStatus } from "@prisma/client";
import { getPusherClient } from "@/lib/pusher-client";
import type { RoomStateSnapshot } from "@/lib/room-state";

interface UseRoomSyncOptions {
  roomCode: string;
  expectedStatus: GameStatus;
  enabled?: boolean;
  onSync?: (snapshot: RoomStateSnapshot) => void;
}

export function useRoomSync({
  roomCode,
  expectedStatus,
  enabled = true,
  onSync,
}: UseRoomSyncOptions) {
  const router = useRouter();
  const onSyncRef = useRef(onSync);
  const lastSyncTimeRef = useRef(0);

  useEffect(() => {
    onSyncRef.current = onSync;
  }, [onSync]);

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;

    const syncNow = async (force = false) => {
      const now = Date.now();
      if (!force && now - lastSyncTimeRef.current < 1000) return;
      lastSyncTimeRef.current = now;

      try {
        const res = await fetch(
          `/api/room/${encodeURIComponent(roomCode)}/state`,
          { cache: "no-store" },
        );
        if (!res.ok || cancelled) return;

        const snapshot: RoomStateSnapshot = await res.json();
        if (cancelled) return;

        if (snapshot.status !== expectedStatus) {
          router.refresh();
          return;
        }

        onSyncRef.current?.(snapshot);
      } catch {
        // Ignore transient network errors; next visibility/online/connected event will retry.
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void syncNow(true);
      }
    };

    const handleOnline = () => {
      void syncNow(true);
    };

    const pusher = getPusherClient();
    const handlePusherConnected = () => {
      void syncNow();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("online", handleOnline);
    pusher.connection.bind("connected", handlePusherConnected);

    // Reconcile once shortly after mount to catch events missed during SSR -> hydration.
    void syncNow(true);

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("online", handleOnline);
      pusher.connection.unbind("connected", handlePusherConnected);
    };
  }, [roomCode, expectedStatus, enabled, router]);
}
