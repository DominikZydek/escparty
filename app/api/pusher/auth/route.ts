import { pusherServer } from "@/lib/pusher";
import { NextResponse } from "next/server";
import { parsePrivateEmojiChannel } from "@/lib/room-state";
import { getVerifiedPlayer, verifyHostAccess } from "@/lib/auth";

export async function POST(req: Request) {
  try {
    const body = await req.text();
    const params = new URLSearchParams(body);

    const socketId = params.get("socket_id");
    const channel = params.get("channel_name");

    if (!socketId || !channel) {
      return new NextResponse("Missing parameters", { status: 400 });
    }

    const roomCode = parsePrivateEmojiChannel(channel);
    if (!roomCode) {
      return new NextResponse("Invalid channel", { status: 403 });
    }

    const [isHost, player] = await Promise.all([
      verifyHostAccess(roomCode),
      getVerifiedPlayer(roomCode),
    ]);

    if (!isHost && !player) {
      return new NextResponse("Forbidden", { status: 403 });
    }

    const authResponse = pusherServer.authorizeChannel(socketId, channel);
    return NextResponse.json(authResponse);
  } catch (error) {
    console.error("Pusher auth error:", error);
    return new NextResponse("Forbidden", { status: 403 });
  }
}