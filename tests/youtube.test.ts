import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  extractYouTubeId,
  getYouTubeFallbackFrames,
  getYouTubeHqFallbackUrl,
  isYouTubeLetterboxedFrame,
  toYouTubeEmbedUrl,
  toYouTubeWatchUrl,
} from "../lib/youtube.ts";

describe("youtube URL parser", () => {
  it("extracts IDs from all valid YouTube URL formats", () => {
    assert.equal(
      extractYouTubeId("https://www.youtube.com/watch?v=xfn6ssOf_zU"),
      "xfn6ssOf_zU",
    );
    assert.equal(
      extractYouTubeId("https://youtube.com/watch?si=abc&v=xfn6ssOf_zU&t=42"),
      "xfn6ssOf_zU",
    );
    assert.equal(
      extractYouTubeId("https://youtu.be/xfn6ssOf_zU?si=12345"),
      "xfn6ssOf_zU",
    );
    assert.equal(
      extractYouTubeId("https://www.youtube.com/embed/xfn6ssOf_zU?autoplay=1"),
      "xfn6ssOf_zU",
    );
    assert.equal(
      extractYouTubeId("https://www.youtube.com/shorts/xfn6ssOf_zU"),
      "xfn6ssOf_zU",
    );
    assert.equal(
      extractYouTubeId("https://www.youtube.com/live/xfn6ssOf_zU?feature=share"),
      "xfn6ssOf_zU",
    );
    assert.equal(
      extractYouTubeId("https://music.youtube.com/watch?v=xfn6ssOf_zU"),
      "xfn6ssOf_zU",
    );
    assert.equal(
      extractYouTubeId("https://m.youtube.com/watch?v=xfn6ssOf_zU"),
      "xfn6ssOf_zU",
    );
  });

  it("rejects non-YouTube domains, malformed URLs, and invalid video IDs", () => {
    assert.equal(
      extractYouTubeId("https://evil.com/watch?v=xfn6ssOf_zU"),
      null,
    );
    assert.equal(
      extractYouTubeId("javascript:alert(1)//youtube.com/watch?v=xfn6ssOf_zU"),
      null,
    );
    assert.equal(extractYouTubeId("https://www.youtube.com/watch?v=short"), null);
    assert.equal(extractYouTubeId("not-a-url"), null);
    assert.equal(extractYouTubeId(""), null);
    assert.equal(extractYouTubeId(null), null);
  });

  it("formats canonical embed and watch URLs", () => {
    assert.equal(
      toYouTubeEmbedUrl("https://youtu.be/xfn6ssOf_zU"),
      "https://www.youtube.com/embed/xfn6ssOf_zU",
    );
    assert.equal(
      toYouTubeWatchUrl("https://www.youtube.com/embed/xfn6ssOf_zU"),
      "https://www.youtube.com/watch?v=xfn6ssOf_zU",
    );
    assert.equal(toYouTubeEmbedUrl("https://example.com/video"), null);
  });

  it("generates YouTube fallback frames and hqdefault fallback URL", () => {
    assert.deepEqual(
      getYouTubeFallbackFrames("https://www.youtube.com/embed/xfn6ssOf_zU"),
      [
        "https://i.ytimg.com/vi/xfn6ssOf_zU/maxresdefault.jpg",
        "https://i.ytimg.com/vi/xfn6ssOf_zU/hq1.jpg",
        "https://i.ytimg.com/vi/xfn6ssOf_zU/hq2.jpg",
        "https://i.ytimg.com/vi/xfn6ssOf_zU/hq3.jpg",
      ],
    );
    assert.deepEqual(getYouTubeFallbackFrames("https://example.com/bad"), []);
    assert.deepEqual(getYouTubeFallbackFrames(null), []);

    assert.equal(
      getYouTubeHqFallbackUrl(
        "https://i.ytimg.com/vi/xfn6ssOf_zU/maxresdefault.jpg",
      ),
      "https://i.ytimg.com/vi/xfn6ssOf_zU/hqdefault.jpg",
    );
    assert.equal(
      getYouTubeHqFallbackUrl("https://i.ytimg.com/vi/xfn6ssOf_zU/hq1.jpg"),
      null,
    );
    assert.equal(
      getYouTubeHqFallbackUrl("https://lastfm.freetls.fastly.net/i/u/ar0/abc.jpg"),
      null,
    );
  });

  it("identifies 4:3 letterboxed YouTube frames vs 16:9 or Last.fm images", () => {
    assert.equal(
      isYouTubeLetterboxedFrame("https://i.ytimg.com/vi/xfn6ssOf_zU/hqdefault.jpg"),
      true,
    );
    assert.equal(
      isYouTubeLetterboxedFrame("https://i.ytimg.com/vi/xfn6ssOf_zU/hq1.jpg"),
      true,
    );
    assert.equal(
      isYouTubeLetterboxedFrame("https://i.ytimg.com/vi/xfn6ssOf_zU/hq2.jpg"),
      true,
    );
    assert.equal(
      isYouTubeLetterboxedFrame("https://i.ytimg.com/vi/xfn6ssOf_zU/hq3.jpg"),
      true,
    );

    assert.equal(
      isYouTubeLetterboxedFrame(
        "https://i.ytimg.com/vi/xfn6ssOf_zU/maxresdefault.jpg",
      ),
      false,
    );
    assert.equal(
      isYouTubeLetterboxedFrame(
        "https://lastfm.freetls.fastly.net/i/u/ar0/abc.jpg",
      ),
      false,
    );
    assert.equal(isYouTubeLetterboxedFrame("/fallback-postcard.png"), false);
    assert.equal(isYouTubeLetterboxedFrame(null), false);
  });
});
