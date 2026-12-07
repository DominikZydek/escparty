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

export type EntryImageSource = "pending" | "lastfm" | "youtube" | "missing";

const YOUTUBE_FRAME_URL_REGEX =
  /^https?:\/\/i\.ytimg\.com\/vi\/[A-Za-z0-9_-]{11}\//i;

export function isYouTubeFrameUrl(url: string): boolean {
  return YOUTUBE_FRAME_URL_REGEX.test(url);
}

export function getEntryImageStatus(entry: {
  imagesFetched?: boolean;
  imageUrls?: string[] | null;
}): { source: EntryImageSource; uniqueCount: number } {
  const realUrls = Array.isArray(entry.imageUrls)
    ? entry.imageUrls.filter(
        (url): url is string =>
          typeof url === "string" &&
          url.trim().length > 0 &&
          !url.includes("fallback-postcard.png"),
      )
    : [];

  const uniqueUrls = Array.from(new Set(realUrls));

  if (uniqueUrls.length > 0) {
    const allYouTube = uniqueUrls.every((url) => isYouTubeFrameUrl(url));
    return {
      source: allYouTube ? "youtube" : "lastfm",
      uniqueCount: uniqueUrls.length,
    };
  }

  return {
    source: entry.imagesFetched ? "missing" : "pending",
    uniqueCount: 0,
  };
}

export function needsImageSync(entry: {
  imagesFetched?: boolean;
  imageUrls?: string[] | null;
}): boolean {
  const { source } = getEntryImageStatus(entry);
  return source === "pending" || source === "missing";
}

const ARTIST_SPLIT_REGEX =
  /\s+(?:ft\.?|feat\.?|&|and|x(?!\s+(?:&|(?:ft\.?|feat\.?|and)\b)|\s*,))\s+|,\s*/i;

export function splitArtistNames(artist: string): string[] {
  return artist
    .split(ARTIST_SPLIT_REGEX)
    .map((part) => part.trim())
    .filter(Boolean);
}
