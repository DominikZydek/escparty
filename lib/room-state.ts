import type { GameStatus, ResultsStage } from "@prisma/client";

export interface RoomStateSnapshot {
  code: string;
  status: GameStatus;
  currentEntryId: string | null;
  currentVoterId: string | null;
  revealedPointIndex: number;
  resultsStage: ResultsStage;
  totalPlayers: number;
  votedPlayerIds: string[];
}

export interface RoomForSnapshot {
  code: string;
  status: GameStatus;
  currentEntryId: string | null;
  currentVoterId: string | null;
  revealedPointIndex: number;
  resultsStage: ResultsStage;
  players: {
    id: string;
    votes: { id: string }[];
  }[];
}

export function buildRoomStatePayload(room: RoomForSnapshot): RoomStateSnapshot {
  const votedPlayerIds = room.players
    .filter((p) => p.votes.length > 0)
    .map((p) => p.id);

  return {
    code: room.code,
    status: room.status,
    currentEntryId: room.currentEntryId,
    currentVoterId: room.currentVoterId,
    revealedPointIndex: room.revealedPointIndex,
    resultsStage: room.resultsStage,
    totalPlayers: room.players.length,
    votedPlayerIds,
  };
}

const PRIVATE_EMOJI_CHANNEL_REGEX = /^private-emojis-([A-Z0-9]{4})$/;

export function parsePrivateEmojiChannel(channelName: string): string | null {
  const match = channelName.match(PRIVATE_EMOJI_CHANNEL_REGEX);
  return match ? match[1] : null;
}
