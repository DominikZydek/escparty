import { getYouTubeHqFallbackUrl } from "./youtube.ts";

export interface CachedImage {
  requestedSrc: string;
  resolvedSrc: string;
  isVertical: boolean;
  loaded: boolean;
  img: HTMLImageElement | null;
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
  img: HTMLImageElement | null;
}

function loadSingleElement(
  src: string,
  timeoutMs: number,
): Promise<SingleLoadResult> {
  if (typeof Image === "undefined") {
    return Promise.resolve({ ok: false, width: 0, height: 0, img: null });
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";

    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
    };

    const finish = (result: SingleLoadResult) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const timer = setTimeout(() => {
      finish({ ok: false, width: 0, height: 0, img: null });
    }, timeoutMs);

    img.onload = async () => {
      try {
        if (typeof img.decode === "function") {
          await img.decode().catch(() => {});
        }
      } catch {
        // Ignore decode errors; natural dimensions are still valid if onload fired.
      }

      finish({
        ok: true,
        width: img.naturalWidth,
        height: img.naturalHeight,
        img,
      });
    };

    img.onerror = () => {
      finish({ ok: false, width: 0, height: 0, img: null });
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
): Promise<CachedImage> {
  const cached = imageCache.get(url);
  if (cached) {
    return Promise.resolve(cached);
  }

  const existing = inFlight.get(url);
  if (existing) {
    return existing;
  }

  const task = (async (): Promise<CachedImage> => {
    const primary = await loadSingleElement(url, timeoutMs);
    const hqFallback = getYouTubeHqFallbackUrl(url);

    let finalSrc = url;
    let finalResult = primary;

    const shouldTryHqFallback =
      hqFallback !== null &&
      (!primary.ok || isYouTubePlaceholder(primary.width, primary.height));

    if (shouldTryHqFallback && hqFallback) {
      const fallbackResult = await loadSingleElement(hqFallback, timeoutMs);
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
      img: finalResult.ok ? finalResult.img : null,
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
      const entry = await preloadImage(url, timeoutMs);
      recordResult(entry);
      completed++;
      if (!signal?.aborted) {
        onProgress?.(completed, total);
      }
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  return { resolvedMap, orientations };
}
