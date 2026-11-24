import { cookies } from "next/headers";
import prisma from "@/lib/prisma";
import {
  normalizeRoomCode,
  signHostToken,
  verifyHostToken,
} from "@/lib/auth-crypto";

export { normalizeRoomCode, signHostToken, verifyHostToken };

export const HOST_COOKIE_NAME = "host_access";
export const PLAYER_COOKIE_NAME = "playerId";

export async function setHostCookie(roomCode: string, hostPin: string) {
  const cookieStore = await cookies();
  const token = signHostToken(roomCode, hostPin);
  cookieStore.set(HOST_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

export async function setPlayerCookie(playerId: string) {
  const cookieStore = await cookies();
  cookieStore.set(PLAYER_COOKIE_NAME, playerId, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24,
  });
}

export async function clearPlayerCookieFromStore() {
  const cookieStore = await cookies();
  cookieStore.delete(PLAYER_COOKIE_NAME);
}

export async function verifyHostAccess(roomCode: string): Promise<boolean> {
  const code = normalizeRoomCode(roomCode);
  const cookieStore = await cookies();
  const token = cookieStore.get(HOST_COOKIE_NAME)?.value;
  if (!token) return false;

  const room = await prisma.gameRoom.findUnique({
    where: { code },
    select: { code: true, hostPin: true },
  });
  if (!room) return false;

  return verifyHostToken(token, room.code, room.hostPin);
}

export async function requireHost(roomCode: string) {
  const code = normalizeRoomCode(roomCode);
  const cookieStore = await cookies();
  const token = cookieStore.get(HOST_COOKIE_NAME)?.value;

  const room = await prisma.gameRoom.findUnique({
    where: { code },
  });

  if (!room || !verifyHostToken(token, room.code, room.hostPin)) {
    throw new Error("Unauthorized: host access required.");
  }

  return room;
}

export async function getVerifiedPlayer(roomCode: string) {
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
    return null;
  }

  return player;
}
