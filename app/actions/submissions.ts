"use server";

import prisma from "@/lib/prisma";
import { normalizeRoomCode, requireHost } from "@/lib/auth";
import { extractYouTubeId, toYouTubeEmbedUrl } from "@/lib/youtube";
import {
  findMatchingItunesResult,
  parseYouTubeMetadata,
} from "@/lib/submission-parser";

export async function parseSubmission(youtubeUrl: string) {
  try {
    const videoId = extractYouTubeId(youtubeUrl);
    if (!videoId) {
      return {
        error: "Please enter a valid YouTube link.",
      };
    }

    const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`;
    const ytResponse = await fetch(oembedUrl, {
      signal: AbortSignal.timeout(5000),
    });

    if (!ytResponse.ok) {
      return {
        error: "No info about the video. Make sure the link is public.",
      };
    }

    const ytData = await ytResponse.json();
    let { artist: guessedArtist, songTitle: guessedSong } =
      parseYouTubeMetadata(ytData.title || "", ytData.author_name);

    let isItunesMatch = false;
    try {
      const searchQuery = encodeURIComponent(
        `${guessedArtist} ${guessedSong}`.trim(),
      );
      const itunesUrl = `https://itunes.apple.com/search?term=${searchQuery}&country=PL&entity=song&limit=5`;
      const itunesResponse = await fetch(itunesUrl, {
        signal: AbortSignal.timeout(5000),
      });

      if (itunesResponse.ok) {
        const itunesData = await itunesResponse.json();
        const verified = findMatchingItunesResult(
          guessedArtist,
          guessedSong,
          itunesData.results ?? [],
        );
        if (verified) {
          guessedArtist = verified.artist;
          guessedSong = verified.songTitle;
          isItunesMatch = true;
        }
      }
    } catch {
      // iTunes verification is optional; fall back to parsed YouTube title.
    }

    return {
      success: true,
      data: {
        artist: guessedArtist,
        songTitle: guessedSong,
        videoUrl: canonicalUrl,
        isItunesMatch,
      },
    };
  } catch (error) {
    console.error("Parse error:", error);
    return { error: "Could not read video details. Please try again." };
  }
}

export async function submitFinalEntry(
  roomCode: string,
  country: string,
  artist: string,
  songTitle: string,
  videoUrl: string,
) {
  try {
    const code = normalizeRoomCode(roomCode);
    const trimmedCountry = country.trim();
    const trimmedArtist = artist.trim();
    const trimmedSong = songTitle.trim();

    if (!trimmedCountry || !trimmedArtist || !trimmedSong) {
      return { error: "Please fill in country, artist, and song title." };
    }

    const safeEmbedUrl = toYouTubeEmbedUrl(videoUrl);
    if (!safeEmbedUrl) {
      return { error: "Please provide a valid YouTube link." };
    }

    const room = await prisma.gameRoom.findUnique({
      where: { code },
      select: { contestId: true, status: true },
    });

    if (!room) {
      return { error: "Room does not exist." };
    }

    if (room.status !== "SUBMISSIONS_OPEN") {
      return { error: "Submissions are already closed for this room." };
    }

    await prisma.entry.create({
      data: {
        country: trimmedCountry,
        artist: trimmedArtist,
        songTitle: trimmedSong,
        videoUrl: safeEmbedUrl,
        contestId: room.contestId,
      },
    });

    return { success: true };
  } catch (error) {
    console.error("Submit error:", error);
    return { error: "Could not save entry." };
  }
}

export async function getRoomEntries(roomCode: string) {
  const code = normalizeRoomCode(roomCode);
  const room = await prisma.gameRoom.findUnique({
    where: { code },
    select: { contestId: true },
  });

  if (!room) return [];

  return await prisma.entry.findMany({
    where: { contestId: room.contestId },
    orderBy: [{ order: "asc" }, { country: "asc" }],
  });
}

export async function updateEntryImages(
  roomCode: string,
  entryId: string,
  imageUrls: string[],
) {
  const code = normalizeRoomCode(roomCode);
  const room = await requireHost(code);

  await prisma.entry.updateMany({
    where: { id: entryId, contestId: room.contestId },
    data: {
      imageUrls,
      imagesFetched: true,
    },
  });
  return { success: true };
}

export async function deleteEntry(roomCode: string, entryId: string) {
  try {
    const code = normalizeRoomCode(roomCode);
    const room = await requireHost(code);

    const deleted = await prisma.entry.deleteMany({
      where: { id: entryId, contestId: room.contestId },
    });

    if (deleted.count === 0) {
      return { error: "Entry not found." };
    }

    return { success: true };
  } catch (error) {
    console.error("Delete error:", error);
    return { error: "Failed to delete entry" };
  }
}