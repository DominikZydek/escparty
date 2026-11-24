"use client";

import Pusher, { Channel } from "pusher-js";

let pusherInstance: Pusher | null = null;
const channelRefCounts = new Map<string, number>();
const unsubscribeTimers = new Map<string, ReturnType<typeof setTimeout>>();

export function getPusherClient(): Pusher {
  if (!pusherInstance) {
    pusherInstance = new Pusher(process.env.NEXT_PUBLIC_PUSHER_KEY!, {
      cluster: process.env.NEXT_PUBLIC_PUSHER_CLUSTER!,
      authEndpoint: "/api/pusher/auth",
    });
  }
  return pusherInstance;
}

export function acquireChannel(channelName: string): {
  pusher: Pusher;
  channel: Channel;
  release: () => void;
} {
  const pusher = getPusherClient();

  const pendingTimer = unsubscribeTimers.get(channelName);
  if (pendingTimer) {
    clearTimeout(pendingTimer);
    unsubscribeTimers.delete(channelName);
  }

  const currentCount = channelRefCounts.get(channelName) ?? 0;
  channelRefCounts.set(channelName, currentCount + 1);

  const channel = pusher.channel(channelName) ?? pusher.subscribe(channelName);

  let released = false;
  const release = () => {
    if (released) return;
    released = true;

    const nextCount = Math.max(0, (channelRefCounts.get(channelName) ?? 1) - 1);
    channelRefCounts.set(channelName, nextCount);

    if (nextCount === 0) {
      // Grace period avoids dropping the subscription during Next.js router.refresh() phase swaps.
      const timer = setTimeout(() => {
        unsubscribeTimers.delete(channelName);
        if ((channelRefCounts.get(channelName) ?? 0) === 0) {
          pusher.unsubscribe(channelName);
          channelRefCounts.delete(channelName);
        }
      }, 1500);
      unsubscribeTimers.set(channelName, timer);
    }
  };

  return { pusher, channel, release };
}
