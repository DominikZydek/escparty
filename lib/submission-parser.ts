export interface ItunesTrackResult {
  artistName?: string;
  trackName?: string;
}

export interface ParsedSubmissionMeta {
  artist: string;
  songTitle: string;
}

function cleanChannelAuthor(authorName: string): string {
  return authorName
    .replace(/\s*-\s*topic$/i, "")
    .replace(/\s*vevo$/i, "")
    .replace(/\s+official$/i, "")
    .trim();
}

export function parseYouTubeMetadata(
  rawTitle: string,
  authorName?: string,
): ParsedSubmissionMeta {
  let cleanTitle = (rawTitle || "").split("|")[0];
  cleanTitle = cleanTitle.replace(/\s*[\(\[【].*?[\)\]】]\s*/g, " ");
  cleanTitle = cleanTitle.replace(
    /\b(?:official\s+(?:music\s+)?video|official\s+lyric\s+video|music\s+video|lyric\s+video|official\s+audio|live|eurovision(?:\s+\d{4})?)\b/gi,
    " ",
  );
  cleanTitle = cleanTitle.replace(/\s+/g, " ").trim();

  let guessedArtist = "";
  let guessedSong = cleanTitle;

  const dashMatch = cleanTitle.match(/\s+[-–—~]\s+/);

  if (dashMatch && dashMatch.index !== undefined) {
    const splitIndex = dashMatch.index;
    guessedArtist = cleanTitle.substring(0, splitIndex).trim();
    guessedSong = cleanTitle
      .substring(splitIndex + dashMatch[0].length)
      .trim();
  } else if (cleanTitle.includes("-")) {
    const parts = cleanTitle.split("-");
    guessedArtist = parts[0].trim();
    guessedSong = parts.slice(1).join("-").trim();
  }

  guessedArtist = guessedArtist.replace(/^["'„”«»]+|["'„”«»]+$/g, "").trim();
  guessedSong = guessedSong.replace(/^["'„”«»]+|["'„”«»]+$/g, "").trim();

  if (!guessedArtist && authorName) {
    guessedArtist = cleanChannelAuthor(authorName);
  }

  return {
    artist: guessedArtist,
    songTitle: guessedSong,
  };
}

function normalizeText(input: string): string {
  return input
    .replace(/[łŁ]/g, "l")
    .replace(/[øØ]/g, "o")
    .replace(/[æÆ]/g, "ae")
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function stripTrackDecorations(trackName: string): string {
  return trackName
    .replace(/\s*[\(\[].*?[\)\]]\s*/g, " ")
    .replace(/\s+-\s+(?:single|radio edit|eurovision.*|remaster.*)$/i, "")
    .trim();
}

function tokenize(normalized: string): string[] {
  return normalized.split(/\s+/).filter(Boolean);
}

function tokenOverlapRatio(queryTokens: string[], targetTokens: string[]): number {
  if (queryTokens.length === 0 || targetTokens.length === 0) return 0;
  let matched = 0;
  for (const qt of queryTokens) {
    const hit = targetTokens.some(
      (tt) => tt === qt || (qt.length >= 4 && tt.length >= 4 && (tt.includes(qt) || qt.includes(tt))),
    );
    if (hit) matched++;
  }
  return matched / queryTokens.length;
}

function computeFieldSimilarity(expected: string, candidate: string): number {
  const normExpected = normalizeText(expected);
  const normCandidate = normalizeText(candidate);
  if (!normExpected || !normCandidate) return 0;

  if (normExpected === normCandidate) return 1;

  if (
    normExpected.length >= 3 &&
    normCandidate.length >= 3 &&
    (normCandidate.includes(normExpected) || normExpected.includes(normCandidate))
  ) {
    return 0.9;
  }

  const expectedTokens = tokenize(normExpected);
  const candidateTokens = tokenize(normCandidate);

  const forward = tokenOverlapRatio(expectedTokens, candidateTokens);
  const backward = tokenOverlapRatio(candidateTokens, expectedTokens);

  // Use harmonic-like balance so a huge candidate string doesn't match a tiny unrelated fragment,
  // while still allowing subtitles/featuring tags.
  return Math.max(forward, Math.min(forward, backward));
}

export function findMatchingItunesResult(
  guessedArtist: string,
  guessedSong: string,
  results: ItunesTrackResult[],
): ParsedSubmissionMeta | null {
  if (!guessedSong.trim() || !Array.isArray(results) || results.length === 0) {
    return null;
  }

  let bestMatch: ParsedSubmissionMeta | null = null;
  let bestScore = -1;

  for (const item of results) {
    const candArtist = item.artistName?.trim() || "";
    const candTrack = item.trackName?.trim() || "";
    if (!candArtist || !candTrack) continue;

    const cleanCandTrack = stripTrackDecorations(candTrack);
    const trackScore = Math.max(
      computeFieldSimilarity(guessedSong, candTrack),
      computeFieldSimilarity(guessedSong, cleanCandTrack),
    );

    if (trackScore < 0.6) {
      continue;
    }

    let artistScore = 0.6;
    if (guessedArtist.trim()) {
      artistScore = Math.max(
        computeFieldSimilarity(guessedArtist, candArtist),
        computeFieldSimilarity(candArtist, guessedArtist),
      );

      if (artistScore < 0.5) {
        continue;
      }
    }

    const totalScore = trackScore * 2 + artistScore;
    if (totalScore > bestScore) {
      bestScore = totalScore;
      bestMatch = {
        artist: candArtist,
        songTitle: candTrack,
      };
    }
  }

  return bestMatch;
}
