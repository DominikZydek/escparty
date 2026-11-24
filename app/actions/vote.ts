"use server";

import prisma from "@/lib/prisma";
import { pusherServer } from "@/lib/pusher";
import { getVerifiedPlayer, normalizeRoomCode } from "@/lib/auth";
import { validateVotesPayload, type VoteInput } from "@/lib/scoring";

export async function submitVotes(roomCode: string, votes: VoteInput[]) {
  const code = normalizeRoomCode(roomCode);
  const player = await getVerifiedPlayer(code);

  if (!player) {
    throw new Error("Player session not found. Please rejoin the room.");
  }

  if (player.room.status !== "VOTING") {
    throw new Error("Voting is not active.");
  }

  const existingVotesCount = await prisma.vote.count({
    where: { playerId: player.id },
  });

  if (existingVotesCount > 0) {
    throw new Error("You have already voted in this game!");
  }

  const contestEntries = await prisma.entry.findMany({
    where: { contestId: player.room.contestId },
    select: { id: true },
  });
  const validEntryIds = new Set(contestEntries.map((e) => e.id));

  const validation = validateVotesPayload(votes, validEntryIds);
  if (!validation.ok) {
    throw new Error(validation.error);
  }

  try {
    await prisma.vote.createMany({
      data: votes.map((v) => ({
        playerId: player.id,
        entryId: v.entryId,
        points: v.points,
      })),
    });
  } catch (error) {
    console.error("Error saving votes:", error);
    throw new Error("Failed to save votes.");
  }

  await pusherServer.trigger(`room-${code}`, "vote-cast", {
    playerId: player.id,
    playerName: player.name,
  });

  return { success: true };
}

export async function withdrawVotes(roomCode: string) {
  const code = normalizeRoomCode(roomCode);
  const player = await getVerifiedPlayer(code);

  if (!player) {
    throw new Error("Player session not found.");
  }

  if (player.room.status !== "VOTING") {
    throw new Error("Voting has already ended.");
  }

  const deleted = await prisma.vote.deleteMany({
    where: {
      playerId: player.id,
    },
  });

  if (deleted.count > 0) {
    await pusherServer.trigger(`room-${code}`, "vote-withdrawn", {
      playerId: player.id,
    });
  }

  return { success: true };
}