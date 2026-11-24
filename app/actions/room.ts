"use server";

import prisma from "@/lib/prisma";
import { pusherServer } from "@/lib/pusher";
import { Prisma } from "@prisma/client";
import {
  getVerifiedPlayer,
  normalizeRoomCode,
  requireHost,
  setHostCookie,
  verifyHostAccess,
} from "@/lib/auth";
import { EUROVISION_POINTS_ASC, MIN_SUBMISSIONS } from "@/lib/scoring";

const generateRoomCode = () => {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let result = "";
  for (let i = 0; i < 4; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
};

const generateHostPin = () => {
  return Math.floor(100000 + Math.random() * 900000).toString();
};

export async function createRoom(contestId: string) {
  const hostPin = generateHostPin();

  for (let attempt = 0; attempt < 10; attempt++) {
    const roomCode = generateRoomCode();
    try {
      const room = await prisma.gameRoom.create({
        data: {
          code: roomCode,
          hostPin,
          contestId,
          status: "SUBMISSIONS_OPEN",
        },
      });

      await setHostCookie(room.code, room.hostPin);
      return room;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        continue;
      }
      throw error;
    }
  }

  throw new Error("Could not generate a unique room code. Please try again.");
}

export async function loginHost(roomCode: string, pin: string) {
  const code = normalizeRoomCode(roomCode);
  const room = await prisma.gameRoom.findUnique({
    where: { code },
  });

  if (!room || room.hostPin !== pin.trim()) {
    return { error: "Invalid room code or PIN." };
  }

  await setHostCookie(room.code, room.hostPin);

  return { success: true, roomCode: room.code };
}

export async function validateRoom(code: string) {
  const normalizedCode = normalizeRoomCode(code);
  if (normalizedCode.length !== 4) {
    return { error: "Code must be exactly 4 characters." };
  }

  const room = await prisma.gameRoom.findUnique({
    where: { code: normalizedCode },
    select: { status: true },
  });

  if (!room) {
    return { error: "Room not found." };
  }

  if (room.status === "RESULTS") {
    return { error: "Game has finished." };
  }

  if (room.status === "VOTING") {
    const existingPlayer = await getVerifiedPlayer(normalizedCode);
    if (!existingPlayer) {
      return { error: "Voting is already in progress. Too late to join!" };
    }
  }

  return { success: true, roomCode: normalizedCode };
}

export async function openLobby(roomCode: string) {
  const code = normalizeRoomCode(roomCode);
  const room = await requireHost(code);

  const entriesCount = await prisma.entry.count({
    where: { contestId: room.contestId },
  });

  if (entriesCount < MIN_SUBMISSIONS) {
    return {
      error: `At least ${MIN_SUBMISSIONS} entries are required to open the lobby (currently ${entriesCount}).`,
    };
  }

  await prisma.gameRoom.update({
    where: { code },
    data: { status: "LOBBY" },
  });

  await pusherServer.trigger(`room-${code}`, "room-updated", {
    status: "LOBBY",
  });

  return { success: true };
}

export async function startRunningOrderDraw(roomCode: string) {
  const code = normalizeRoomCode(roomCode);
  await requireHost(code);

  const playersCount = await prisma.player.count({
    where: { roomCode: code },
  });

  if (playersCount < 1) {
    return { error: "At least 1 player must join before starting." };
  }

  await prisma.gameRoom.update({
    where: { code },
    data: { status: "RUNNING_ORDER" },
  });

  await pusherServer.trigger(`room-${code}`, "room-updated", {
    status: "RUNNING_ORDER",
  });

  return { success: true };
}

export async function saveRunningOrderAndStart(
  roomCode: string,
  orderedEntryIds: string[],
) {
  const code = normalizeRoomCode(roomCode);
  const room = await requireHost(code);

  if (!orderedEntryIds || orderedEntryIds.length === 0) {
    throw new Error("Running order cannot be empty.");
  }

  await prisma.$transaction([
    ...orderedEntryIds.map((id, index) =>
      prisma.entry.updateMany({
        where: { id, contestId: room.contestId },
        data: { order: index + 1 },
      }),
    ),
    prisma.gameRoom.update({
      where: { code },
      data: { status: "WATCHING" },
    }),
  ]);

  await pusherServer.trigger(`room-${code}`, "room-updated", {
    status: "WATCHING",
  });

  return { success: true };
}

export async function playEntry(roomCode: string, entryId: string | null) {
  const code = normalizeRoomCode(roomCode);
  const room = await requireHost(code);

  if (entryId === "flag-parade") {
    await prisma.gameRoom.update({
      where: { code },
      data: { currentEntryId: null },
    });
    await pusherServer.trigger(`room-${code}`, "video-changed", {
      entryId: "flag-parade",
    });
    return;
  }

  if (entryId) {
    const entry = await prisma.entry.findFirst({
      where: { id: entryId, contestId: room.contestId },
      select: { id: true },
    });
    if (!entry) {
      throw new Error("Entry not found in this contest.");
    }
  }

  await prisma.gameRoom.update({
    where: { code },
    data: { currentEntryId: entryId },
  });

  await pusherServer.trigger(`room-${code}`, "video-changed", { entryId });
}

export async function startVoting(roomCode: string) {
  const code = normalizeRoomCode(roomCode);
  await requireHost(code);

  await prisma.gameRoom.update({
    where: { code },
    data: {
      status: "VOTING",
      currentEntryId: null,
    },
  });

  await pusherServer.trigger(`room-${code}`, "voting-started", {
    redirectUrl: `/room/${code}`,
  });
}

export async function endVoting(roomCode: string) {
  const code = normalizeRoomCode(roomCode);
  await requireHost(code);

  await prisma.gameRoom.update({
    where: { code },
    data: {
      status: "RESULTS",
      currentVoterId: null,
      revealedPointIndex: -1,
      resultsStage: "PRESENTING",
    },
  });

  await pusherServer.trigger(`room-${code}`, "show-results", {
    redirectUrl: `/room/${code}`,
  });
}

export async function setNextVoter(roomCode: string, voterId: string | null) {
  const code = normalizeRoomCode(roomCode);
  await requireHost(code);

  await prisma.gameRoom.update({
    where: { code },
    data: {
      currentVoterId: voterId,
      revealedPointIndex: -1,
    },
  });

  await pusherServer.trigger(`room-${code}`, "voter-changed", {
    currentVoterId: voterId,
  });
}

export async function revealNextPoint(roomCode: string, newIndex: number) {
  const code = normalizeRoomCode(roomCode);
  const room = await prisma.gameRoom.findUnique({
    where: { code },
    select: {
      code: true,
      status: true,
      currentVoterId: true,
      revealedPointIndex: true,
    },
  });

  if (!room || room.status !== "RESULTS" || !room.currentVoterId) {
    throw new Error("Cannot reveal points right now.");
  }

  const [isHost, verifiedPlayer] = await Promise.all([
    verifyHostAccess(code),
    getVerifiedPlayer(code),
  ]);

  if (!isHost && verifiedPlayer?.id !== room.currentVoterId) {
    throw new Error("Unauthorized to reveal points.");
  }

  const maxIndex = EUROVISION_POINTS_ASC.length - 1;
  const clampedIndex = Math.max(0, Math.min(maxIndex, newIndex));

  // Idempotency guard against rapid double-clicks / simultaneous host+player clicks
  if (clampedIndex <= room.revealedPointIndex) {
    return { revealedIndex: room.revealedPointIndex };
  }

  await prisma.gameRoom.update({
    where: { code },
    data: { revealedPointIndex: clampedIndex },
  });

  await pusherServer.trigger(`room-${code}`, "point-revealed", {
    newIndex: clampedIndex,
  });

  return { revealedIndex: clampedIndex };
}

export async function revealAllPoints(roomCode: string) {
  const code = normalizeRoomCode(roomCode);
  await requireHost(code);

  const maxIndex = EUROVISION_POINTS_ASC.length - 1;

  await prisma.gameRoom.update({
    where: { code },
    data: { revealedPointIndex: maxIndex },
  });

  await pusherServer.trigger(`room-${code}`, "all-points-revealed", {
    newIndex: maxIndex,
  });
}

export async function finishGame(roomCode: string) {
  try {
    const code = normalizeRoomCode(roomCode);
    await requireHost(code);

    await prisma.gameRoom.update({
      where: { code },
      data: { resultsStage: "WINNER_VIDEO" },
    });

    await pusherServer.trigger(`room-${code}`, "game-finished", {});
    return { success: true };
  } catch (error) {
    console.error("Failed to finish game:", error);
    return { error: "Failed to finish game" };
  }
}

export async function showFinalScoreboard(roomCode: string) {
  try {
    const code = normalizeRoomCode(roomCode);
    await requireHost(code);

    await prisma.gameRoom.update({
      where: { code },
      data: { resultsStage: "FINAL_SCOREBOARD" },
    });

    await pusherServer.trigger(`room-${code}`, "scoreboard-shown", {});
    return { success: true };
  } catch (error) {
    console.error("Failed to show final scoreboard:", error);
    return { error: "Failed to show final scoreboard" };
  }
}
