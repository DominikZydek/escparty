const ALLOWED_YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
  "www.youtu.be",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

const YOUTUBE_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

export function extractYouTubeId(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YOUTUBE_HOSTS.has(host)) {
    return null;
  }

  let candidate: string | null = null;

  if (host === "youtu.be" || host === "www.youtu.be") {
    candidate = parsed.pathname.split("/").filter(Boolean)[0] ?? null;
  } else {
    const segments = parsed.pathname.split("/").filter(Boolean);
    if (segments[0] === "watch") {
      candidate = parsed.searchParams.get("v");
    } else if (
      segments.length >= 2 &&
      (segments[0] === "embed" ||
        segments[0] === "v" ||
        segments[0] === "shorts" ||
        segments[0] === "live")
    ) {
      candidate = segments[1];
    } else if (parsed.searchParams.has("v")) {
      candidate = parsed.searchParams.get("v");
    }
  }

  if (candidate && YOUTUBE_ID_REGEX.test(candidate)) {
    return candidate;
  }

  return null;
}

export function toYouTubeEmbedUrl(url: string | null | undefined): string | null {
  const id = extractYouTubeId(url);
  return id ? `https://www.youtube.com/embed/${id}` : null;
}

export function toYouTubeWatchUrl(url: string | null | undefined): string | null {
  const id = extractYouTubeId(url);
  return id ? `https://www.youtube.com/watch?v=${id}` : null;
}

export function getYouTubeFallbackFrames(
  url: string | null | undefined,
): string[] {
  const id = extractYouTubeId(url);
  if (!id) return [];
  return [
    `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`,
    `https://i.ytimg.com/vi/${id}/hq1.jpg`,
    `https://i.ytimg.com/vi/${id}/hq2.jpg`,
    `https://i.ytimg.com/vi/${id}/hq3.jpg`,
  ];
}

const MAXRES_URL_REGEX =
  /^https?:\/\/i\.ytimg\.com\/vi\/([A-Za-z0-9_-]{11})\/maxresdefault\.jpg(?:\?.*)?$/i;

export function getYouTubeHqFallbackUrl(url: string): string | null {
  const match = url.match(MAXRES_URL_REGEX);
  return match ? `https://i.ytimg.com/vi/${match[1]}/hqdefault.jpg` : null;
}

const LETTERBOXED_FRAME_REGEX =
  /^https?:\/\/i\.ytimg\.com\/vi\/[A-Za-z0-9_-]{11}\/(?:hqdefault|hq1|hq2|hq3|1|2|3)\.jpg(?:\?.*)?$/i;

export function isYouTubeLetterboxedFrame(
  url: string | null | undefined,
): boolean {
  if (!url) return false;
  return LETTERBOXED_FRAME_REGEX.test(url);
}
