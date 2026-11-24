import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  calculateScoreboardEntries,
  EUROVISION_POINTS_DESC,
  getSortedVotingPlayers,
  getWinnerEntry,
  validateVotesPayload,
} from "../lib/scoring.ts";

const makeEntries = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `e${i + 1}`,
    country: `Country ${String(i + 1).padStart(2, "0")}`,
  }));

describe("scoring & vote validation", () => {
  it("accepts a valid 10-vote Eurovision ballot belonging to the contest", () => {
    const entries = makeEntries(12);
    const validIds = new Set(entries.map((e) => e.id));
    const votes = EUROVISION_POINTS_DESC.map((points, idx) => ({
      entryId: entries[idx].id,
      points,
    }));

    assert.deepEqual(validateVotesPayload(votes, validIds), { ok: true });
  });

  it("rejects ballots with fewer than 10 votes, duplicate entries, duplicate points, or foreign entries", () => {
    const entries = makeEntries(12);
    const validIds = new Set(entries.map((e) => e.id));

    const tooFew = validateVotesPayload(
      [{ entryId: "e1", points: 12 }],
      validIds,
    );
    assert.equal(tooFew.ok, false);

    const foreign = EUROVISION_POINTS_DESC.map((points, idx) => ({
      entryId: idx === 0 ? "foreign-entry" : entries[idx].id,
      points,
    }));
    assert.equal(validateVotesPayload(foreign, validIds).ok, false);

    const dupEntry = EUROVISION_POINTS_DESC.map((points, idx) => ({
      entryId: idx === 1 ? "e1" : entries[idx].id,
      points,
    }));
    assert.equal(validateVotesPayload(dupEntry, validIds).ok, false);

    const dupPoints = EUROVISION_POINTS_DESC.map((points, idx) => ({
      entryId: entries[idx].id,
      points: idx === 1 ? 12 : points,
    }));
    assert.equal(validateVotesPayload(dupPoints, validIds).ok, false);
  });

  it("breaks ties using Eurovision rules: voter count first, then highest point counts", () => {
    const entries = [
      { id: "a", country: "Austria" },
      { id: "b", country: "Belgium" },
      { id: "c", country: "Croatia" },
    ];

    // Austria: 12 (1 voter). Belgium: 6 + 6 = 12 (2 voters). Belgium must win!
    const playersRule1 = [
      {
        id: "p1",
        name: "Alice",
        votes: [
          { entryId: "a", points: 12 },
          { entryId: "b", points: 6 },
        ],
      },
      {
        id: "p2",
        name: "Bob",
        votes: [{ entryId: "b", points: 6 }],
      },
    ];
    assert.equal(getWinnerEntry(entries, playersRule1)?.id, "b");

    // Both Austria and Belgium have 18 pts from 2 voters:
    // Austria: 12 + 6, Belgium: 10 + 8 -> Austria wins on more 12-pointers!
    const playersRule2 = [
      {
        id: "p1",
        name: "Alice",
        votes: [
          { entryId: "a", points: 12 },
          { entryId: "b", points: 10 },
        ],
      },
      {
        id: "p2",
        name: "Bob",
        votes: [
          { entryId: "a", points: 6 },
          { entryId: "b", points: 8 },
        ],
      },
    ];
    assert.equal(getWinnerEntry(entries, playersRule2)?.id, "a");
  });

  it("filters out players who did not vote and handles empty lists safely", () => {
    const entries = makeEntries(3);
    const players = [
      { id: "p1", name: "NoVotes", votes: [] },
      { id: "p2", name: "VotedHigh", votes: [{ entryId: "e1", points: 12 }] },
      { id: "p3", name: "VotedLow", votes: [{ entryId: "e1", points: 2 }] },
    ];

    const sorted = getSortedVotingPlayers(entries, players);
    assert.deepEqual(
      sorted.map((p) => p.id),
      ["p3", "p2"],
    );

    assert.deepEqual(getSortedVotingPlayers(entries, []), []);
    assert.equal(getWinnerEntry([], players), null);
  });

  it("ignores unknown entryIds in votes without crashing during scoreboard calculation", () => {
    const entries = [
      { id: "e1", country: "Albania" },
      { id: "e2", country: "Belgium" },
    ];
    const players = [
      {
        id: "p1",
        name: "Alice",
        votes: [
          { entryId: "e1", points: 1 },
          { entryId: "e2", points: 12 },
          { entryId: "deleted-entry-id", points: 10 },
        ],
      },
    ];

    // Reveal index 0 => 1 point only
    const partial = calculateScoreboardEntries(entries, players, "p1", 0, false);
    assert.equal(partial[0].id, "e1");
    assert.equal(partial[0].points, 1);
    assert.equal(partial[0].currentPointsToAdd, 1);
    assert.equal(partial[1].points, 0);

    // Show all => e2 has 12, e1 has 1, deleted entry ignored cleanly
    const full = calculateScoreboardEntries(entries, players, "p1", 9, true);
    assert.equal(full[0].id, "e2");
    assert.equal(full[0].points, 12);
    assert.equal(full[1].id, "e1");
    assert.equal(full[1].points, 1);
  });
});
