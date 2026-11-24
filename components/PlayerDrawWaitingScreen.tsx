"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { acquireChannel } from "@/lib/pusher-client";
import { useRoomSync } from "@/lib/useRoomSync";

export default function PlayerDrawWaitingScreen({
  roomCode,
}: {
  roomCode: string;
}) {
  const router = useRouter();

  useRoomSync({
    roomCode,
    expectedStatus: "RUNNING_ORDER",
  });

  useEffect(() => {
    const { channel, release } = acquireChannel(`room-${roomCode}`);

    const handleRoomUpdated = (data: { status: string }) => {
      if (data.status !== "RUNNING_ORDER") {
        router.refresh();
      }
    };

    const handlePhaseJump = () => {
      router.refresh();
    };

    channel.bind("room-updated", handleRoomUpdated);
    channel.bind("voting-started", handlePhaseJump);
    channel.bind("show-results", handlePhaseJump);

    return () => {
      channel.unbind("room-updated", handleRoomUpdated);
      channel.unbind("voting-started", handlePhaseJump);
      channel.unbind("show-results", handlePhaseJump);
      release();
    };
  }, [roomCode, router]);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center text-white p-6 relative bg-black">
      <div className="absolute inset-0 bg-linear-to-t from-pink-900/40 to-transparent pointer-events-none" />
      <div className="z-10 flex flex-col items-center text-center">
        <div className="animate-pulse mb-8">
          <div className="w-16 h-16 border-4 border-white/20 border-t-pink-500 rounded-full animate-spin mx-auto" />
        </div>
        <h1 className="text-4xl font-black mb-4 bg-clip-text text-transparent bg-linear-to-r from-pink-500 to-purple-500">
          The Draw is Live!
        </h1>
        <p className="text-white/70 text-lg max-w-xs">
          Look at the big screen. The host is drawing the running order right
          now...
        </p>
      </div>
    </div>
  );
}
