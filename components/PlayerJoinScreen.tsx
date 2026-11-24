"use client";

import { useState, useEffect, useRef } from "react";
import { Avatar, GameStatus, Player } from "@prisma/client";
import {
  clearPlayerCookie,
  joinGame,
  leaveLobby,
} from "@/app/actions/player";
import Button from "@/components/Button";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { acquireChannel } from "@/lib/pusher-client";
import { useRoomSync } from "@/lib/useRoomSync";

type PlayerWithAvatar = Player & { avatar: Avatar | null };

interface PlayerJoinScreenProps {
  roomCode: string;
  avatars: Avatar[];
  roomStatus?: GameStatus;
  initialPlayer?: PlayerWithAvatar | null;
}

export default function PlayerJoinScreen({
  roomCode,
  avatars,
  roomStatus = "LOBBY",
  initialPlayer = null,
}: PlayerJoinScreenProps) {
  const [name, setName] = useState(initialPlayer?.name ?? "");
  const [selectedAvatarId, setSelectedAvatarId] = useState<string | null>(
    initialPlayer?.avatarId ?? null,
  );

  const [hasJoined, setHasJoined] = useState(Boolean(initialPlayer));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [myPlayerId, setMyPlayerId] = useState<string | null>(
    initialPlayer?.id ?? null,
  );
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const isLeavingRef = useRef(false);
  const myPlayerIdRef = useRef<string | null>(initialPlayer?.id ?? null);
  const router = useRouter();

  useEffect(() => {
    myPlayerIdRef.current = myPlayerId;
  }, [myPlayerId]);

  useRoomSync({
    roomCode,
    expectedStatus: roomStatus,
    enabled: hasJoined,
  });

  useEffect(() => {
    const { channel, release } = acquireChannel(`room-${roomCode}`);

    const handleRoomUpdated = (data: { status: string }) => {
      if (myPlayerIdRef.current && data.status !== roomStatus) {
        router.refresh();
      }
    };

    const handleVotingStarted = () => {
      if (myPlayerIdRef.current) {
        router.refresh();
      }
    };

    const handleShowResults = () => {
      router.refresh();
    };

    const handlePlayerLeft = (data: { playerId: string }) => {
      if (data.playerId && data.playerId === myPlayerIdRef.current) {
        setHasJoined(false);
        setMyPlayerId(null);
        myPlayerIdRef.current = null;
        if (!isLeavingRef.current) {
          void clearPlayerCookie();
          setNotice("You have been removed from the lobby by the host.");
        }
        isLeavingRef.current = false;
      }
    };

    channel.bind("room-updated", handleRoomUpdated);
    channel.bind("voting-started", handleVotingStarted);
    channel.bind("show-results", handleShowResults);
    channel.bind("player-left", handlePlayerLeft);

    return () => {
      channel.unbind("room-updated", handleRoomUpdated);
      channel.unbind("voting-started", handleVotingStarted);
      channel.unbind("show-results", handleShowResults);
      channel.unbind("player-left", handlePlayerLeft);
      release();
    };
  }, [roomCode, roomStatus, router]);

  const handleJoin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || !selectedAvatarId || isSubmitting) return;

    setIsSubmitting(true);
    setError("");
    setNotice("");

    try {
      const newPlayer = await joinGame(roomCode, trimmed, selectedAvatarId);
      if (newPlayer && newPlayer.id) {
        setMyPlayerId(newPlayer.id);
        myPlayerIdRef.current = newPlayer.id;
      }
      setHasJoined(true);

      // Late joiners during RUNNING_ORDER or WATCHING jump straight to the active phase
      if (roomStatus !== "LOBBY") {
        router.refresh();
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Error joining game";
      setError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLeave = async () => {
    if (!myPlayerId || isSubmitting) return;
    setIsSubmitting(true);
    setError("");
    isLeavingRef.current = true;
    try {
      await leaveLobby(roomCode);
      setHasJoined(false);
      setMyPlayerId(null);
      myPlayerIdRef.current = null;
    } catch {
      isLeavingRef.current = false;
      setError("Error leaving lobby. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (hasJoined) {
    const avatarUrl = avatars.find((a) => a.id === selectedAvatarId)?.url;

    return (
      <div className="flex flex-col items-center justify-center h-screen text-white gap-6 p-5">
        <div className="animate-pulse relative">
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt="My Avatar"
              className="w-32 h-32 rounded-full border-4 border-white shadow-[0_0_30px_rgba(255,255,255,0.3)] object-cover"
            />
          ) : (
            <div className="w-32 h-32 rounded-full border-4 border-white bg-linear-to-br from-pink-600 to-purple-700 flex items-center justify-center text-5xl font-black">
              {(name.trim() || "P").charAt(0).toUpperCase()}
            </div>
          )}
        </div>
        <h1 className="text-3xl font-bold">You are in!</h1>
        <p className="text-white/50 text-center mb-8 max-w-xs leading-relaxed">
          {roomStatus === "LOBBY"
            ? "Waiting for host to start... Keep this page open. You can safely lock your screen and return later."
            : "Joining the show..."}
        </p>

        {error && (
          <p className="text-red-300 text-sm font-bold bg-red-950/50 border border-red-500/40 px-4 py-2 rounded-xl">
            {error}
          </p>
        )}

        {roomStatus === "LOBBY" && (
          <button
            onClick={handleLeave}
            disabled={isSubmitting}
            className="flex items-center gap-2 text-white/50 hover:text-red-400 transition-colors mt-8 disabled:opacity-50"
          >
            <LogOut size={20} />
            <span>{isSubmitting ? "Leaving..." : "Leave Lobby"}</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <form
      onSubmit={handleJoin}
      className="min-h-screen flex flex-col p-5 text-white max-w-md mx-auto"
    >
      <h1 className="text-3xl font-bold text-center mb-2">
        Join Room {roomCode}
      </h1>
      <p className="text-center text-white/50 mb-6">
        {roomStatus === "LOBBY"
          ? "Choose your avatar"
          : "The show has already started — pick your avatar to jump right in!"}
      </p>

      {notice && (
        <div className="mb-4 p-3 rounded-xl bg-yellow-950/60 border border-yellow-500/40 text-yellow-200 text-sm text-center font-semibold">
          {notice}
        </div>
      )}

      {error && (
        <div className="mb-4 p-3 rounded-xl bg-red-950/60 border border-red-500/40 text-red-200 text-sm text-center font-semibold">
          {error}
        </div>
      )}

      <div className="grid grid-cols-3 gap-4 mb-8">
        {avatars.map((avatar) => (
          <button
            key={avatar.id}
            type="button"
            onClick={() => setSelectedAvatarId(avatar.id)}
            className={`
              relative rounded-full overflow-hidden aspect-square transition-all duration-200
              ${selectedAvatarId === avatar.id ? "ring-4 ring-white scale-110 shadow-lg z-10" : "opacity-70 hover:opacity-100 hover:scale-105"}
            `}
          >
            <img
              src={avatar.url}
              alt={avatar.name}
              className="w-full h-full object-cover"
            />
          </button>
        ))}
      </div>

      <div className="mb-8">
        <label className="block text-sm font-bold uppercase tracking-wider text-white/40 mb-2">
          Your Nickname
        </label>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Enter name..."
          maxLength={24}
          className="w-full bg-white/10 border-b-2 border-white/20 focus:border-white p-3 text-xl text-white outline-none transition-colors rounded-t-lg"
        />
      </div>

      <Button
        type="submit"
        disabled={!name.trim() || !selectedAvatarId || isSubmitting}
      >
        {isSubmitting ? "Joining..." : "Join Game"}
      </Button>
    </form>
  );
}
