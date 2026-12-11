"use client";

import { useState, useEffect } from "react";
import { Entry } from "@prisma/client";
import { submitVotes, withdrawVotes } from "@/app/actions/vote";
import Button from "@/components/Button";
import { useRouter } from "next/navigation";
import {
  DragDropContext,
  Droppable,
  Draggable,
  DropResult,
} from "@hello-pangea/dnd";
import { GripVertical } from "lucide-react";
import { acquireChannel } from "@/lib/pusher-client";
import { useRoomSync } from "@/lib/useRoomSync";
import { EUROVISION_POINTS_DESC } from "@/lib/scoring";
import WakeLock from "@/components/WakeLock";

interface SavedVote {
  entryId: string;
  points: number;
}

interface VotingScreenProps {
  roomCode: string;
  playerId: string;
  entries: Entry[];
  initialHasVoted?: boolean;
  initialVotes?: SavedVote[];
}

function buildInitialOrder(
  entries: Entry[],
  initialVotes: SavedVote[],
  storageKey: string,
): Entry[] {
  const byId = new Map(entries.map((e) => [e.id, e]));

  if (initialVotes.length > 0) {
    const sortedVotes = [...initialVotes].sort((a, b) => b.points - a.points);
    const ranked: Entry[] = [];
    const used = new Set<string>();
    for (const v of sortedVotes) {
      const entry = byId.get(v.entryId);
      if (entry && !used.has(entry.id)) {
        ranked.push(entry);
        used.add(entry.id);
      }
    }
    for (const e of entries) {
      if (!used.has(e.id)) ranked.push(e);
    }
    return ranked;
  }

  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const savedIds: unknown = JSON.parse(raw);
        if (Array.isArray(savedIds)) {
          const restored: Entry[] = [];
          const used = new Set<string>();
          for (const id of savedIds) {
            if (typeof id === "string") {
              const entry = byId.get(id);
              if (entry && !used.has(entry.id)) {
                restored.push(entry);
                used.add(entry.id);
              }
            }
          }
          for (const e of entries) {
            if (!used.has(e.id)) restored.push(e);
          }
          if (restored.length === entries.length) {
            return restored;
          }
        }
      }
    } catch {
      // Ignore storage access/parse errors
    }
  }

  return entries;
}

export default function VotingScreen({
  roomCode,
  playerId,
  entries,
  initialHasVoted = false,
  initialVotes = [],
}: VotingScreenProps) {
  const router = useRouter();
  const storageKey = `escparty-ranking-${roomCode}-${playerId}`;

  const [orderedEntries, setOrderedEntries] = useState<Entry[]>(() =>
    buildInitialOrder(entries, initialVotes, storageKey),
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasVoted, setHasVoted] = useState(initialHasVoted);
  const [error, setError] = useState("");
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      setOrderedEntries(buildInitialOrder(entries, initialVotes, storageKey));
      setIsMounted(true);
    });
    return () => cancelAnimationFrame(id);
    // Intentionally run once on mount to restore client-side localStorage safely after hydration
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useRoomSync({
    roomCode,
    expectedStatus: "VOTING",
  });

  useEffect(() => {
    const { channel, release } = acquireChannel(`room-${roomCode}`);

    const handleShowResults = () => {
      router.refresh();
    };

    channel.bind("show-results", handleShowResults);

    return () => {
      channel.unbind("show-results", handleShowResults);
      release();
    };
  }, [roomCode, router]);

  const handleDragEnd = (result: DropResult) => {
    if (!result.destination) return;

    const items = Array.from(orderedEntries);
    const [reorderedItem] = items.splice(result.source.index, 1);
    items.splice(result.destination.index, 0, reorderedItem);

    setOrderedEntries(items);
    try {
      window.localStorage.setItem(
        storageKey,
        JSON.stringify(items.map((e) => e.id)),
      );
    } catch {
      // Ignore storage quota errors
    }
  };

  const handleSubmit = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setError("");
    try {
      const maxVotes = Math.min(
        EUROVISION_POINTS_DESC.length,
        orderedEntries.length,
      );
      const topEntries = orderedEntries.slice(0, maxVotes);

      const votesArray = topEntries.map((entry, index) => ({
        entryId: entry.id,
        points: EUROVISION_POINTS_DESC[index],
      }));

      await submitVotes(roomCode, votesArray);
      setHasVoted(true);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Error submitting votes";
      if (msg.toLowerCase().includes("already voted")) {
        setHasVoted(true);
      } else {
        setError(msg);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleWithdraw = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    setError("");
    try {
      await withdrawVotes(roomCode);
      setHasVoted(false);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Error withdrawing votes";
      setError(msg);
      if (msg.toLowerCase().includes("ended")) {
        router.refresh();
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isMounted) return null;

  if (hasVoted) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen text-white p-5 text-center">
        <h1 className="text-4xl font-bold mb-4">Votes Sent!</h1>
        <p className="text-xl opacity-70 mb-8">
          Get ready for the results ceremony.
        </p>

        {error && (
          <div className="mb-6 max-w-sm p-3 rounded-xl bg-red-950/60 border border-red-500/40 text-red-200 text-sm font-semibold">
            {error}
          </div>
        )}

        <div className="w-full max-w-xs space-y-8">
          <div className="animate-pulse">
            <div className="w-16 h-16 border-4 border-white/20 border-t-white rounded-full animate-spin mx-auto" />
          </div>

          <div className="pt-8">
            <p className="text-sm text-white/50 mb-4">Made a mistake?</p>
            <button
              onClick={handleWithdraw}
              disabled={isSubmitting}
              className="px-6 py-2 bg-white/10 hover:bg-white/20 rounded-full text-sm font-bold transition-colors disabled:opacity-50"
            >
              {isSubmitting ? "Withdrawing..." : "Edit Votes"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col p-5 text-white max-w-2xl mx-auto pb-32">
      <WakeLock />
      <div className="mb-8 text-center">
        <h1 className="text-3xl font-bold mb-2">Jury Vote</h1>
        <p className="text-white/60 text-sm">Drag &amp; drop to assign points!</p>
      </div>

      {error && (
        <div className="mb-6 p-3 rounded-xl bg-red-950/60 border border-red-500/40 text-red-200 text-sm text-center font-semibold">
          {error}
        </div>
      )}

      <DragDropContext onDragEnd={handleDragEnd}>
        <Droppable droppableId="voting-list">
          {(provided) => (
            <div
              {...provided.droppableProps}
              ref={provided.innerRef}
              className="space-y-3"
            >
              {orderedEntries.map((entry, index) => {
                const points =
                  index < EUROVISION_POINTS_DESC.length
                    ? EUROVISION_POINTS_DESC[index]
                    : 0;
                const isTop10 = points > 0;

                return (
                  <Draggable
                    key={entry.id}
                    draggableId={entry.id}
                    index={index}
                  >
                    {(provided, snapshot) => (
                      <div
                        ref={provided.innerRef}
                        {...provided.draggableProps}
                        className={`flex items-center gap-4 p-3 rounded-xl border transition-all ${
                          snapshot.isDragging
                            ? "bg-purple-900/80 border-purple-500 shadow-2xl scale-[1.02] z-50"
                            : isTop10
                              ? "bg-white/10 border-white/20"
                              : "bg-black/40 border-white/5 opacity-60"
                        }`}
                      >
                        <div
                          {...provided.dragHandleProps}
                          className="text-white/30 hover:text-white transition-colors p-2"
                        >
                          <GripVertical size={24} />
                        </div>

                        <div
                          className={`
                          w-12 h-12 flex items-center justify-center rounded-full font-bold text-xl shrink-0 transition-colors
                          ${
                            points === 12
                              ? "bg-pink-600 shadow-[0_0_15px_rgba(219,39,119,0.5)] text-white"
                              : points === 10
                                ? "bg-purple-600 text-white"
                                : points >= 8
                                  ? "bg-blue-600 text-white"
                                  : points > 0
                                    ? "bg-gray-700 text-white"
                                    : "bg-transparent text-transparent"
                          }
                        `}
                        >
                          {points > 0 ? points : "-"}
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="font-bold text-lg truncate">
                            {entry.country}
                          </div>
                          <div className="text-sm opacity-70 truncate">
                            {entry.artist}
                          </div>
                        </div>
                      </div>
                    )}
                  </Draggable>
                );
              })}
              {provided.placeholder}
            </div>
          )}
        </Droppable>
      </DragDropContext>

      <div className="fixed bottom-0 left-0 w-full bg-linear-to-t from-black via-black/90 to-transparent p-6 pt-12 flex justify-center pointer-events-none">
        <div className="w-full max-w-md pointer-events-auto">
          <Button onClick={handleSubmit} disabled={isSubmitting}>
            {isSubmitting ? "Sending..." : "Submit Votes"}
          </Button>
        </div>
      </div>
    </div>
  );
}
