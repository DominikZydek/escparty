import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import prisma from "@/lib/prisma";
import {
  normalizeRoomCode,
  PLAYER_COOKIE_NAME,
  verifyHostAccess,
} from "@/lib/auth";

import LobbyScreen from "@/components/LobbyScreen";
import PlayerJoinScreen from "@/components/PlayerJoinScreen";
import HostVotingDashboard from "@/components/HostVotingDashboard";
import VotingScreen from "@/components/VotingScreen";
import ResultsScreen from "@/components/ResultsScreen";
import { getAvatars } from "@/app/actions/player";
import PlayerWatchingScreen from "@/components/PlayerWatchingScreen";
import HostWatchingScreen from "@/components/HostWatchingScreen";
import HostRunningOrderScreen from "@/components/HostRunningOrderScreen";
import PlayerDrawWaitingScreen from "@/components/PlayerDrawWaitingScreen";
import HostSubmissionsDashboard from "@/components/HostSubmissionsDashboard";
import Button from "@/components/Button";

interface PageProps {
  params: Promise<{ roomCode: string }>;
}

export default async function RoomPage({ params }: PageProps) {
  const { roomCode: rawRoomCode } = await params;
  const roomCode = normalizeRoomCode(rawRoomCode);

  if (rawRoomCode !== roomCode) {
    redirect(`/room/${roomCode}`);
  }

  const cookieStore = await cookies();
  const [isHost, room] = await Promise.all([
    verifyHostAccess(roomCode),
    prisma.gameRoom.findUnique({
      where: { code: roomCode },
      include: {
        players: { include: { avatar: true } },
        contest: true,
      },
    }),
  ]);

  if (!room) {
    return <div className="text-white text-center mt-20">Room not found</div>;
  }

  const playerIdCookie = cookieStore.get(PLAYER_COOKIE_NAME)?.value;
  const currentPlayer = playerIdCookie
    ? (room.players.find((p) => p.id === playerIdCookie) ?? null)
    : null;

  switch (room.status) {
    case "SUBMISSIONS_OPEN":
      if (isHost) {
        return (
          <HostSubmissionsDashboard
            roomCode={roomCode}
            hostPin={room.hostPin}
            contestName={room.contest.name}
          />
        );
      }

      return (
        <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center text-white bg-black/50">
          <div className="max-w-md bg-black/80 border border-white/20 p-8 rounded-2xl backdrop-blur-md shadow-2xl animate-in zoom-in duration-300">
            <h1 className="text-3xl font-black mb-4 drop-shadow-lg text-pink-500">
              Hold your horses!
            </h1>
            <p className="text-white/70 mb-8 leading-relaxed">
              The lobby for <strong>{room.contest.name}</strong> is not open
              yet. The host is currently collecting entries.
            </p>
            <div className="flex flex-col gap-4">
              <Button href={`/submit/${roomCode}`}>Submit an Entry</Button>
              <Button href="/" variant="secondary">
                Go back home
              </Button>
            </div>
          </div>
        </div>
      );

    case "LOBBY": {
      if (isHost) {
        return (
          <LobbyScreen roomCode={roomCode} initialPlayers={room.players} />
        );
      }

      const avatars = await getAvatars();
      return (
        <PlayerJoinScreen
          roomCode={roomCode}
          avatars={avatars}
          roomStatus="LOBBY"
          initialPlayer={currentPlayer}
        />
      );
    }

    case "RUNNING_ORDER": {
      if (isHost) {
        const entriesToDraw = await prisma.entry.findMany({
          where: { contestId: room.contestId },
        });

        return (
          <HostRunningOrderScreen roomCode={roomCode} entries={entriesToDraw} />
        );
      }

      if (currentPlayer) {
        return <PlayerDrawWaitingScreen roomCode={roomCode} />;
      }

      // Late join allowed during RUNNING_ORDER
      const avatars = await getAvatars();
      return (
        <PlayerJoinScreen
          roomCode={roomCode}
          avatars={avatars}
          roomStatus="RUNNING_ORDER"
          initialPlayer={null}
        />
      );
    }

    case "WATCHING": {
      const contestEntries = await prisma.entry.findMany({
        where: { contestId: room.contestId },
        orderBy: { order: "asc" },
      });

      if (isHost) {
        return (
          <HostWatchingScreen
            roomCode={roomCode}
            entries={contestEntries}
            initialEntryId={room.currentEntryId}
            contestName={room.contest.name}
          />
        );
      }

      if (currentPlayer) {
        return (
          <PlayerWatchingScreen
            roomCode={roomCode}
            entries={contestEntries}
            initialEntryId={room.currentEntryId}
          />
        );
      }

      // Late join allowed during WATCHING
      const avatars = await getAvatars();
      return (
        <PlayerJoinScreen
          roomCode={roomCode}
          avatars={avatars}
          roomStatus="WATCHING"
          initialPlayer={null}
        />
      );
    }

    case "VOTING": {
      if (isHost) {
        const [votedPlayers, contestEntriesForHost] = await Promise.all([
          prisma.player.findMany({
            where: {
              roomCode,
              votes: { some: {} },
            },
            select: { id: true },
          }),
          prisma.entry.findMany({
            where: { contestId: room.contestId },
            orderBy: { order: "asc" },
          }),
        ]);

        return (
          <HostVotingDashboard
            roomCode={roomCode}
            totalPlayers={room.players.length}
            initialVotedPlayerIds={votedPlayers.map((p) => p.id)}
            entries={contestEntriesForHost}
          />
        );
      }

      if (currentPlayer) {
        const [entries, existingVotes] = await Promise.all([
          prisma.entry.findMany({
            where: { contestId: room.contestId },
            orderBy: { order: "asc" },
          }),
          prisma.vote.findMany({
            where: { playerId: currentPlayer.id },
            select: { entryId: true, points: true },
          }),
        ]);

        return (
          <VotingScreen
            roomCode={roomCode}
            playerId={currentPlayer.id}
            entries={entries}
            initialHasVoted={existingVotes.length > 0}
            initialVotes={existingVotes}
          />
        );
      }

      return redirect(`/join-room?code=${roomCode}&error=voting_in_progress`);
    }

    case "RESULTS": {
      const [roomData, allEntries] = await Promise.all([
        prisma.gameRoom.findUnique({
          where: { code: roomCode },
          include: {
            contest: true,
            players: {
              include: {
                avatar: true,
                votes: {
                  include: { entry: true },
                },
              },
            },
          },
        }),
        prisma.entry.findMany({
          where: { contestId: room.contestId },
        }),
      ]);

      if (!roomData) return <div>Error loading data</div>;

      return (
        <ResultsScreen
          contest={roomData.contest}
          roomCode={roomCode}
          isHost={isHost}
          currentPlayerId={currentPlayer?.id}
          players={roomData.players}
          entries={allEntries}
          initialCurrentVoterId={roomData.currentVoterId}
          initialRevealedIndex={roomData.revealedPointIndex}
          initialResultsStage={roomData.resultsStage}
        />
      );
    }

    default:
      return <div>Unknown Status</div>;
  }
}
