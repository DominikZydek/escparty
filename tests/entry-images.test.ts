import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  FALLBACK_POSTCARD,
  hasRealEntryImages,
  resolveEntryImages,
} from "../lib/entry-images.ts";

describe("entry-images resolver", () => {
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
});
