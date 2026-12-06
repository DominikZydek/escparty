"use server";

import prisma from "@/lib/prisma";
import { pusherServer } from "@/lib/pusher";
import { cookies } from "next/headers";
import {
  clearPlayerCookieFromStore,
  getVerifiedPlayer,
  normalizeRoomCode,
  PLAYER_COOKIE_NAME,
  requireHost,
  setPlayerCookie,
} from "@/lib/auth";
import { GameStatus } from "@prisma/client";

const JOINABLE_STATUSES: GameStatus[] = ["LOBBY", "RUNNING_ORDER", "WATCHING"];

export async function getAvatars() {
  return await prisma.avatar.findMany({
    orderBy: { name: "asc" },
  });
}

export async function reconnectPlayer(roomCode: string) {
  const code = normalizeRoomCode(roomCode);
  const cookieStore = await cookies();
  const playerId = cookieStore.get(PLAYER_COOKIE_NAME)?.value;

  if (!playerId) return null;

  const player = await prisma.player.findUnique({
    where: { id: playerId },
    include: {
      avatar: true,
      room: true,
    },
  });

  if (!player || player.roomCode !== code) {
    cookieStore.delete(PLAYER_COOKIE_NAME);
    return null;
  }

  return player;
}

export async function joinGame(
  roomCode: string,
  playerName: string,
  avatarId: string,
) {
  const code = normalizeRoomCode(roomCode);
  const trimmedName = playerName.trim();

  if (!code || !trimmedName || !avatarId) {
    throw new Error("Missing data");
  }

  if (trimmedName.length > 24) {
    throw new Error("Nickname must be at most 24 characters.");
  }

  const existingPlayer = await getVerifiedPlayer(code);
  if (existingPlayer) {
    return existingPlayer;
  }

  const room = await prisma.gameRoom.findUnique({
    where: { code },
    select: { status: true },
  });

  if (!room) {
    throw new Error("Room not found.");
  }

  if (!JOINABLE_STATUSES.includes(room.status)) {
    throw new Error("Cannot join this room at the current stage.");
  }

  const avatar = await prisma.avatar.findUnique({
    where: { id: avatarId },
    select: { id: true },
  });
  if (!avatar) {
    throw new Error("Invalid avatar selected.");
  }

  const newPlayer = await prisma.player.create({
    data: {
      name: trimmedName,
      room: {
        connect: { code },
      },
      avatar: {
        connect: { id: avatarId },
      },
      isReady: false,
    },
    include: {
      avatar: true,
    },
  });

  await setPlayerCookie(newPlayer.id);

  await pusherServer.trigger(`room-${code}`, "player-joined", newPlayer);

  return newPlayer;
}

export async function kickPlayer(playerId: string, roomCode: string) {
  try {
    const code = normalizeRoomCode(roomCode);
    await requireHost(code);

    const deleted = await prisma.player.deleteMany({
      where: { id: playerId, roomCode: code },
    });

    if (deleted.count > 0) {
      await pusherServer.trigger(`room-${code}`, "player-left", { playerId });
    }

    return { success: true };
  } catch (error) {
    console.error("Failed to kick player:", error);
    return { error: "Failed to kick player" };
  }
}

export async function leaveLobby(roomCode: string) {
  try {
    const code = normalizeRoomCode(roomCode);
    const player = await getVerifiedPlayer(code);

    if (player) {
      await prisma.player.deleteMany({
        where: { id: player.id, roomCode: code },
      });
      await pusherServer.trigger(`room-${code}`, "player-left", {
        playerId: player.id,
      });
    }

    await clearPlayerCookieFromStore();
    return { success: true };
  } catch (error) {
    console.error("Failed to leave lobby:", error);
    return { error: "Failed to leave lobby" };
  }
}

export async function clearPlayerCookie() {
  await clearPlayerCookieFromStore();
  return { success: true };
}
