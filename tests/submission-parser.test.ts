import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  findMatchingItunesResult,
  parseYouTubeMetadata,
} from "../lib/submission-parser.ts";

describe("submission-parser", () => {
  it("parses standard YouTube titles and preserves words containing 'live'", () => {
    assert.deepEqual(
      parseYouTubeMetadata(
        "The Opposites - Kom Naar Huis (Official Music Video)",
        "The Opposites",
      ),
      { artist: "The Opposites", songTitle: "Kom Naar Huis" },
    );

    // Must not corrupt words like "Oliver" or "Alive"
    assert.deepEqual(
      parseYouTubeMetadata("Oliver Heldens - Stay Alive (Official Video)"),
      { artist: "Oliver Heldens", songTitle: "Stay Alive" },
    );

    // Strips standalone "Live" and Eurovision tags
    assert.deepEqual(
      parseYouTubeMetadata(
        "Justyna Steczkowska - GAJA | Poland | Live Eurovision 2025",
      ),
      { artist: "Justyna Steczkowska", songTitle: "GAJA" },
    );
  });

  it("falls back to cleaned YouTube channel author_name when title has no dash", () => {
    assert.deepEqual(
      parseYouTubeMetadata("Kom Naar Huis (Official Video)", "The Opposites - Topic"),
      { artist: "The Opposites", songTitle: "Kom Naar Huis" },
    );

    assert.deepEqual(
      parseYouTubeMetadata("Ulice", "Teya Dora Official"),
      { artist: "Teya Dora", songTitle: "Ulice" },
    );
  });

  it("rejects unrelated iTunes matches like the Opposites -> Ali B false positive", () => {
    const match = findMatchingItunesResult("The Opposites", "Kom Naar Huis", [
      {
        artistName: "Ali B",
        trackName: "Je Weet Zelluf (featuring The Opposites)",
      },
    ]);
    assert.equal(match, null);
  });

  it("accepts genuine iTunes matches (including diacritics and subtitles) and picks the best candidate", () => {
    const match = findMatchingItunesResult("Justyna Steczkowska", "Gaja", [
      { artistName: "Someone Else", trackName: "Gaja Remix" },
      { artistName: "Justyna Steczkowska", trackName: "GAJA" },
    ]);
    assert.deepEqual(match, {
      artist: "Justyna Steczkowska",
      songTitle: "GAJA",
    });

    const polishMatch = findMatchingItunesResult("Michal Szpak", "Color of Your Life", [
      { artistName: "Michał Szpak", trackName: "Color of Your Life (Eurovision Edit)" },
    ]);
    assert.deepEqual(polishMatch, {
      artist: "Michał Szpak",
      songTitle: "Color of Your Life (Eurovision Edit)",
    });
  });
});
