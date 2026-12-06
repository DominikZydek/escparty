"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/Button";
import { openLobby } from "@/app/actions/room";
import {
  getRoomEntries,
  updateEntryImages,
  deleteEntry,
} from "@/app/actions/submissions";
import {
  Copy,
  Check,
  Lock,
  Users,
  Image as ImageIcon,
  RefreshCw,
  Music,
  Trash2,
  AlertTriangle,
  Youtube,
} from "lucide-react";
import { Entry } from "@prisma/client";
import { getCountryCode } from "@/lib/countries";
import { MIN_SUBMISSIONS } from "@/lib/scoring";
import { getEntryImageStatus, needsImageSync } from "@/lib/entry-images";
import { getYouTubeFallbackFrames } from "@/lib/youtube";

interface Props {
  roomCode: string;
  hostPin: string;
  contestName: string;
}

function interleaveArrays(arrays: string[][]): string[] {
  const result: string[] = [];
  const maxLength = Math.max(0, ...arrays.map((arr) => arr.length));
  for (let i = 0; i < maxLength; i++) {
    for (const arr of arrays) {
      if (arr[i]) result.push(arr[i]);
    }
  }
  return result;
}

function fillToTarget(images: string[], target: number): string[] {
  if (images.length === 0) return [];
  const result: string[] = [];
  while (result.length < target) {
    result.push(...images);
  }
  return result.slice(0, target);
}

export default function HostSubmissionsDashboard({
  roomCode,
  hostPin,
  contestName,
}: Props) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const [submitLink, setSubmitLink] = useState("");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isFillingYt, setIsFillingYt] = useState(false);
  const [syncProgress, setSyncProgress] = useState("");
  const [syncNotice, setSyncNotice] = useState<{
    tone: "success" | "warning" | "info";
    text: string;
  } | null>(null);
  const [isOpeningLobby, setIsOpeningLobby] = useState(false);
  const [extensionInstalled, setExtensionInstalled] = useState<boolean | null>(
    null,
  );
  const [error, setError] = useState("");

  const isSyncingRef = useRef(false);

  const fetchEntries = useCallback(async () => {
    if (isSyncingRef.current) return;
    try {
      const data = await getRoomEntries(roomCode);
      if (!isSyncingRef.current) {
        setEntries(data);
      }
    } catch (err) {
      console.error("Failed to fetch entries:", err);
    }
  }, [roomCode]);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      setSubmitLink(`${window.location.origin}/submit/${roomCode}`);
    });
    void fetchEntries();

    const interval = setInterval(() => {
      void fetchEntries();
    }, 10000);

    return () => {
      cancelAnimationFrame(id);
      clearInterval(interval);
    };
  }, [roomCode, fetchEntries]);

  useEffect(() => {
    let resolved = false;
    const onPong = (event: MessageEvent) => {
      if (event.source === window && event.data?.type === "CHECK_EXTENSION_PONG") {
        resolved = true;
        setExtensionInstalled(true);
      }
    };
    window.addEventListener("message", onPong);
    window.postMessage({ type: "CHECK_EXTENSION_PING" }, "*");

    const timer = setTimeout(() => {
      if (!resolved) setExtensionInstalled(false);
    }, 1500);

    return () => {
      clearTimeout(timer);
      window.removeEventListener("message", onPong);
    };
  }, []);

  const copyToClipboard = () => {
    if (!submitLink) return;
    navigator.clipboard.writeText(submitLink).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleOpenLobby = async () => {
    if (
      isOpeningLobby ||
      isSyncing ||
      isFillingYt ||
      entries.length < MIN_SUBMISSIONS
    ) {
      return;
    }
    if (
      !confirm(
        "Are you sure? This will close submissions and open the room for players to join the party!",
      )
    ) {
      return;
    }

    setIsOpeningLobby(true);
    setError("");
    try {
      const result = await openLobby(roomCode);
      if (result?.error) {
        setError(result.error);
        setIsOpeningLobby(false);
        return;
      }
      router.refresh();
    } catch (err) {
      console.error("Failed to open lobby:", err);
      setError("Failed to open lobby. Please try again.");
      setIsOpeningLobby(false);
    }
  };

  const handleDeleteEntry = async (entryId: string) => {
    if (!confirm("Are you sure you want to delete this submission?")) return;
    setError("");
    const result = await deleteEntry(roomCode, entryId);
    if (result.success) {
      setEntries((prev) => prev.filter((e) => e.id !== entryId));
    } else {
      setError(result.error ?? "Failed to delete entry.");
    }
  };

  const fetchImagesFromExtension = (artist: string): Promise<string[]> => {
    return new Promise((resolve) => {
      const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

      const cleanup = () => {
        window.removeEventListener("message", listener);
        clearTimeout(timeoutId);
      };

      const listener = (event: MessageEvent) => {
        if (event.source !== window || !event.data) return;

        if (
          event.data.type === "FETCH_LASTFM_IMAGES_RESULT" &&
          (event.data.requestId === requestId ||
            (!event.data.requestId && event.data.artist === artist))
        ) {
          cleanup();
          resolve(
            event.data.images && event.data.images.length > 0
              ? event.data.images
              : ["/fallback-postcard.png"],
          );
        }
      };

      const timeoutId = setTimeout(() => {
        cleanup();
        resolve(["/fallback-postcard.png"]);
      }, 10000);

      window.addEventListener("message", listener);
      window.postMessage(
        { type: "FETCH_LASTFM_IMAGES", artist, requestId },
        "*",
      );
    });
  };

  const processArtistImages = async (artist: string): Promise<string[]> => {
    const TARGET_COUNT = 15;
    const uniqueImages: string[] = [];

    const addUniqueImages = (newImages: string[]) => {
      for (const img of newImages) {
        if (
          !img.includes("fallback-postcard.png") &&
          !uniqueImages.includes(img)
        ) {
          uniqueImages.push(img);
          if (uniqueImages.length >= TARGET_COUNT) break;
        }
      }
    };

    const initialImages = await fetchImagesFromExtension(artist);
    addUniqueImages(initialImages);

    if (uniqueImages.length >= TARGET_COUNT) {
      return uniqueImages.slice(0, TARGET_COUNT);
    }

    const splitRegex = /\s+(?:ft\.|feat\.|feat|&|x|and)\s+|,\s*/i;

    if (splitRegex.test(artist)) {
      const individualArtists = artist
        .split(splitRegex)
        .map((a) => a.trim())
        .filter(Boolean);

      if (individualArtists.length > 1) {
        const results = await Promise.all(
          individualArtists.map((a) => fetchImagesFromExtension(a)),
        );
        const validResults = results.map((arr) =>
          arr.filter((img) => !img.includes("fallback-postcard.png")),
        );
        const interleaved = interleaveArrays(validResults);

        addUniqueImages(interleaved);
      }
    }

    if (uniqueImages.length === 0) {
      return Array(TARGET_COUNT).fill("/fallback-postcard.png");
    }

    return fillToTarget(uniqueImages, TARGET_COUNT);
  };

  const syncableEntries = entries.filter((e) => needsImageSync(e));
  const ytFillableEntries = syncableEntries.filter(
    (e) => getYouTubeFallbackFrames(e.videoUrl).length > 0,
  );

  let lastfmCount = 0;
  let youtubeCount = 0;
  let missingCount = 0;
  let pendingCount = 0;

  for (const entry of entries) {
    const { source } = getEntryImageStatus(entry);
    if (source === "lastfm") lastfmCount++;
    else if (source === "youtube") youtubeCount++;
    else if (source === "missing") missingCount++;
    else pendingCount++;
  }

  const syncCount = syncableEntries.length;
  const ytFillCount = ytFillableEntries.length;

  const handleSyncImages = async () => {
    if (isSyncing || isFillingYt || syncableEntries.length === 0) return;
    if (extensionInstalled === false) {
      setError(
        "escparty Chrome extension not detected. Install and enable the extension to sync Last.fm images, or use YT Frames as fallback.",
      );
      return;
    }

    setError("");
    setSyncNotice(null);
    setIsSyncing(true);
    isSyncingRef.current = true;

    let fetchedLastFmCount = 0;
    let stillMissingCount = 0;

    try {
      for (let idx = 0; idx < syncableEntries.length; idx++) {
        const entry = syncableEntries[idx];
        setSyncProgress(
          `Syncing Last.fm (${idx + 1}/${syncableEntries.length}): ${entry.country}...`,
        );

        const finalImages = await processArtistImages(entry.artist);
        await updateEntryImages(roomCode, entry.id, finalImages);
        setEntries((prev) =>
          prev.map((e) =>
            e.id === entry.id
              ? { ...e, imagesFetched: true, imageUrls: finalImages }
              : e,
          ),
        );

        const resultStatus = getEntryImageStatus({
          imagesFetched: true,
          imageUrls: finalImages,
        });
        if (resultStatus.source === "lastfm") {
          fetchedLastFmCount++;
        } else {
          stillMissingCount++;
        }

        await new Promise((res) => setTimeout(res, 1000));
      }

      if (stillMissingCount === 0) {
        setSyncNotice({
          tone: "success",
          text: `Synced ${fetchedLastFmCount} ${fetchedLastFmCount === 1 ? "entry" : "entries"} with Last.fm photos. All entries are ready!`,
        });
      } else {
        setSyncNotice({
          tone: "warning",
          text: `Fetched Last.fm photos for ${fetchedLastFmCount}/${syncableEntries.length} entries. ${stillMissingCount} still missing — retry Sync Missing or use YT Frames.`,
        });
      }
    } catch (err) {
      console.error("Failed to sync images:", err);
      setError("Some postcard images failed to sync.");
    } finally {
      setSyncProgress("");
      isSyncingRef.current = false;
      setIsSyncing(false);
    }
  };

  const handleFillYoutubeFrames = async () => {
    if (isSyncing || isFillingYt || ytFillableEntries.length === 0) return;

    const pendingInFill = ytFillableEntries.filter(
      (e) => getEntryImageStatus(e).source === "pending",
    ).length;

    const countLabel = `${ytFillableEntries.length} missing ${ytFillableEntries.length === 1 ? "entry" : "entries"}`;
    const confirmMsg =
      pendingInFill > 0
        ? `${pendingInFill} ${pendingInFill === 1 ? "entry hasn't" : "entries haven't"} been synced with Last.fm yet. Fill all ${countLabel} with YouTube video frames?`
        : `Fill ${countLabel} with YouTube video frames?`;

    if (!confirm(confirmMsg)) return;

    setError("");
    setSyncNotice(null);
    setIsFillingYt(true);
    isSyncingRef.current = true;

    let filledCount = 0;

    try {
      for (let idx = 0; idx < ytFillableEntries.length; idx++) {
        const entry = ytFillableEntries[idx];
        const ytFrames = getYouTubeFallbackFrames(entry.videoUrl);
        if (ytFrames.length === 0) continue;

        setSyncProgress(
          `Filling YT Frames (${idx + 1}/${ytFillableEntries.length}): ${entry.country}...`,
        );

        await updateEntryImages(roomCode, entry.id, ytFrames);
        setEntries((prev) =>
          prev.map((e) =>
            e.id === entry.id
              ? { ...e, imagesFetched: true, imageUrls: ytFrames }
              : e,
          ),
        );
        filledCount++;
      }

      setSyncNotice({
        tone: "info",
        text: `Filled ${filledCount} ${filledCount === 1 ? "entry" : "entries"} with YouTube video frames.`,
      });
    } catch (err) {
      console.error("Failed to fill YouTube frames:", err);
      setError("Failed to save YouTube video frames.");
    } finally {
      setSyncProgress("");
      isSyncingRef.current = false;
      setIsFillingYt(false);
    }
  };

  const hasEnoughEntries = entries.length >= MIN_SUBMISSIONS;

  return (
    <div className="min-h-screen w-full flex flex-col p-6 text-white overflow-hidden bg-black/50">
      <h1 className="text-3xl lg:text-4xl font-bold text-center mb-8 drop-shadow-lg shrink-0">
        Dashboard: <span className="text-pink-500">{contestName}</span>
      </h1>

      {error && (
        <div className="max-w-6xl mx-auto w-full mb-6 bg-red-950/60 border border-red-500/40 text-red-200 px-4 py-3 rounded-xl text-sm font-semibold text-center">
          {error}
        </div>
      )}

      <div className="max-w-6xl mx-auto w-full grid grid-cols-1 lg:grid-cols-2 gap-6 flex-1">
        <div className="bg-black/80 border border-white/20 p-8 rounded-3xl backdrop-blur-md flex flex-col shadow-2xl relative overflow-hidden">
          <div className="absolute inset-0 bg-linear-to-br from-cyan-500/5 to-transparent pointer-events-none" />

          <h2 className="text-xl font-bold mb-6 flex items-center gap-2 border-b border-white/10 pb-4 relative z-10">
            <Users className="text-cyan-400" /> Invite Friends
          </h2>

          <p className="text-white/60 mb-2 text-sm relative z-10">
            Send this link to your friends so they can submit their songs:
          </p>
          <div className="flex items-center gap-2 mb-8 bg-white/5 p-2 rounded-xl border border-white/10 relative z-10">
            <input
              type="text"
              readOnly
              value={submitLink}
              className="bg-transparent text-white/90 font-mono text-sm w-full outline-none px-2 selection:bg-pink-500/50"
            />
            <button
              onClick={copyToClipboard}
              className="bg-white/10 hover:bg-white/20 p-3 rounded-lg transition-colors text-white"
              title="Copy to clipboard"
            >
              {copied ? (
                <Check size={20} className="text-cyan-400" />
              ) : (
                <Copy size={20} />
              )}
            </button>
          </div>

          <h2 className="text-xl font-bold mb-4 mt-auto flex items-center gap-2 border-b border-white/10 pb-4 relative z-10">
            <Lock className="text-pink-500" /> Host Credentials
          </h2>
          <p className="text-white/60 mb-4 text-sm leading-relaxed relative z-10">
            Save these details! You will need them to return to this dashboard
            later.
          </p>

          <div className="flex gap-4 relative z-10">
            <div className="flex-1 bg-white/5 border border-white/10 rounded-xl p-4 flex flex-col items-center justify-center">
              <span className="text-white/50 text-xs uppercase tracking-widest mb-1">
                Room Code
              </span>
              <span className="font-mono text-2xl font-black text-cyan-400">
                {roomCode}
              </span>
            </div>
            <div className="flex-1 bg-white/5 border border-white/10 rounded-xl p-4 flex flex-col items-center justify-center">
              <span className="text-white/50 text-xs uppercase tracking-widest mb-1">
                Host PIN
              </span>
              <span className="font-mono text-2xl font-black text-pink-500">
                {hostPin}
              </span>
            </div>
          </div>
        </div>

        <div className="bg-black/80 border border-white/20 p-8 rounded-3xl backdrop-blur-md flex flex-col shadow-2xl relative overflow-hidden h-150 lg:h-auto">
          <div className="absolute inset-0 bg-linear-to-br from-pink-500/5 to-transparent pointer-events-none" />

          <div className="flex flex-wrap justify-between items-center gap-3 mb-4 border-b border-white/10 pb-4 relative z-10">
            <div>
              <h2 className="text-xl font-bold flex items-center gap-2">
                Submissions ({entries.length})
              </h2>
              {extensionInstalled === false && (
                <p className="text-xs text-yellow-400/80 mt-1">
                  Chrome extension not detected
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={handleSyncImages}
                disabled={isSyncing || isFillingYt || syncCount === 0}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition-all ${
                  syncCount > 0 && !isFillingYt
                    ? "bg-pink-600 hover:bg-pink-500 text-white shadow-[0_0_15px_rgba(235,2,115,0.4)]"
                    : "bg-white/5 text-white/30 cursor-not-allowed"
                }`}
              >
                <RefreshCw
                  size={15}
                  className={isSyncing ? "animate-spin" : ""}
                />
                {isSyncing
                  ? "Syncing..."
                  : syncCount > 0
                    ? `Sync Missing (${syncCount})`
                    : "All Synced"}
              </button>

              {ytFillCount > 0 && (
                <button
                  onClick={handleFillYoutubeFrames}
                  disabled={isSyncing || isFillingYt || ytFillCount === 0}
                  title="Fallback: fill missing entries with YouTube video frames"
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold uppercase tracking-wider border transition-all ${
                    !isSyncing && !isFillingYt
                      ? "bg-red-600/20 hover:bg-red-600/40 text-red-300 border-red-500/40"
                      : "bg-white/5 text-white/30 border-white/10 cursor-not-allowed"
                  }`}
                >
                  <Youtube size={15} />
                  {isFillingYt ? "Filling..." : `YT Frames (${ytFillCount})`}
                </button>
              )}
            </div>
          </div>

          {entries.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono mb-4 px-1 relative z-10">
              <span className="text-pink-400">Last.fm: {lastfmCount}</span>
              {youtubeCount > 0 && (
                <span className="text-red-400">YT: {youtubeCount}</span>
              )}
              {missingCount > 0 && (
                <span className="text-yellow-400">Missing: {missingCount}</span>
              )}
              {pendingCount > 0 && (
                <span className="text-white/50">Pending: {pendingCount}</span>
              )}
            </div>
          )}

          {syncProgress && (
            <div className="mb-4 px-4 py-2.5 rounded-xl bg-pink-950/40 border border-pink-500/30 text-pink-200 text-xs font-mono flex items-center gap-2 relative z-10">
              <RefreshCw size={14} className="animate-spin shrink-0" />
              <span className="truncate">{syncProgress}</span>
            </div>
          )}

          {!syncProgress && syncNotice && (
            <div
              className={`mb-4 px-4 py-2.5 rounded-xl border text-xs font-semibold relative z-10 ${
                syncNotice.tone === "success"
                  ? "bg-emerald-950/50 border-emerald-500/40 text-emerald-200"
                  : syncNotice.tone === "warning"
                    ? "bg-yellow-950/50 border-yellow-500/40 text-yellow-200"
                    : "bg-red-950/40 border-red-500/30 text-red-200"
              }`}
            >
              {syncNotice.text}
            </div>
          )}

          <div className="flex-1 overflow-y-auto pr-2 space-y-3 relative z-10 custom-scrollbar mb-6">
            {entries.length === 0 ? (
              <div className="h-full flex items-center justify-center flex-col text-center opacity-50">
                <Music size={40} className="mb-4" />
                <p className="italic font-light mb-2">Waiting for entries...</p>
                <p className="text-xs">
                  Once your friends submit their songs, they will appear here.
                </p>
              </div>
            ) : (
              entries.map((entry) => {
                const { source, uniqueCount } = getEntryImageStatus(entry);

                return (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between bg-white/5 p-4 rounded-xl border border-white/10 hover:bg-white/10 transition-colors group"
                  >
                    <div className="flex items-center gap-4 overflow-hidden">
                      <span
                        className={`fi fi-${getCountryCode(entry.country).toLowerCase()} text-2xl shrink-0 rounded-sm shadow-sm`}
                      ></span>
                      <div className="flex flex-col truncate">
                        <span className="font-bold text-white truncate">
                          {entry.country}
                        </span>
                        <span className="text-xs text-white/60 truncate">
                          {entry.artist} - {entry.songTitle}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0 ml-4 bg-black/50 px-3 py-2 rounded-lg border border-white/5">
                      <div
                        className="flex flex-col items-center justify-center"
                        title="YouTube Link"
                      >
                        <span className="text-[10px] text-white/40 font-mono uppercase mb-0.5">
                          Video
                        </span>
                        <Check size={16} className="text-cyan-400" />
                      </div>

                      <div className="w-px h-6 bg-white/10"></div>

                      <div
                        className="flex flex-col items-center justify-center min-w-16"
                        title={
                          source === "lastfm"
                            ? `Last.fm photos (${uniqueCount} unique)`
                            : source === "youtube"
                              ? `YouTube video frames (${uniqueCount})`
                              : source === "missing"
                                ? "Last.fm returned no images"
                                : "Not synced yet"
                        }
                      >
                        <span className="text-[10px] text-white/40 font-mono uppercase mb-0.5">
                          Images
                        </span>
                        {source === "lastfm" && (
                          <span className="flex items-center gap-1 text-[11px] font-bold text-pink-400">
                            <Check size={13} /> Last.fm ({uniqueCount})
                          </span>
                        )}
                        {source === "youtube" && (
                          <span className="flex items-center gap-1 text-[11px] font-bold text-red-400">
                            <Youtube size={13} /> YT ({uniqueCount})
                          </span>
                        )}
                        {source === "missing" && (
                          <span className="flex items-center gap-1 text-[11px] font-bold text-yellow-400">
                            <AlertTriangle size={13} /> Missing
                          </span>
                        )}
                        {source === "pending" && (
                          <span className="flex items-center gap-1 text-[11px] font-bold text-white/40">
                            <ImageIcon size={13} /> Pending
                          </span>
                        )}
                      </div>

                      <div className="w-px h-6 bg-white/10 mx-1"></div>

                      <button
                        onClick={() => handleDeleteEntry(entry.id)}
                        className="text-white/30 hover:text-red-500 transition-colors p-1"
                        title="Delete Entry"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="mt-auto pt-4 border-t border-white/10 relative z-10 shrink-0 space-y-2">
            {!hasEnoughEntries && (
              <p className="text-xs text-center text-yellow-400/90 font-mono">
                Minimum {MIN_SUBMISSIONS} entries required to open lobby (
                {entries.length}/{MIN_SUBMISSIONS})
              </p>
            )}
            <Button
              onClick={handleOpenLobby}
              disabled={
                isSyncing || isFillingYt || isOpeningLobby || !hasEnoughEntries
              }
              className="w-full"
            >
              {isOpeningLobby
                ? "Opening Lobby..."
                : "Close Submissions & Open Lobby"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
