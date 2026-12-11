"use client";

import { useState, useEffect, useMemo } from "react";
import Button from "@/components/Button";
import { endVoting } from "@/app/actions/room";
import { useRouter } from "next/navigation";
import { pauseBackgroundMusic, playBackgroundMusic } from "@/lib/audio";
import { acquireChannel } from "@/lib/pusher-client";
import { useRoomSync } from "@/lib/useRoomSync";
import { toYouTubeEmbedUrl } from "@/lib/youtube";
import WakeLock from "@/components/WakeLock";

interface Entry {
  id: string;
  artist: string;
  songTitle: string;
  country: string;
  videoUrl: string | null;
}

interface HostVotingDashboardProps {
  roomCode: string;
  totalPlayers: number;
  initialVotedPlayerIds: string[];
  entries: Entry[];
}

export default function HostVotingDashboard({
  roomCode,
  totalPlayers,
  initialVotedPlayerIds,
  entries,
}: HostVotingDashboardProps) {
  const router = useRouter();
  const [votedIds, setVotedIds] = useState<string[]>(initialVotedPlayerIds);
  const [playerCount, setPlayerCount] = useState<number>(totalPlayers);
  const [isEnding, setIsEnding] = useState(false);
  const [currentEntryIndex, setCurrentEntryIndex] = useState(0);

  const playableEntries = useMemo(
    () => entries.filter((e) => Boolean(toYouTubeEmbedUrl(e.videoUrl))),
    [entries],
  );
  const recapEntries = playableEntries.length > 0 ? playableEntries : entries;

  const votesCount = votedIds.length;
  const progress =
    playerCount > 0 ? Math.min(100, (votesCount / playerCount) * 100) : 0;

  useRoomSync({
    roomCode,
    expectedStatus: "VOTING",
    onSync: (snapshot) => {
      setVotedIds(snapshot.votedPlayerIds);
      setPlayerCount(snapshot.totalPlayers);
    },
  });

  useEffect(() => {
    pauseBackgroundMusic();
    return () => {
      playBackgroundMusic();
    };
  }, []);

  useEffect(() => {
    const { channel, release } = acquireChannel(`room-${roomCode}`);

    const handleVoteCast = (data: { playerId?: string }) => {
      if (!data?.playerId) return;
      const pid = data.playerId;
      setVotedIds((prev) => (prev.includes(pid) ? prev : [...prev, pid]));
    };

    const handleVoteWithdrawn = (data: { playerId?: string }) => {
      if (!data?.playerId) return;
      const pid = data.playerId;
      setVotedIds((prev) => prev.filter((id) => id !== pid));
    };

    const handlePlayerJoined = () => {
      setPlayerCount((prev) => prev + 1);
    };

    const handlePlayerLeft = (data: { playerId?: string }) => {
      setPlayerCount((prev) => Math.max(0, prev - 1));
      if (data?.playerId) {
        setVotedIds((prev) => prev.filter((id) => id !== data.playerId));
      }
    };

    const handleShowResults = () => {
      router.refresh();
    };

    channel.bind("vote-cast", handleVoteCast);
    channel.bind("vote-withdrawn", handleVoteWithdrawn);
    channel.bind("player-joined", handlePlayerJoined);
    channel.bind("player-left", handlePlayerLeft);
    channel.bind("show-results", handleShowResults);

    return () => {
      channel.unbind("vote-cast", handleVoteCast);
      channel.unbind("vote-withdrawn", handleVoteWithdrawn);
      channel.unbind("player-joined", handlePlayerJoined);
      channel.unbind("player-left", handlePlayerLeft);
      channel.unbind("show-results", handleShowResults);
      release();
    };
  }, [roomCode, router]);

  useEffect(() => {
    if (!recapEntries || recapEntries.length <= 1) return;

    const intervalId = setInterval(() => {
      setCurrentEntryIndex((prev) => (prev + 1) % recapEntries.length);
    }, 30000);

    return () => clearInterval(intervalId);
  }, [recapEntries]);

  const handleEndVoting = async () => {
    if (isEnding) return;
    setIsEnding(true);
    try {
      await endVoting(roomCode);
    } catch (error) {
      console.error("Failed to end voting", error);
      setIsEnding(false);
    }
  };

  const safeIndex =
    recapEntries.length > 0 ? currentEntryIndex % recapEntries.length : 0;
  const currentEntry = recapEntries[safeIndex];
  const embedUrl = toYouTubeEmbedUrl(currentEntry?.videoUrl);

  const iframeSrc = embedUrl
    ? `${embedUrl}?autoplay=1&mute=0&controls=0&start=45&end=75&modestbranding=1&rel=0`
    : null;

  return (
    <div className="relative min-h-screen w-full flex items-center justify-center text-white overflow-hidden bg-black">
      <WakeLock />
      {iframeSrc && currentEntry && (
        <div className="absolute inset-0 z-0 pointer-events-none">
          <iframe
            key={currentEntry.id}
            src={iframeSrc}
            className="absolute top-1/2 left-1/2 w-[110vw] h-[110vh] max-w-none -translate-x-1/2 -translate-y-1/2 object-cover"
            allow="autoplay"
          />
          <div className="absolute inset-0 bg-linear-to-t from-black/80 via-black/10 to-black/40" />
        </div>
      )}

      {currentEntry && (
        <div className="absolute bottom-10 left-10 z-20 bg-black/70 backdrop-blur-md border border-white/10 p-4 rounded-2xl shadow-2xl flex items-center gap-4 animate-fade-in w-80">
          <div className="w-12 h-12 bg-pink-600 rounded-full flex items-center justify-center animate-pulse shrink-0">
            🎵
          </div>
          <div className="overflow-hidden">
            <p className="text-xs text-white/50 uppercase tracking-widest mb-1 flex items-center gap-2">
              <span>
                Recap ({safeIndex + 1}/{recapEntries.length})
              </span>
              <span className="w-1 h-1 bg-white/30 rounded-full"></span>
              <span className="text-white/90 font-bold truncate">
                {currentEntry.country}
              </span>
            </p>
            <p className="text-lg font-bold leading-tight truncate">
              {currentEntry.artist}
            </p>
            <p className="text-sm text-pink-400 font-medium truncate">
              {currentEntry.songTitle}
            </p>
          </div>
        </div>
      )}

      <div className="absolute bottom-10 right-10 z-20 bg-black/70 backdrop-blur-md border border-white/10 p-6 rounded-2xl shadow-2xl flex flex-col items-center w-80 animate-fade-in">
        <h2 className="text-lg font-bold mb-3 text-white/90 uppercase tracking-widest text-center">
          Voting Progress
        </h2>

        <div className="text-5xl font-black mb-1 drop-shadow-md">
          {votesCount}{" "}
          <span className="text-2xl text-white/50 font-medium">
            / {playerCount}
          </span>
        </div>
        <p className="text-xs opacity-60 mb-6 uppercase tracking-widest">
          Votes Cast
        </p>

        <div className="w-full h-3 bg-white/10 rounded-full overflow-hidden mb-6 relative">
          <div
            className="h-full bg-linear-to-r from-pink-500 to-purple-600 transition-all duration-1000 ease-out"
            style={{ width: `${progress}%` }}
          />
        </div>

        <Button
          onClick={handleEndVoting}
          disabled={isEnding}
          className="w-full py-3 text-sm"
        >
          {isEnding ? "Calculating..." : "Reveal Results"}
        </Button>
      </div>
    </div>
  );
}
