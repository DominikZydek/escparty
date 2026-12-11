"use client";

import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
} from "react";
import { Player } from "@remotion/player";
import YouTube from "react-youtube";
import { EurovisionPostcard } from "../remotion/EurovisionPostcard";
import { FlagParade } from "../remotion/FlagParade";
import { VoteScreen } from "../remotion/VoteScreen";
import { Entry } from "@prisma/client";
import {
  Maximize2,
  Minimize2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
} from "lucide-react";
import { playTheme, stopTheme } from "@/lib/audio";
import { getCountryCode } from "@/lib/countries";
import { extractYouTubeId, toYouTubeWatchUrl } from "@/lib/youtube";
import { FALLBACK_POSTCARD, resolveEntryImages } from "@/lib/entry-images";
import {
  FLAG_PARADE_IMAGES_PER_COUNTRY,
  getCachedImage,
  preloadImages,
} from "@/lib/imagePreloader";

interface VideoPlayerProps {
  entry?: Entry;
  isFlagParade?: boolean;
  entries?: Entry[];
  contestName?: string;
  onNext?: () => void;
  onPrev?: () => void;
}

type PlayerPhase = "parade" | "postcard" | "video" | "vote";

interface PreloadState {
  forKey: string;
  ready: boolean;
  loaded: number;
  total: number;
  resolvedMap: Record<string, string>;
  orientations: Record<string, boolean>;
}

const FPS = 30;
const POSTCARD_FRAMES = 900;
const VOTE_FRAMES = 300;
const PARADE_FRAMES = 30 * 180;

const VideoPlayer = ({
  entry,
  isFlagParade = false,
  entries = [],
  contestName = "Grand Final",
  onNext,
  onPrev,
}: VideoPlayerProps) => {
  const activeKey = isFlagParade ? "flag-parade" : (entry?.id ?? "none");
  const defaultPhase: PlayerPhase = isFlagParade ? "parade" : "postcard";

  const [phaseOverride, setPhaseOverride] = useState<{
    forKey: string;
    phase: PlayerPhase;
  } | null>(null);
  const [videoErrorKey, setVideoErrorKey] = useState<string | null>(null);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const [preloadState, setPreloadState] = useState<PreloadState | null>(null);
  const [resolvedByEntry, setResolvedByEntry] = useState<
    Record<string, Record<string, string>>
  >({});

  const containerRef = useRef<HTMLDivElement>(null);

  const phase: PlayerPhase =
    phaseOverride && phaseOverride.forKey === activeKey
      ? phaseOverride.phase
      : defaultPhase;

  const hasVideoError = videoErrorKey === activeKey;

  const setPhaseForActive = useCallback(
    (nextPhase: PlayerPhase) => {
      setPhaseOverride({ forKey: activeKey, phase: nextPhase });
    },
    [activeKey],
  );

  const rawEntryImages = useMemo(() => {
    if (!entry) return [FALLBACK_POSTCARD];
    return resolveEntryImages(entry);
  }, [entry]);

  const rawParadeEntries = useMemo(() => {
    if (!isFlagParade) return [];
    return entries.map((e) => ({
      country: e.country,
      countryCode: getCountryCode(e.country),
      images: resolveEntryImages(e).slice(0, FLAG_PARADE_IMAGES_PER_COUNTRY),
    }));
  }, [isFlagParade, entries]);

  const requiredUrls = useMemo(() => {
    if (phase === "parade") {
      return Array.from(
        new Set(rawParadeEntries.flatMap((e) => e.images).filter(Boolean)),
      );
    }
    if (phase === "postcard") {
      return Array.from(new Set(rawEntryImages.filter(Boolean)));
    }
    return [];
  }, [phase, rawParadeEntries, rawEntryImages]);

  const preloadKey = `${activeKey}:${phase}`;
  const needsPreload =
    (phase === "parade" || phase === "postcard") && requiredUrls.length > 0;

  const cachedPreloadResult = useMemo(() => {
    if (!needsPreload) return null;
    const resolvedMap: Record<string, string> = {};
    const orientations: Record<string, boolean> = {};
    for (const url of requiredUrls) {
      const hit = getCachedImage(url);
      if (!hit) return null;
      resolvedMap[hit.requestedSrc] = hit.resolvedSrc;
      orientations[hit.resolvedSrc] = hit.isVertical;
      orientations[hit.requestedSrc] = hit.isVertical;
    }
    return { resolvedMap, orientations };
  }, [needsPreload, requiredUrls]);

  const isPreloadReady =
    !needsPreload ||
    cachedPreloadResult !== null ||
    (preloadState?.forKey === preloadKey && preloadState.ready);

  const activeOrientations = useMemo(() => {
    if (cachedPreloadResult) return cachedPreloadResult.orientations;
    if (preloadState?.forKey === preloadKey) return preloadState.orientations;
    return {};
  }, [cachedPreloadResult, preloadState, preloadKey]);

  const activeResolvedMap = useMemo(() => {
    if (cachedPreloadResult) return cachedPreloadResult.resolvedMap;
    if (preloadState?.forKey === preloadKey) return preloadState.resolvedMap;
    return resolvedByEntry[activeKey] ?? {};
  }, [cachedPreloadResult, preloadState, preloadKey, resolvedByEntry, activeKey]);

  const finalImages = useMemo(
    () =>
      rawEntryImages.map(
        (url) =>
          activeResolvedMap[url] ?? getCachedImage(url)?.resolvedSrc ?? url,
      ),
    [rawEntryImages, activeResolvedMap],
  );

  const paradeEntries = useMemo(
    () =>
      rawParadeEntries.map((item) => ({
        ...item,
        images: item.images.map(
          (url) =>
            activeResolvedMap[url] ?? getCachedImage(url)?.resolvedSrc ?? url,
        ),
      })),
    [rawParadeEntries, activeResolvedMap],
  );

  useEffect(() => {
    const handleFullscreenChange = () =>
      setIsFullScreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () =>
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
  }, []);

  useEffect(() => {
    if (!needsPreload || cachedPreloadResult !== null) {
      return;
    }

    let cancelled = false;
    let rafId: number | null = null;
    let pendingLoaded = 0;
    let pendingTotal = requiredUrls.length;
    const controller = new AbortController();
    const total = requiredUrls.length;

    const flushProgress = () => {
      rafId = null;
      if (cancelled) return;
      const loadedSnapshot = pendingLoaded;
      const totalSnapshot = pendingTotal;
      setPreloadState((prev) => {
        if (prev?.forKey === preloadKey && prev.ready) return prev;
        return {
          forKey: preloadKey,
          ready: false,
          loaded: loadedSnapshot,
          total: totalSnapshot,
          resolvedMap: prev?.forKey === preloadKey ? prev.resolvedMap : {},
          orientations: prev?.forKey === preloadKey ? prev.orientations : {},
        };
      });
    };

    preloadImages(requiredUrls, {
      concurrency: 6,
      signal: controller.signal,
      onProgress: (loaded, totalCount) => {
        if (cancelled) return;
        pendingLoaded = loaded;
        pendingTotal = totalCount;
        if (rafId === null) {
          rafId = requestAnimationFrame(flushProgress);
        }
      },
    }).then(({ resolvedMap, orientations }) => {
      if (cancelled) return;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      setResolvedByEntry((prev) => ({ ...prev, [activeKey]: resolvedMap }));
      setPreloadState((prev) => {
        if (prev?.forKey === preloadKey && prev.ready) {
          return { ...prev, resolvedMap, orientations };
        }
        return {
          forKey: preloadKey,
          ready: true,
          loaded: total,
          total,
          resolvedMap,
          orientations,
        };
      });
    });

    return () => {
      cancelled = true;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
      controller.abort();
    };
  }, [needsPreload, cachedPreloadResult, preloadKey, activeKey, requiredUrls]);

  useEffect(() => {
    if (phase === "postcard" && isPreloadReady) {
      const timer = setTimeout(
        () => {
          setPhaseForActive("video");
        },
        (POSTCARD_FRAMES / FPS) * 1000,
      );
      return () => clearTimeout(timer);
    }
  }, [phase, activeKey, isPreloadReady, setPhaseForActive]);

  useEffect(() => {
    if (phase === "postcard" && isPreloadReady) {
      playTheme("/sounds/esc_postcard.mp3", false, 0.6);
    } else {
      stopTheme(false);
    }
    return () => stopTheme(false);
  }, [phase, activeKey, isPreloadReady]);

  const toggleFullScreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement && containerRef.current) {
        await containerRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch (err) {
      console.error("Full screen error:", err);
    }
  }, []);

  const videoId = entry?.videoUrl ? extractYouTubeId(entry.videoUrl) : null;
  const watchUrl = entry?.videoUrl ? toYouTubeWatchUrl(entry.videoUrl) : null;

  const progressLoaded =
    preloadState?.forKey === preloadKey ? preloadState.loaded : 0;
  const progressTotal =
    preloadState?.forKey === preloadKey
      ? preloadState.total
      : requiredUrls.length;
  const progressPercent =
    progressTotal > 0 ? Math.min(100, (progressLoaded / progressTotal) * 100) : 0;

  const controlButtonClass =
    "bg-black/50 hover:bg-black/80 p-3 rounded-full text-white/70 hover:text-white transition-all backdrop-blur-md border border-white/10 flex items-center justify-center";

  return (
    <div
      ref={containerRef}
      className="w-full aspect-video bg-black rounded-2xl overflow-hidden shadow-2xl relative group"
    >
      <div className="absolute top-4 right-4 z-110 flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity duration-300">
        {onPrev && (
          <button
            onClick={onPrev}
            className={controlButtonClass}
            title="Previous"
          >
            <ChevronLeft size={24} />
          </button>
        )}
        {onNext && (
          <button onClick={onNext} className={controlButtonClass} title="Next">
            <ChevronRight size={24} />
          </button>
        )}
        <div className="w-px h-8 bg-white/20 mx-1"></div>
        <button
          onClick={toggleFullScreen}
          className={controlButtonClass}
          title="Full screen"
        >
          {isFullScreen ? <Minimize2 size={24} /> : <Maximize2 size={24} />}
        </button>
      </div>

      <div className="w-full h-full flex items-center justify-center">
        {(phase === "parade" || phase === "postcard") && !isPreloadReady && (
          <div className="flex flex-col items-center justify-center gap-4 text-center px-6 max-w-sm w-full">
            <div className="w-12 h-12 border-4 border-white/15 border-t-pink-500 rounded-full animate-spin" />
            <div className="space-y-1">
              <p className="text-lg font-bold tracking-wide text-white">
                {phase === "parade"
                  ? "Loading Flag Parade..."
                  : "Loading Postcard..."}
              </p>
              <p className="text-xs font-mono text-white/50">
                Preloading visuals ({progressLoaded}/{progressTotal})
              </p>
            </div>
            <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
              <div
                className="h-full bg-linear-to-r from-pink-500 to-cyan-400 transition-all duration-200"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
            <button
              onClick={() =>
                setPreloadState({
                  forKey: preloadKey,
                  ready: true,
                  loaded: progressLoaded,
                  total: progressTotal,
                  resolvedMap:
                    preloadState?.forKey === preloadKey
                      ? preloadState.resolvedMap
                      : {},
                  orientations:
                    preloadState?.forKey === preloadKey
                      ? preloadState.orientations
                      : {},
                })
              }
              className="mt-2 px-4 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white/70 hover:text-white transition-colors"
            >
              Play anyway
            </button>
          </div>
        )}

        {phase === "parade" && isPreloadReady && (
          <Player
            key="flag-parade-player"
            component={FlagParade}
            inputProps={{
              contestName,
              entries: paradeEntries,
              preloadedOrientations: activeOrientations,
            }}
            durationInFrames={PARADE_FRAMES}
            compositionWidth={1920}
            compositionHeight={1080}
            fps={FPS}
            autoPlay
            style={{ width: "100%", height: "100%" }}
          />
        )}

        {phase === "postcard" && isPreloadReady && entry && (
          <>
            <Player
              key={`postcard-${entry.id}`}
              component={EurovisionPostcard}
              inputProps={{
                artistName: entry.artist,
                songTitle: entry.songTitle,
                country: entry.country,
                images: finalImages,
                preloadedOrientations: activeOrientations,
              }}
              durationInFrames={POSTCARD_FRAMES}
              compositionWidth={1920}
              compositionHeight={1080}
              fps={FPS}
              autoPlay
              style={{ width: "100%", height: "100%" }}
            />
            <button
              onClick={() => setPhaseForActive("video")}
              className="absolute bottom-6 right-6 z-110 bg-white/10 hover:bg-white/20 px-6 py-3 rounded-xl text-sm font-bold text-white transition-all backdrop-blur-md border border-white/20 opacity-0 group-hover:opacity-100"
            >
              Skip Postcard
            </button>
          </>
        )}

        {phase === "video" && videoId && !hasVideoError && (
          <YouTube
            key={`yt-${entry?.id}-${videoId}`}
            videoId={videoId}
            opts={{
              width: "100%",
              height: "100%",
              playerVars: {
                autoplay: 1,
                rel: 0,
                modestbranding: 1,
              },
            }}
            onEnd={() => setPhaseForActive("vote")}
            onError={() => setVideoErrorKey(activeKey)}
            className="w-full h-full"
            iframeClassName="w-full h-full border-none"
          />
        )}

        {phase === "video" && (!videoId || hasVideoError) && (
          <div className="flex flex-col items-center justify-center text-center p-8 gap-4 max-w-md">
            <p className="text-xl font-bold text-pink-400">
              Video unavailable for embedded playback
            </p>
            <p className="text-sm text-white/60">
              The uploader may have disabled embedding or the YouTube link is
              invalid.
            </p>
            <div className="flex flex-wrap gap-3 justify-center mt-2">
              {watchUrl && (
                <a
                  href={watchUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-sm transition-colors"
                >
                  <ExternalLink size={16} /> Open on YouTube
                </a>
              )}
              <button
                onClick={() => setPhaseForActive("vote")}
                className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-sm transition-colors"
              >
                Show Vote Card
              </button>
              {onNext && (
                <button
                  onClick={onNext}
                  className="px-5 py-2.5 rounded-xl bg-pink-600 hover:bg-pink-500 text-white font-bold text-sm transition-colors"
                >
                  Next Entry
                </button>
              )}
            </div>
          </div>
        )}

        {phase === "vote" && entry && (
          <Player
            key={`vote-${entry.id}`}
            component={VoteScreen}
            inputProps={{
              country: entry.country,
              image: finalImages[0],
            }}
            durationInFrames={VOTE_FRAMES}
            compositionWidth={1920}
            compositionHeight={1080}
            fps={FPS}
            autoPlay
            style={{ width: "100%", height: "100%" }}
          />
        )}
      </div>
    </div>
  );
};

export default VideoPlayer;
