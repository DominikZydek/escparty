"use client";

import { getCountryCode } from "@/lib/countries";
import React, { useState, useEffect, useMemo, useRef } from "react";
import type { Channel } from "pusher-js";
import {
  Player,
  Vote,
  Entry as PrismaEntry,
  Contest,
  ResultsStage,
} from "@prisma/client";
import Button from "@/components/Button";
import {
  setNextVoter,
  revealNextPoint,
  revealAllPoints,
  finishGame,
  showFinalScoreboard,
} from "@/app/actions/room";
import { pauseBackgroundMusic } from "@/lib/audio";
import { acquireChannel } from "@/lib/pusher-client";
import { useRoomSync } from "@/lib/useRoomSync";
import {
  calculateScoreboardEntries,
  EUROVISION_POINTS_ASC,
  getSortedVotingPlayers,
  getWinnerEntry,
} from "@/lib/scoring";
import { toYouTubeEmbedUrl } from "@/lib/youtube";

import { EmojiCanvas } from "./results/EmojiCanvas";
import { ScoreboardGrid, CalculatedEntry } from "./results/ScoreboardGrid";
import WakeLock from "@/components/WakeLock";

type Entry = PrismaEntry & { songTitle?: string; title?: string };
type VoteWithEntry = Vote & { entry: Entry };
type PlayerWithVotes = Player & {
  votes: VoteWithEntry[];
  avatar: { url: string } | null;
};

interface ResultsScreenProps {
  contest: Contest;
  roomCode: string;
  isHost: boolean;
  currentPlayerId: string | undefined;
  players: PlayerWithVotes[];
  entries: Entry[];
  initialCurrentVoterId: string | null;
  initialRevealedIndex?: number;
  initialResultsStage?: ResultsStage;
}

const AVAILABLE_EMOJIS = ["flag", "❤️", "🔥", "👏", "🤯", "💩"];

export default function ResultsScreen({
  contest,
  roomCode,
  isHost,
  currentPlayerId,
  players,
  entries,
  initialCurrentVoterId,
  initialRevealedIndex = -1,
  initialResultsStage = "PRESENTING",
}: ResultsScreenProps) {
  const [resultsStage, setResultsStage] =
    useState<ResultsStage>(initialResultsStage);
  const [currentVoterId, setCurrentVoterId] = useState<string | null>(
    initialCurrentVoterId,
  );
  const [revealedIndex, setRevealedIndex] =
    useState<number>(initialRevealedIndex);
  const [isActionPending, setIsActionPending] = useState(false);

  const privateChannelRef = useRef<Channel | null>(null);
  const isEmojiChannelReadyRef = useRef(false);
  const announcementAudioRef = useRef<HTMLAudioElement | null>(null);

  const showWinner = resultsStage !== "PRESENTING";
  const videoEnded = resultsStage === "FINAL_SCOREBOARD";

  const winner = useMemo(
    () => getWinnerEntry(entries, players),
    [entries, players],
  );

  const sortedPlayers = useMemo(
    () => getSortedVotingPlayers(entries, players),
    [players, entries],
  );

  const currentVoterIndex = useMemo(() => {
    if (!currentVoterId) return -1;
    return sortedPlayers.findIndex((p) => p.id === currentVoterId);
  }, [sortedPlayers, currentVoterId]);

  const calculatedEntries: CalculatedEntry[] = useMemo(() => {
    if (showWinner && !videoEnded) return [];
    return calculateScoreboardEntries(
      entries,
      sortedPlayers,
      currentVoterId,
      revealedIndex,
      showWinner,
    );
  }, [
    entries,
    sortedPlayers,
    currentVoterId,
    revealedIndex,
    showWinner,
    videoEnded,
  ]);

  useRoomSync({
    roomCode,
    expectedStatus: "RESULTS",
    onSync: (snapshot) => {
      setCurrentVoterId(snapshot.currentVoterId);
      setRevealedIndex(snapshot.revealedPointIndex);
      setResultsStage(snapshot.resultsStage);
    },
  });

  useEffect(() => {
    const { channel, release } = acquireChannel(`room-${roomCode}`);

    const handleVoterChanged = (data: { currentVoterId: string | null }) => {
      setRevealedIndex(-1);
      setCurrentVoterId(data.currentVoterId);
    };

    const handlePointRevealed = (data: { newIndex: number }) => {
      setRevealedIndex((prev) => Math.max(prev, data.newIndex));
    };

    const handleAllPointsRevealed = () => {
      setRevealedIndex(EUROVISION_POINTS_ASC.length - 1);
    };

    const handleGameFinished = () => {
      setResultsStage("WINNER_VIDEO");
      pauseBackgroundMusic();
    };

    const handleScoreboardShown = () => {
      setResultsStage("FINAL_SCOREBOARD");
    };

    channel.bind("voter-changed", handleVoterChanged);
    channel.bind("point-revealed", handlePointRevealed);
    channel.bind("all-points-revealed", handleAllPointsRevealed);
    channel.bind("game-finished", handleGameFinished);
    channel.bind("scoreboard-shown", handleScoreboardShown);

    return () => {
      channel.unbind("voter-changed", handleVoterChanged);
      channel.unbind("point-revealed", handlePointRevealed);
      channel.unbind("all-points-revealed", handleAllPointsRevealed);
      channel.unbind("game-finished", handleGameFinished);
      channel.unbind("scoreboard-shown", handleScoreboardShown);
      release();
    };
  }, [roomCode]);

  // Host country announcement audio (stops previous clip to avoid overlapping speech)
  useEffect(() => {
    if (!isHost) return;

    if (revealedIndex >= 0 && currentVoterIndex >= 0 && !showWinner) {
      const currentPoints = EUROVISION_POINTS_ASC[revealedIndex];
      const activePlayer = sortedPlayers[currentVoterIndex];
      const vote = activePlayer?.votes.find((v) => v.points === currentPoints);

      if (vote) {
        const targetEntry = entries.find((e) => e.id === vote.entryId);
        if (targetEntry) {
          const code = getCountryCode(targetEntry.country).toLowerCase();
          if (code !== "xx") {
            if (announcementAudioRef.current) {
              announcementAudioRef.current.pause();
              announcementAudioRef.current.currentTime = 0;
            }
            const audio = new Audio(
              `/sounds/country_announcements/${code}.mp3`,
            );
            audio.volume = 0.8;
            announcementAudioRef.current = audio;
            audio.play().catch((e) => console.error("Audio play failed:", e));
          }
        }
      }
    }

    return () => {
      if (announcementAudioRef.current) {
        announcementAudioRef.current.pause();
      }
    };
  }, [
    revealedIndex,
    currentVoterIndex,
    sortedPlayers,
    entries,
    showWinner,
    isHost,
  ]);

  useEffect(() => {
    if (!showWinner || videoEnded || isHost) return;
    const privateChannelName = `private-emojis-${roomCode}`;
    const { channel, release } = acquireChannel(privateChannelName);
    privateChannelRef.current = channel;
    isEmojiChannelReadyRef.current = Boolean(channel.subscribed);

    const handleSubscribed = () => {
      isEmojiChannelReadyRef.current = true;
    };

    channel.bind("pusher:subscription_succeeded", handleSubscribed);

    return () => {
      channel.unbind("pusher:subscription_succeeded", handleSubscribed);
      isEmojiChannelReadyRef.current = false;
      privateChannelRef.current = null;
      release();
    };
  }, [showWinner, videoEnded, isHost, roomCode]);

  const runLockedAction = async (fn: () => Promise<unknown>) => {
    if (isActionPending) return;
    setIsActionPending(true);
    try {
      await fn();
    } catch (err) {
      console.error("Results action failed:", err);
    } finally {
      setIsActionPending(false);
    }
  };

  const isFinishedRevealing = revealedIndex >= EUROVISION_POINTS_ASC.length - 1;
  const nextPointToReveal = !isFinishedRevealing
    ? EUROVISION_POINTS_ASC[revealedIndex + 1]
    : null;

  const currentVoterVotes =
    currentVoterIndex >= 0 ? sortedPlayers[currentVoterIndex].votes : [];
  const nextVote = currentVoterVotes.find(
    (v) => v.points === nextPointToReveal,
  );
  const nextTargetEntry = nextVote
    ? entries.find((e) => e.id === nextVote.entryId)
    : null;

  // WINNER SCREEN
  if (showWinner && !videoEnded) {
    if (!isHost) {
      return (
        <div className="min-h-screen bg-black flex flex-col items-center justify-center text-white p-6 relative">
          <div className="absolute inset-0 bg-linear-to-t from-pink-900/40 to-transparent pointer-events-none" />
          <div className="z-10 flex flex-col items-center text-center mb-12 animate-in slide-in-from-bottom-10 duration-700">
            <span className="text-yellow-500 font-bold tracking-widest uppercase mb-2">
              The Winner Is
            </span>
            <h1 className="text-5xl font-black mb-2 text-center drop-shadow-lg">
              {winner?.country}
            </h1>
            <p className="text-xl text-white/70">{winner?.artist}</p>
          </div>

          <div className="z-10 w-full max-w-sm animate-in zoom-in duration-500 delay-300">
            <p className="text-center text-white/50 mb-6 font-mono text-sm uppercase tracking-widest">
              Tap to react on TV
            </p>
            <div className="grid grid-cols-3 gap-4">
              {AVAILABLE_EMOJIS.map((emoji, index) => {
                const isFirst = index === 0 && winner;
                const countryCode = winner
                  ? getCountryCode(winner.country).toLowerCase()
                  : "";

                return (
                  <button
                    key={emoji}
                    onClick={() => {
                      if (
                        currentPlayerId &&
                        privateChannelRef.current &&
                        isEmojiChannelReadyRef.current
                      ) {
                        if (navigator.vibrate) navigator.vibrate(50);
                        const payload = isFirst ? "WINNER_FLAG" : emoji;
                        try {
                          privateChannelRef.current.trigger(
                            "client-emoji-tapped",
                            {
                              playerId: currentPlayerId,
                              emoji: payload,
                            },
                          );
                        } catch {
                          // Ignore if socket temporarily reconnecting
                        }
                      }
                    }}
                    className="bg-white/10 hover:bg-white/20 active:bg-white/30 active:scale-90 text-5xl py-6 rounded-2xl border border-white/10 transition-all shadow-lg flex items-center justify-center"
                  >
                    {isFirst ? (
                      <span
                        className={`fi fi-${countryCode} text-4xl shadow-sm`}
                      ></span>
                    ) : (
                      emoji
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      );
    }

    const embedUrl = toYouTubeEmbedUrl(winner?.videoUrl);
    const iframeSrc = embedUrl
      ? `${embedUrl}?autoplay=1&mute=0&controls=0&modestbranding=1&rel=0`
      : null;

    return (
      <div className="relative min-h-screen w-full flex items-center justify-center text-white overflow-hidden bg-black">
        <WakeLock />
        {iframeSrc ? (
          <div className="absolute inset-0 z-0 pointer-events-none">
            <iframe
              key={winner?.id}
              src={iframeSrc}
              className="absolute top-1/2 left-1/2 w-[110vw] h-[110vh] max-w-none -translate-x-1/2 -translate-y-1/2 object-cover"
              allow="autoplay"
            />
            <div className="absolute inset-0 bg-linear-to-t from-black/80 via-black/10 to-black/40" />
          </div>
        ) : (
          <div className="absolute inset-0 z-0 flex items-center justify-center bg-black">
            No video available
          </div>
        )}

        <EmojiCanvas
          roomCode={roomCode}
          isHost={isHost}
          isActive={true}
          winnerCountry={winner?.country}
        />

        {winner && (
          <div className="absolute top-6 right-6 z-30 bg-black/80 backdrop-blur-md border border-white/10 p-4 rounded-xl shadow-2xl flex flex-col w-64 animate-in fade-in duration-700">
            <div className="flex justify-between items-start mb-2 gap-2">
              <div className="overflow-hidden">
                <h2 className="text-yellow-500 text-[10px] font-bold tracking-widest uppercase mb-0.5">
                  The Winner
                </h2>
                <h1 className="text-xl font-black text-white leading-tight truncate">
                  {winner.country}
                </h1>
              </div>
              <div className="shrink-0 bg-linear-to-r from-yellow-500 to-yellow-600 text-black px-2 py-1 rounded text-xs font-black shadow-sm">
                {winner.points} pts
              </div>
            </div>
            <p className="text-sm text-white/90 font-bold truncate w-full">
              {winner.artist}
            </p>
            <p className="text-xs text-pink-400 font-medium mb-4 truncate w-full">
              {winner.songTitle || winner.title}
            </p>
            <button
              onClick={() =>
                runLockedAction(() => showFinalScoreboard(roomCode))
              }
              disabled={isActionPending}
              className="w-full py-2 bg-white/10 hover:bg-white/20 border border-white/20 rounded font-bold text-xs uppercase tracking-wider transition-colors disabled:opacity-50"
            >
              Scoreboard
            </button>
          </div>
        )}

        <div className="absolute bottom-0 left-0 right-0 z-20 h-32 flex justify-center items-end pb-8 gap-6 md:gap-10 pointer-events-none animate-in fade-in slide-in-from-bottom-8 duration-700 delay-300">
          {players.map((player) => (
            <div
              key={player.id}
              id={`avatar-container-${player.id}`}
              className="relative flex flex-col items-center"
            >
              {player.avatar?.url ? (
                <img
                  src={player.avatar.url}
                  className="w-14 h-14 md:w-16 md:h-16 rounded-full border-2 border-white/30 shadow-xl object-cover z-10 relative"
                  alt={player.name}
                />
              ) : (
                <div className="w-14 h-14 md:w-16 md:h-16 rounded-full border-2 border-white/30 bg-linear-to-br from-pink-600 to-purple-700 flex items-center justify-center font-black text-xl shadow-xl z-10 relative">
                  {player.name.charAt(0).toUpperCase()}
                </div>
              )}
              <span className="text-xs font-bold mt-2 text-white/90 bg-black/80 px-3 py-1 rounded-full border border-white/10 shadow-md">
                {player.name}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const activeVoter =
    currentVoterIndex >= 0 ? sortedPlayers[currentVoterIndex] : null;

  const isCurrentActivePlayer =
    Boolean(currentPlayerId) &&
    currentPlayerId === currentVoterId &&
    !isFinishedRevealing &&
    !showWinner;

  // SCOREBOARD
  return (
    <div className="h-screen w-full flex flex-col p-4 text-white overflow-hidden bg-black/40">
      {(isHost || isCurrentActivePlayer) && <WakeLock />}
      <h1
        className="text-3xl lg:text-4xl font-bold text-center mb-4 shrink-0"
        style={{ textShadow: "0px 4px 10px rgba(0,0,0,0.5)" }}
      >
        {contest.name}
      </h1>

      {!showWinner && (
        <div className="flex justify-center mb-6 h-12 shrink-0">
          {activeVoter ? (
            <div
              key={activeVoter.id}
              className="flex items-center gap-4 bg-black/50 px-6 py-2 rounded-full border border-white/20 animate-in fade-in slide-in-from-top-4 duration-500"
            >
              {activeVoter.avatar?.url ? (
                <img
                  src={activeVoter.avatar.url}
                  className="w-8 h-8 rounded-full border-2 border-white object-cover"
                  alt="Avatar"
                />
              ) : (
                <div className="w-8 h-8 rounded-full border-2 border-white bg-pink-600 flex items-center justify-center text-xs font-black">
                  {activeVoter.name.charAt(0).toUpperCase()}
                </div>
              )}
              <span className="text-lg font-bold">
                {activeVoter.name} is voting...
              </span>
            </div>
          ) : (
            <div className="text-white/50 italic flex items-center h-full">
              {sortedPlayers.length === 0
                ? "No votes were cast in this game."
                : "Waiting for host to start the ceremony..."}
            </div>
          )}
        </div>
      )}

      <ScoreboardGrid
        calculatedEntries={calculatedEntries}
        showWinner={showWinner}
        videoEnded={videoEnded}
      />

      {isHost && !showWinner && (
        <div className="shrink-0 bg-black/80 p-4 rounded-2xl border border-white/20 flex justify-between items-center z-10 w-full max-w-7xl mx-auto mt-4">
          <div className="text-white font-mono flex flex-col">
            <span className="text-xs text-white/50 uppercase">
              Current Stage
            </span>
            <span className="font-bold">
              {activeVoter
                ? `Voting: ${activeVoter.name}`
                : sortedPlayers.length === 0
                  ? "No voters"
                  : "Waiting to start..."}
            </span>
          </div>
          <div className="flex gap-4">
            {!currentVoterId && sortedPlayers.length > 0 && (
              <Button
                disabled={isActionPending}
                onClick={() =>
                  runLockedAction(() =>
                    setNextVoter(roomCode, sortedPlayers[0].id),
                  )
                }
              >
                Start Presentation
              </Button>
            )}

            {!currentVoterId && sortedPlayers.length === 0 && (
              <Button
                disabled={isActionPending}
                onClick={() =>
                  runLockedAction(() => showFinalScoreboard(roomCode))
                }
              >
                Show Final Scoreboard
              </Button>
            )}

            {currentVoterId && (
              <>
                {!isFinishedRevealing ? (
                  <>
                    <button
                      disabled={isActionPending}
                      onClick={() =>
                        runLockedAction(() => revealAllPoints(roomCode))
                      }
                      className="px-4 py-2 bg-red-600/20 hover:bg-red-600 text-red-500 hover:text-white border border-red-600 rounded font-bold text-xs uppercase transition-colors disabled:opacity-50"
                    >
                      Force Reveal All
                    </button>
                    <button
                      disabled={isActionPending}
                      onClick={() =>
                        runLockedAction(() =>
                          revealNextPoint(roomCode, revealedIndex + 1),
                        )
                      }
                      className="px-4 py-2 bg-yellow-600/20 hover:bg-yellow-600 text-yellow-500 hover:text-white border border-yellow-600 rounded font-bold text-xs uppercase transition-colors disabled:opacity-50"
                    >
                      Force Reveal {nextPointToReveal} pts
                    </button>
                  </>
                ) : (
                  <Button
                    disabled={isActionPending}
                    onClick={() =>
                      runLockedAction(() => {
                        const nextIndex = currentVoterIndex + 1;
                        if (nextIndex >= sortedPlayers.length) {
                          return finishGame(roomCode);
                        }
                        return setNextVoter(
                          roomCode,
                          sortedPlayers[nextIndex].id,
                        );
                      })
                    }
                  >
                    {currentVoterIndex + 1 >= sortedPlayers.length
                      ? "Reveal Winner"
                      : `Next Voter: ${sortedPlayers[currentVoterIndex + 1]?.name}`}
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {currentPlayerId &&
        currentPlayerId === currentVoterId &&
        !isFinishedRevealing &&
        !showWinner && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-in fade-in">
            <div className="bg-linear-to-br from-pink-600 to-purple-700 p-1 rounded-2xl shadow-2xl animate-in zoom-in duration-300">
              <div className="bg-black rounded-xl p-8 text-center flex flex-col items-center">
                <h2 className="text-2xl font-bold mb-2 text-white">
                  It&apos;s your turn!
                </h2>

                {nextTargetEntry && (
                  <div className="mb-6 bg-white/10 px-6 py-3 rounded-xl border border-white/20">
                    <span className="text-sm text-white/70 block mb-1 uppercase tracking-widest">
                      You are giving
                    </span>
                    <div className="flex items-center gap-3">
                      <span className="text-3xl font-black text-yellow-500">
                        {nextPointToReveal} pts
                      </span>
                      <span className="text-white/50">to</span>
                      <span
                        className={`fi fi-${getCountryCode(nextTargetEntry.country).toLowerCase()} text-2xl`}
                      ></span>
                      <span className="text-2xl font-bold text-white">
                        {nextTargetEntry.country}
                      </span>
                    </div>
                  </div>
                )}

                <button
                  disabled={isActionPending}
                  onClick={() =>
                    runLockedAction(() =>
                      revealNextPoint(roomCode, revealedIndex + 1),
                    )
                  }
                  className="bg-white text-black text-2xl font-black uppercase py-4 px-12 rounded-lg hover:scale-105 transition-transform active:scale-95 shadow-[0_0_30px_rgba(255,255,255,0.3)] disabled:opacity-50"
                >
                  Reveal {nextPointToReveal} Points
                </button>
              </div>
            </div>
          </div>
        )}
    </div>
  );
}
