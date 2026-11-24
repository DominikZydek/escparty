import prisma from "@/lib/prisma";
import { normalizeRoomCode } from "@/lib/auth-crypto";
import SubmitEntryForm from "@/components/SubmitEntryForm";
import Button from "@/components/Button";

export const dynamic = "force-dynamic";

interface SubmitPageProps {
  params: Promise<{ roomCode: string }>;
}

export default async function SubmitPage({ params }: SubmitPageProps) {
  const { roomCode: rawRoomCode } = await params;
  const roomCode = normalizeRoomCode(rawRoomCode);

  const room = await prisma.gameRoom.findUnique({
    where: { code: roomCode },
    select: {
      code: true,
      status: true,
      contest: {
        select: { name: true },
      },
    },
  });

  if (!room) {
    return (
      <div className="min-h-screen w-full flex flex-col items-center justify-center p-6 text-center text-white bg-black/50">
        <div className="max-w-md bg-black/80 border border-white/20 p-8 rounded-3xl backdrop-blur-xl shadow-2xl">
          <h1 className="text-3xl font-black mb-3 text-pink-500">
            Room Not Found
          </h1>
          <p className="text-white/60 mb-8">
            We couldn&apos;t find a room with code{" "}
            <span className="font-mono font-bold text-white">{roomCode}</span>.
          </p>
          <Button href="/" variant="secondary" className="w-full">
            Back to Home
          </Button>
        </div>
      </div>
    );
  }

  if (room.status !== "SUBMISSIONS_OPEN") {
    return (
      <div className="min-h-screen w-full flex flex-col items-center justify-center p-6 text-center text-white bg-black/50">
        <div className="max-w-md bg-black/80 border border-white/20 p-8 rounded-3xl backdrop-blur-xl shadow-2xl">
          <h1 className="text-3xl font-black mb-3 text-cyan-400">
            Submissions Closed
          </h1>
          <p className="text-white/60 mb-8">
            Entry submissions for <strong>{room.contest.name}</strong> are
            already closed. You can join the party in the room!
          </p>
          <div className="flex flex-col gap-3">
            <Button href={`/room/${room.code}?mode=player`} className="w-full">
              Go to Room {room.code}
            </Button>
            <Button href="/" variant="secondary" className="w-full">
              Back to Home
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <SubmitEntryForm roomCode={room.code} contestName={room.contest.name} />
  );
}
