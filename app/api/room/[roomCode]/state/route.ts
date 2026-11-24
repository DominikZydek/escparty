import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { normalizeRoomCode } from "@/lib/auth-crypto";
import { buildRoomStatePayload } from "@/lib/room-state";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ roomCode: string }> },
) {
  try {
    const { roomCode } = await context.params;
    const code = normalizeRoomCode(roomCode);

    const room = await prisma.gameRoom.findUnique({
      where: { code },
      select: {
        code: true,
        status: true,
        currentEntryId: true,
        currentVoterId: true,
        revealedPointIndex: true,
        resultsStage: true,
        players: {
          select: {
            id: true,
            votes: {
              select: { id: true },
              take: 1,
            },
          },
        },
      },
    });

    if (!room) {
      return NextResponse.json({ error: "Room not found" }, { status: 404 });
    }

    const payload = buildRoomStatePayload(room);

    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    });
  } catch (error) {
    console.error("Failed to fetch room state:", error);
    return NextResponse.json(
      { error: "Failed to fetch room state" },
      { status: 500 },
    );
  }
}
