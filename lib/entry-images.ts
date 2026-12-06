import { getYouTubeFallbackFrames } from "./youtube.ts";

export const FALLBACK_POSTCARD = "/fallback-postcard.png";

export function hasRealEntryImages(
  imageUrls: string[] | null | undefined,
): boolean {
  if (!Array.isArray(imageUrls) || imageUrls.length === 0) return false;
  return imageUrls.some(
    (url) => typeof url === "string" && url.trim().length > 0 && !url.includes("fallback-postcard.png"),
  );
}

export function resolveEntryImages(entry: {
  imageUrls?: string[] | null;
  videoUrl?: string | null;
}): string[] {
  if (hasRealEntryImages(entry.imageUrls)) {
    return entry.imageUrls!.filter(
      (url): url is string =>
        typeof url === "string" &&
        url.trim().length > 0 &&
        !url.includes("fallback-postcard.png"),
    );
  }

  const ytFrames = getYouTubeFallbackFrames(entry.videoUrl);
  if (ytFrames.length > 0) {
    return ytFrames;
  }

  return [FALLBACK_POSTCARD];
}
