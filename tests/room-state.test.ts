import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildRoomStatePayload,
  parsePrivateEmojiChannel,
} from "../lib/room-state.ts";

describe("room-state helpers", () => {
  it("builds accurate room state snapshot including votedPlayerIds", () => {
    const payload = buildRoomStatePayload({
      code: "AB12",
      status: "VOTING",
      currentEntryId: null,
      currentVoterId: null,
      revealedPointIndex: -1,
      resultsStage: "PRESENTING",
      players: [
        { id: "p1", votes: [{ id: "v1" }] },
        { id: "p2", votes: [] },
        { id: "p3", votes: [{ id: "v2" }] },
      ],
    });

    assert.equal(payload.code, "AB12");
    assert.equal(payload.status, "VOTING");
    assert.equal(payload.totalPlayers, 3);
    assert.deepEqual(payload.votedPlayerIds, ["p1", "p3"]);
    assert.equal(payload.revealedPointIndex, -1);
    assert.equal(payload.resultsStage, "PRESENTING");
  });

  it("parses valid private-emojis-<CODE> channels and rejects invalid ones", () => {
    assert.equal(parsePrivateEmojiChannel("private-emojis-AB12"), "AB12");
    assert.equal(parsePrivateEmojiChannel("private-emojis-0000"), "0000");

    assert.equal(parsePrivateEmojiChannel("private-emojis-ab12"), null);
    assert.equal(parsePrivateEmojiChannel("private-emojis-ABCDE"), null);
    assert.equal(parsePrivateEmojiChannel("private-other-AB12"), null);
    assert.equal(parsePrivateEmojiChannel("room-AB12"), null);
    assert.equal(parsePrivateEmojiChannel("private-emojis-AB12/extra"), null);
  });
});
