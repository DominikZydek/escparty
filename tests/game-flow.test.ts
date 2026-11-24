import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  calculateScoreboardEntries,
  EUROVISION_POINTS_ASC,
  EUROVISION_POINTS_DESC,
  getSortedVotingPlayers,
  getWinnerEntry,
  MIN_SUBMISSIONS,
  validateVotesPayload,
} from "../lib/scoring.ts";
import { buildRoomStatePayload } from "../lib/room-state.ts";
import { signHostToken, verifyHostToken } from "../lib/auth-crypto.ts";

describe("end-to-end game flow simulation", () => {
  it("enforces minimum 10 submissions constant", () => {
    assert.equal(MIN_SUBMISSIONS, 10);
  });

  it("simulates full 10-entry contest voting, non-voting late/absent player, step-by-step reveal, and reconnect snapshot", () => {
    const entries = Array.from({ length: 10 }, (_, i) => ({
      id: `song-${i + 1}`,
      country: `Country ${String(i + 1).padStart(2, "0")}`,
    }));
    const validEntryIds = new Set(entries.map((e) => e.id));

    // Player 1 votes in ascending order: song-1 gets 12, song-2 gets 10, ...
    const p1Votes = EUROVISION_POINTS_DESC.map((points, idx) => ({
      entryId: entries[idx].id,
      points,
    }));
    assert.deepEqual(validateVotesPayload(p1Votes, validEntryIds), { ok: true });

    // Player 2 reverses the order: song-10 gets 12, song-9 gets 10, ...
    const p2Votes = EUROVISION_POINTS_DESC.map((points, idx) => ({
      entryId: entries[entries.length - 1 - idx].id,
      points,
    }));
    assert.deepEqual(validateVotesPayload(p2Votes, validEntryIds), { ok: true });

    // Player 3 joined late in WATCHING, never submitted votes
    const players = [
      { id: "p1", name: "Alice", votes: p1Votes },
      { id: "p2", name: "Bob", votes: p2Votes },
      { id: "p3", name: "Charlie (Absent)", votes: [] },
    ];

    // Snapshot during VOTING reflects exact votedPlayerIds without drift
    const votingSnapshot = buildRoomStatePayload({
      code: "ESC1",
      status: "VOTING",
      currentEntryId: null,
      currentVoterId: null,
      revealedPointIndex: -1,
      resultsStage: "PRESENTING",
      players: players.map((p) => ({
        id: p.id,
        votes: p.votes.slice(0, 1).map((_, idx) => ({ id: `${p.id}-v-${idx}` })),
      })),
    });
    assert.equal(votingSnapshot.totalPlayers, 3);
    assert.deepEqual(votingSnapshot.votedPlayerIds, ["p1", "p2"]);

    // In RESULTS, non-voting player is filtered out so ceremony never stalls
    const sortedVoters = getSortedVotingPlayers(entries, players);
    assert.equal(sortedVoters.length, 2);
    assert.equal(
      sortedVoters.some((p) => p.id === "p3"),
      false,
    );

    // Before first voter starts: all scores are 0, alphabetical order
    const preStart = calculateScoreboardEntries(
      entries,
      sortedVoters,
      null,
      -1,
      false,
    );
    assert.ok(preStart.every((e) => e.points === 0));

    // Step-by-step reveal for voter #0: points accumulate monotonically
    const voter0 = sortedVoters[0];
    let prevSum = 0;
    for (let idx = 0; idx < EUROVISION_POINTS_ASC.length; idx++) {
      const board = calculateScoreboardEntries(
        entries,
        sortedVoters,
        voter0.id,
        idx,
        false,
      );
      const totalSum = board.reduce((acc, e) => acc + e.points, 0);
      assert.equal(totalSum, prevSum + EUROVISION_POINTS_ASC[idx]);
      prevSum = totalSum;

      // Exactly one song has currentPointsToAdd === EUROVISION_POINTS_ASC[idx]
      const highlighted = board.filter((e) => e.currentPointsToAdd !== null);
      assert.equal(highlighted.length, 1);
      assert.equal(highlighted[0].currentPointsToAdd, EUROVISION_POINTS_ASC[idx]);
    }

    // After all points revealed across both voters (showAll = true), total sum = 2 * 58 = 116
    const finalBoard = calculateScoreboardEntries(
      entries,
      sortedVoters,
      sortedVoters[1].id,
      9,
      true,
    );
    const grandTotal = finalBoard.reduce((acc, e) => acc + e.points, 0);
    assert.equal(grandTotal, 116);

    const winner = getWinnerEntry(entries, players);
    assert.equal(winner?.id, finalBoard[0].id);
    assert.equal(winner?.points, finalBoard[0].points);

    // Host cookie stays bound to room code + PIN
    const hostToken = signHostToken("ESC1", "987654");
    assert.equal(verifyHostToken(hostToken, "esc1", "987654"), true);
    assert.equal(verifyHostToken("ESC1", "ESC1", "987654"), false);
  });
});
