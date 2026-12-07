import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  FALLBACK_POSTCARD,
  getEntryImageStatus,
  hasRealEntryImages,
  isYouTubeFrameUrl,
  needsImageSync,
  resolveEntryImages,
  splitArtistNames,
} from "../lib/entry-images.ts";

describe("entry-images resolver & status classification", () => {
  it("keeps real Last.fm URLs completely untouched", () => {
    const lastFmUrls = [
      "https://lastfm.freetls.fastly.net/i/u/ar0/1.jpg",
      "https://lastfm.freetls.fastly.net/i/u/ar0/2.jpg",
    ];
    assert.equal(hasRealEntryImages(lastFmUrls), true);
    assert.deepEqual(
      resolveEntryImages({
        imageUrls: lastFmUrls,
        videoUrl: "https://www.youtube.com/embed/xfn6ssOf_zU",
      }),
      lastFmUrls,
    );
  });

  it("falls back to YouTube video frames when imageUrls is empty", () => {
    assert.equal(hasRealEntryImages([]), false);
    assert.equal(hasRealEntryImages(null), false);
    assert.deepEqual(
      resolveEntryImages({
        imageUrls: [],
        videoUrl: "https://www.youtube.com/embed/xfn6ssOf_zU",
      }),
      [
        "https://i.ytimg.com/vi/xfn6ssOf_zU/maxresdefault.jpg",
        "https://i.ytimg.com/vi/xfn6ssOf_zU/hq1.jpg",
        "https://i.ytimg.com/vi/xfn6ssOf_zU/hq2.jpg",
        "https://i.ytimg.com/vi/xfn6ssOf_zU/hq3.jpg",
      ],
    );
  });

  it("falls back to YouTube video frames when imageUrls contains only fallback-postcard.png", () => {
    const repeatedFallback = Array(15).fill("/fallback-postcard.png");
    assert.equal(hasRealEntryImages(repeatedFallback), false);
    assert.deepEqual(
      resolveEntryImages({
        imageUrls: repeatedFallback,
        videoUrl: "https://youtu.be/xfn6ssOf_zU",
      }),
      [
        "https://i.ytimg.com/vi/xfn6ssOf_zU/maxresdefault.jpg",
        "https://i.ytimg.com/vi/xfn6ssOf_zU/hq1.jpg",
        "https://i.ytimg.com/vi/xfn6ssOf_zU/hq2.jpg",
        "https://i.ytimg.com/vi/xfn6ssOf_zU/hq3.jpg",
      ],
    );
  });

  it("filters out fallback-postcard.png when mixed with real images", () => {
    const mixed = [
      "https://lastfm.freetls.fastly.net/i/u/ar0/real.jpg",
      "/fallback-postcard.png",
      "",
    ];
    assert.equal(hasRealEntryImages(mixed), true);
    assert.deepEqual(
      resolveEntryImages({
        imageUrls: mixed,
        videoUrl: "https://youtu.be/xfn6ssOf_zU",
      }),
      ["https://lastfm.freetls.fastly.net/i/u/ar0/real.jpg"],
    );
  });

  it("falls back to /fallback-postcard.png when both imageUrls and videoUrl are missing or invalid", () => {
    assert.deepEqual(
      resolveEntryImages({
        imageUrls: [],
        videoUrl: null,
      }),
      [FALLBACK_POSTCARD],
    );
    assert.deepEqual(
      resolveEntryImages({
        imageUrls: ["/fallback-postcard.png"],
        videoUrl: "https://example.com/not-youtube",
      }),
      [FALLBACK_POSTCARD],
    );
  });

  it("identifies YouTube frame URLs accurately", () => {
    assert.equal(
      isYouTubeFrameUrl("https://i.ytimg.com/vi/xfn6ssOf_zU/maxresdefault.jpg"),
      true,
    );
    assert.equal(
      isYouTubeFrameUrl("https://i.ytimg.com/vi/xfn6ssOf_zU/hq2.jpg"),
      true,
    );
    assert.equal(
      isYouTubeFrameUrl("https://lastfm.freetls.fastly.net/i/u/ar0/1.jpg"),
      false,
    );
    assert.equal(isYouTubeFrameUrl("/fallback-postcard.png"), false);
  });

  it("classifies all 4 image states, deduplicates uniqueCount, and computes needsImageSync", () => {
    // 1. pending (never fetched yet)
    const pendingEntry = { imagesFetched: false, imageUrls: [] };
    assert.deepEqual(getEntryImageStatus(pendingEntry), {
      source: "pending",
      uniqueCount: 0,
    });
    assert.equal(needsImageSync(pendingEntry), true);

    // 2. missing (Last.fm tried, returned fallback only)
    const missingEntry = {
      imagesFetched: true,
      imageUrls: Array(15).fill("/fallback-postcard.png"),
    };
    assert.deepEqual(getEntryImageStatus(missingEntry), {
      source: "missing",
      uniqueCount: 0,
    });
    assert.equal(needsImageSync(missingEntry), true);

    // 3. lastfm (deduplicates repeated URLs)
    const lastFmEntry = {
      imagesFetched: true,
      imageUrls: [
        "https://lastfm.freetls.fastly.net/i/u/ar0/1.jpg",
        "https://lastfm.freetls.fastly.net/i/u/ar0/2.jpg",
        "https://lastfm.freetls.fastly.net/i/u/ar0/1.jpg",
      ],
    };
    assert.deepEqual(getEntryImageStatus(lastFmEntry), {
      source: "lastfm",
      uniqueCount: 2,
    });
    assert.equal(needsImageSync(lastFmEntry), false);

    // 4. seeded official entry (imagesFetched: false, but populated with Last.fm URLs by fetch-images.ts)
    const officialSeededEntry = {
      imagesFetched: false,
      imageUrls: ["https://lastfm.freetls.fastly.net/i/u/ar0/1.jpg"],
    };
    assert.deepEqual(getEntryImageStatus(officialSeededEntry), {
      source: "lastfm",
      uniqueCount: 1,
    });
    assert.equal(needsImageSync(officialSeededEntry), false);

    // 5. youtube (explicitly filled with YT frames)
    const ytEntry = {
      imagesFetched: true,
      imageUrls: [
        "https://i.ytimg.com/vi/xfn6ssOf_zU/maxresdefault.jpg",
        "https://i.ytimg.com/vi/xfn6ssOf_zU/hq1.jpg",
        "https://i.ytimg.com/vi/xfn6ssOf_zU/hq2.jpg",
        "https://i.ytimg.com/vi/xfn6ssOf_zU/hq3.jpg",
      ],
    };
    assert.deepEqual(getEntryImageStatus(ytEntry), {
      source: "youtube",
      uniqueCount: 4,
    });
    assert.equal(needsImageSync(ytEntry), false);
  });

  it("splits collaboration artists without breaking artist names ending in X", () => {
    assert.deepEqual(splitArtistNames("TEYA DORA X NIKOLIJA"), [
      "TEYA DORA",
      "NIKOLIJA",
    ]);
    assert.deepEqual(splitArtistNames("Annet X & Sara Rikas"), [
      "Annet X",
      "Sara Rikas",
    ]);
    assert.deepEqual(splitArtistNames("Annet X ft. Sara Rikas"), [
      "Annet X",
      "Sara Rikas",
    ]);
    assert.deepEqual(splitArtistNames("Annet X feat. Sara Rikas"), [
      "Annet X",
      "Sara Rikas",
    ]);
    assert.deepEqual(splitArtistNames("Annet X and Sara Rikas"), [
      "Annet X",
      "Sara Rikas",
    ]);
    assert.deepEqual(splitArtistNames("Annet X, Sara Rikas"), [
      "Annet X",
      "Sara Rikas",
    ]);
    assert.deepEqual(splitArtistNames("Annet X , Sara Rikas"), [
      "Annet X",
      "Sara Rikas",
    ]);
    assert.deepEqual(splitArtistNames("Lil Nas X & Billy Ray Cyrus"), [
      "Lil Nas X",
      "Billy Ray Cyrus",
    ]);
    assert.deepEqual(splitArtistNames("Annet X"), ["Annet X"]);
    assert.deepEqual(splitArtistNames("Artist A x Artist B & Artist C"), [
      "Artist A",
      "Artist B",
      "Artist C",
    ]);
  });
});
