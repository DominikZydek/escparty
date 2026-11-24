export const MIN_SUBMISSIONS = 10;

export const EUROVISION_POINTS_DESC = [12, 10, 8, 7, 6, 5, 4, 3, 2, 1] as const;
export const EUROVISION_POINTS_ASC = [1, 2, 3, 4, 5, 6, 7, 8, 10, 12] as const;
export const ALLOWED_POINTS = new Set<number>(EUROVISION_POINTS_ASC);

export interface VoteInput {
  entryId: string;
  points: number;
}

export function validateVotesPayload(
  votes: VoteInput[],
  validEntryIds: Set<string>,
): { ok: true } | { ok: false; error: string } {
  if (!Array.isArray(votes) || votes.length === 0) {
    return { ok: false, error: "Missing voting data." };
  }

  if (votes.length !== ALLOWED_POINTS.size) {
    return {
      ok: false,
      error: `You must assign exactly ${ALLOWED_POINTS.size} votes.`,
    };
  }

  const pointValues = votes.map((v) => v.points);
  const uniquePoints = new Set(pointValues);
  const isValidPoints =
    pointValues.every((p) => ALLOWED_POINTS.has(p)) &&
    uniquePoints.size === ALLOWED_POINTS.size;

  if (!isValidPoints) {
    return {
      ok: false,
      error:
        "Invalid points distribution. Use standard Eurovision scale (1-8, 10, 12).",
    };
  }

  const seenEntries = new Set<string>();
  for (const vote of votes) {
    if (!validEntryIds.has(vote.entryId)) {
      return { ok: false, error: "Invalid song in ballot." };
    }
    if (seenEntries.has(vote.entryId)) {
      return {
        ok: false,
        error: "You cannot vote for the same song multiple times.",
      };
    }
    seenEntries.add(vote.entryId);
  }

  return { ok: true };
}

export interface ScoringEntry {
  id: string;
  country: string;
}

export interface ScoringVote {
  entryId: string;
  points: number;
}

export interface ScoringPlayer {
  id: string;
  name: string;
  votes: ScoringVote[];
}

interface EntryStats {
  total: number;
  voterCount: number;
  pointCounts: Record<number, number>;
}

function computeStatsForVotes(
  entries: ScoringEntry[],
  votesList: ScoringVote[],
): Record<string, EntryStats> {
  const stats: Record<string, EntryStats> = {};
  for (const entry of entries) {
    stats[entry.id] = { total: 0, voterCount: 0, pointCounts: {} };
  }

  for (const vote of votesList) {
    const entryStats = stats[vote.entryId];
    if (!entryStats) continue;
    entryStats.total += vote.points;
    if (vote.points > 0) {
      entryStats.voterCount += 1;
      entryStats.pointCounts[vote.points] =
        (entryStats.pointCounts[vote.points] ?? 0) + 1;
    }
  }

  return stats;
}

export function compareEntriesWithTieBreak(
  a: ScoringEntry,
  b: ScoringEntry,
  statsMap: Record<string, EntryStats>,
): number {
  const statsA = statsMap[a.id] ?? { total: 0, voterCount: 0, pointCounts: {} };
  const statsB = statsMap[b.id] ?? { total: 0, voterCount: 0, pointCounts: {} };

  if (statsB.total !== statsA.total) {
    return statsB.total - statsA.total;
  }

  // Official Eurovision tie-break #1: more voters awarding points
  if (statsB.voterCount !== statsA.voterCount) {
    return statsB.voterCount - statsA.voterCount;
  }

  // Official Eurovision tie-break #2: most 12s, then 10s, then 8..1
  for (const pt of EUROVISION_POINTS_DESC) {
    const diff = (statsB.pointCounts[pt] ?? 0) - (statsA.pointCounts[pt] ?? 0);
    if (diff !== 0) return diff;
  }

  // Deterministic alphabetical fallback
  return a.country.localeCompare(b.country);
}

export function getWinnerEntry<T extends ScoringEntry>(
  entries: T[],
  players: ScoringPlayer[],
): (T & { points: number }) | null {
  if (!entries || entries.length === 0) return null;

  const allVotes = players.flatMap((p) => p.votes);
  const statsMap = computeStatsForVotes(entries, allVotes);

  const sorted = [...entries].sort((a, b) =>
    compareEntriesWithTieBreak(a, b, statsMap),
  );
  const top = sorted[0];
  return top ? { ...top, points: statsMap[top.id]?.total ?? 0 } : null;
}

export function getSortedVotingPlayers<P extends ScoringPlayer>(
  entries: ScoringEntry[],
  players: P[],
): P[] {
  const voters = players.filter((p) => p.votes.length > 0);
  if (entries.length === 0 || voters.length === 0) return [];

  const winner = getWinnerEntry(entries, voters);
  const winnerId = winner?.id;

  return [...voters].sort((a, b) => {
    const pointsToWinnerA =
      a.votes.find((v) => v.entryId === winnerId)?.points ?? 0;
    const pointsToWinnerB =
      b.votes.find((v) => v.entryId === winnerId)?.points ?? 0;

    if (pointsToWinnerA !== pointsToWinnerB) {
      return pointsToWinnerA - pointsToWinnerB;
    }
    return a.name.localeCompare(b.name);
  });
}

export function calculateScoreboardEntries<T extends ScoringEntry>(
  entries: T[],
  sortedPlayers: ScoringPlayer[],
  currentVoterId: string | null,
  revealedIndex: number,
  showAll: boolean,
): (T & { points: number; currentPointsToAdd: number | null })[] {
  if (entries.length === 0) return [];

  if (currentVoterId === null && !showAll) {
    return [...entries]
      .sort((a, b) => a.country.localeCompare(b.country))
      .map((e) => ({ ...e, points: 0, currentPointsToAdd: null }));
  }

  const currentVoterIndex = currentVoterId
    ? sortedPlayers.findIndex((p) => p.id === currentVoterId)
    : -1;

  const appliedVotes: ScoringVote[] = [];
  const currentPointsToAddByEntry: Record<string, number | null> = {};
  for (const e of entries) {
    currentPointsToAddByEntry[e.id] = null;
  }

  sortedPlayers.forEach((player, index) => {
    if (showAll) {
      for (const v of player.votes) {
        appliedVotes.push(v);
      }
      return;
    }

    if (currentVoterIndex === -1) return;

    if (index < currentVoterIndex) {
      for (const v of player.votes) {
        appliedVotes.push(v);
      }
    } else if (index === currentVoterIndex) {
      for (const v of player.votes) {
        const pointIdx = EUROVISION_POINTS_ASC.indexOf(
          v.points as (typeof EUROVISION_POINTS_ASC)[number],
        );
        if (pointIdx !== -1 && pointIdx <= revealedIndex) {
          appliedVotes.push(v);
          if (pointIdx === revealedIndex && v.entryId in currentPointsToAddByEntry) {
            currentPointsToAddByEntry[v.entryId] = v.points;
          }
        }
      }
    }
  });

  const statsMap = computeStatsForVotes(entries, appliedVotes);

  return [...entries]
    .sort((a, b) => compareEntriesWithTieBreak(a, b, statsMap))
    .map((entry) => ({
      ...entry,
      points: statsMap[entry.id]?.total ?? 0,
      currentPointsToAdd: currentPointsToAddByEntry[entry.id] ?? null,
    }));
}
