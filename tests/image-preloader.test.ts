import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  clearImagePreloaderCache,
  getCachedImage,
  preloadImage,
  preloadImages,
} from "../lib/imagePreloader.ts";

type Behavior = {
  delayMs?: number;
  ok?: boolean;
  width?: number;
  height?: number;
  hang?: boolean;
};

describe("imagePreloader", () => {
  const originalImage = globalThis.Image;
  let behaviorByUrl: Record<string, Behavior> = {};
  let requestedUrls: string[] = [];
  let activeRequests = 0;
  let maxConcurrentRequests = 0;

  beforeEach(() => {
    clearImagePreloaderCache();
    behaviorByUrl = {};
    requestedUrls = [];
    activeRequests = 0;
    maxConcurrentRequests = 0;

    class MockImage {
      decoding = "auto";
      naturalWidth = 0;
      naturalHeight = 0;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      private _src = "";

      decode() {
        return Promise.resolve();
      }

      set src(value: string) {
        this._src = value;
        if (!value) {
          return;
        }
        requestedUrls.push(value);
        activeRequests++;
        if (activeRequests > maxConcurrentRequests) {
          maxConcurrentRequests = activeRequests;
        }

        const spec = behaviorByUrl[value] ?? {
          ok: true,
          width: 1920,
          height: 1080,
          delayMs: 5,
        };

        if (spec.hang) {
          // Intentionally never invoke onload/onerror so timeoutMs can trigger.
          return;
        }

        setTimeout(() => {
          activeRequests = Math.max(0, activeRequests - 1);
          if (spec.ok === false) {
            this.onerror?.();
          } else {
            this.naturalWidth = spec.width ?? 1920;
            this.naturalHeight = spec.height ?? 1080;
            this.onload?.();
          }
        }, spec.delayMs ?? 5);
      }

      get src() {
        return this._src;
      }
    }

    (globalThis as unknown as { Image: typeof MockImage }).Image = MockImage;
  });

  afterEach(() => {
    clearImagePreloaderCache();
    (globalThis as unknown as { Image: typeof originalImage }).Image =
      originalImage;
  });

  it("deduplicates identical URLs, detects vertical vs horizontal orientations, and does not retain HTMLImageElement references", async () => {
    behaviorByUrl["https://img.test/wide.jpg"] = {
      ok: true,
      width: 1600,
      height: 900,
    };
    behaviorByUrl["https://img.test/tall.jpg"] = {
      ok: true,
      width: 800,
      height: 1200,
    };

    const progressUpdates: Array<[number, number]> = [];
    const result = await preloadImages(
      [
        "https://img.test/wide.jpg",
        "https://img.test/tall.jpg",
        "https://img.test/wide.jpg",
        "https://img.test/tall.jpg",
      ],
      {
        onProgress: (loaded, total) => progressUpdates.push([loaded, total]),
      },
    );

    assert.equal(requestedUrls.length, 2);
    assert.equal(result.orientations["https://img.test/wide.jpg"], false);
    assert.equal(result.orientations["https://img.test/tall.jpg"], true);
    assert.deepEqual(progressUpdates, [
      [1, 2],
      [2, 2],
    ]);

    // Subsequent call uses cache with zero new Image requests and no retained DOM element in cache
    const cachedResult = await preloadImages([
      "https://img.test/wide.jpg",
      "https://img.test/tall.jpg",
    ]);
    assert.equal(requestedUrls.length, 2);
    assert.equal(cachedResult.orientations["https://img.test/tall.jpg"], true);
    const cachedEntry = getCachedImage("https://img.test/wide.jpg");
    assert.ok(cachedEntry?.loaded);
    assert.equal("img" in (cachedEntry ?? {}), false);
  });

  it("falls back from YouTube maxresdefault.jpg to hqdefault.jpg on error", async () => {
    const maxres = "https://i.ytimg.com/vi/xfn6ssOf_zU/maxresdefault.jpg";
    const hq = "https://i.ytimg.com/vi/xfn6ssOf_zU/hqdefault.jpg";

    behaviorByUrl[maxres] = { ok: false };
    behaviorByUrl[hq] = { ok: true, width: 480, height: 360 };

    const result = await preloadImages([maxres]);
    assert.equal(result.resolvedMap[maxres], hq);
    assert.equal(result.orientations[hq], false);
    assert.equal(getCachedImage(maxres)?.resolvedSrc, hq);
    assert.equal(getCachedImage(maxres)?.loaded, true);
  });

  it("falls back from YouTube maxresdefault.jpg 120x90 grey placeholder to hqdefault.jpg", async () => {
    const maxres = "https://i.ytimg.com/vi/abc123DEF45/maxresdefault.jpg";
    const hq = "https://i.ytimg.com/vi/abc123DEF45/hqdefault.jpg";

    behaviorByUrl[maxres] = { ok: true, width: 120, height: 90 };
    behaviorByUrl[hq] = { ok: true, width: 480, height: 360 };

    const entry = await preloadImage(maxres);
    assert.equal(entry.resolvedSrc, hq);
    assert.equal(entry.loaded, true);
    assert.equal(entry.isVertical, false);
  });

  it("enforces timeoutMs so a hanging image never blocks preload forever", async () => {
    behaviorByUrl["https://img.test/stuck.jpg"] = { hang: true };

    const start = Date.now();
    const entry = await preloadImage("https://img.test/stuck.jpg", 40);
    const elapsed = Date.now() - start;

    assert.equal(entry.loaded, false);
    assert.equal(entry.isVertical, false);
    assert.ok(elapsed < 500, `Expected quick timeout, got ${elapsed}ms`);
  });

  it("respects concurrency limit and supports AbortSignal cancellation", async () => {
    const urls = Array.from(
      { length: 8 },
      (_, i) => `https://img.test/photo-${i}.jpg`,
    );
    for (const u of urls) {
      behaviorByUrl[u] = { ok: true, width: 1200, height: 800, delayMs: 15 };
    }

    // Verify concurrency cap
    await preloadImages(urls, { concurrency: 2 });
    assert.ok(
      maxConcurrentRequests <= 2,
      `Expected <= 2 concurrent requests, saw ${maxConcurrentRequests}`,
    );

    // Verify AbortSignal cancels remaining queued images
    clearImagePreloaderCache();
    requestedUrls = [];
    const controller = new AbortController();
    let progressCount = 0;

    await preloadImages(urls, {
      concurrency: 1,
      signal: controller.signal,
      onProgress: () => {
        progressCount++;
        controller.abort();
      },
    });

    assert.ok(
      requestedUrls.length < urls.length,
      `Expected abort to stop queue early, loaded ${requestedUrls.length}/${urls.length}`,
    );
    assert.equal(progressCount, 1);
  });
});
