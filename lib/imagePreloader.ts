import { getYouTubeHqFallbackUrl } from "./youtube.ts";

export interface CachedImage {
  requestedSrc: string;
  resolvedSrc: string;
  isVertical: boolean;
  loaded: boolean;
}

const imageCache = new Map<string, CachedImage>();
const inFlight = new Map<string, Promise<CachedImage>>();

export function clearImagePreloaderCache(): void {
  imageCache.clear();
  inFlight.clear();
}

export function getCachedImage(url: string): CachedImage | undefined {
  return imageCache.get(url);
}

interface SingleLoadResult {
  ok: boolean;
  width: number;
  height: number;
}

function loadSingleElement(
  src: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<SingleLoadResult> {
  if (typeof Image === "undefined" || signal?.aborted) {
    return Promise.resolve({ ok: false, width: 0, height: 0 });
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";

    let settled = false;

    const cleanup = (abortNetwork: boolean) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", handleAbort);
      img.onload = null;
      img.onerror = null;
      if (abortNetwork) {
        try {
          img.src = "";
        } catch {
          // Ignore errors when clearing image source
        }
      }
    };

    const finish = (result: SingleLoadResult, abortNetwork = false) => {
      if (settled) return;
      settled = true;
      cleanup(abortNetwork);
      resolve(result);
    };

    const handleAbort = () => {
      finish({ ok: false, width: 0, height: 0 }, true);
    };

    signal?.addEventListener("abort", handleAbort, { once: true });

    const timer = setTimeout(() => {
      finish({ ok: false, width: 0, height: 0 }, true);
    }, timeoutMs);

    img.onload = () => {
      finish({
        ok: true,
        width: img.naturalWidth,
        height: img.naturalHeight,
      });
    };

    img.onerror = () => {
      finish({ ok: false, width: 0, height: 0 });
    };

    img.src = src;
  });
}

function isYouTubePlaceholder(width: number, height: number): boolean {
  return width <= 120 && height <= 90;
}

export function preloadImage(
  url: string,
  timeoutMs = 8000,
  signal?: AbortSignal,
): Promise<CachedImage> {
  const cached = imageCache.get(url);
  if (cached) {
    return Promise.resolve(cached);
  }

  if (signal?.aborted) {
    return Promise.resolve({
      requestedSrc: url,
      resolvedSrc: url,
      isVertical: false,
      loaded: false,
    });
  }

  const existing = inFlight.get(url);
  if (existing) {
    return existing;
  }

  const task = (async (): Promise<CachedImage> => {
    const primary = await loadSingleElement(url, timeoutMs, signal);
    if (signal?.aborted) {
      return {
        requestedSrc: url,
        resolvedSrc: url,
        isVertical: false,
        loaded: false,
      };
    }

    const hqFallback = getYouTubeHqFallbackUrl(url);

    let finalSrc = url;
    let finalResult = primary;

    const shouldTryHqFallback =
      hqFallback !== null &&
      (!primary.ok || isYouTubePlaceholder(primary.width, primary.height));

    if (shouldTryHqFallback && hqFallback) {
      const fallbackResult = await loadSingleElement(
        hqFallback,
        timeoutMs,
        signal,
      );
      if (signal?.aborted) {
        return {
          requestedSrc: url,
          resolvedSrc: finalSrc,
          isVertical: false,
          loaded: false,
        };
      }
      if (fallbackResult.ok) {
        finalSrc = hqFallback;
        finalResult = fallbackResult;
      } else if (!primary.ok) {
        finalSrc = hqFallback;
      }
    }

    const entry: CachedImage = {
      requestedSrc: url,
      resolvedSrc: finalSrc,
      isVertical: finalResult.ok && finalResult.height > finalResult.width,
      loaded: finalResult.ok,
    };

    imageCache.set(url, entry);
    return entry;
  })().finally(() => {
    inFlight.delete(url);
  });

  inFlight.set(url, task);
  return task;
}

export interface PreloadImagesOptions {
  concurrency?: number;
  timeoutMs?: number;
  onProgress?: (loaded: number, total: number) => void;
  signal?: AbortSignal;
}

export interface PreloadImagesResult {
  resolvedMap: Record<string, string>;
  orientations: Record<string, boolean>;
}

export const FLAG_PARADE_IMAGES_PER_COUNTRY = 4;

export async function preloadImages(
  urls: string[],
  options: PreloadImagesOptions = {},
): Promise<PreloadImagesResult> {
  const { concurrency = 6, timeoutMs = 8000, onProgress, signal } = options;

  const uniqueUrls = Array.from(new Set(urls.filter(Boolean)));
  const total = uniqueUrls.length;
  const resolvedMap: Record<string, string> = {};
  const orientations: Record<string, boolean> = {};

  if (total === 0) {
    return { resolvedMap, orientations };
  }

  let completed = 0;
  let nextIndex = 0;

  const recordResult = (entry: CachedImage) => {
    resolvedMap[entry.requestedSrc] = entry.resolvedSrc;
    orientations[entry.resolvedSrc] = entry.isVertical;
    orientations[entry.requestedSrc] = entry.isVertical;
  };

  const workerCount = Math.max(1, Math.min(concurrency, total));

  const worker = async () => {
    while (true) {
      if (signal?.aborted) return;
      const idx = nextIndex++;
      if (idx >= total) return;

      const url = uniqueUrls[idx];
      const entry = await preloadImage(url, timeoutMs, signal);
      if (signal?.aborted) return;
      recordResult(entry);
      completed++;
      onProgress?.(completed, total);
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  return { resolvedMap, orientations };
}
