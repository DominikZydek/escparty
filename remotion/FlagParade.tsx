import React, { useEffect, useState } from "react";
import {
  AbsoluteFill,
  useCurrentFrame,
  useVideoConfig,
  Img,
  interpolate,
  Sequence,
  delayRender,
  continueRender,
  spring,
  Audio,
  staticFile,
} from "remotion";

import { getFlagColors } from "@/lib/countries";
import { isYouTubeLetterboxedFrame } from "@/lib/youtube";

const getImgStyleProps = (
  imgUrl: string,
  baseScale: number,
  baseObjectPosition: "top center" | "center",
) => {
  if (isYouTubeLetterboxedFrame(imgUrl)) {
    return {
      transform: `scale(${baseScale * 1.35})`,
      objectPosition: "center" as const,
    };
  }
  return {
    transform: `scale(${baseScale})`,
    objectPosition: baseObjectPosition,
  };
};

const FullscreenImage: React.FC<{
  src: string;
  isVertical: boolean;
  sideImg1: string;
  sideImg2: string;
}> = ({ src, isVertical, sideImg1, sideImg2 }) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const scale = interpolate(frame, [0, durationInFrames], [1, 1.05]);
  const mainStyle = getImgStyleProps(src, scale, "top center");
  const side1Style = getImgStyleProps(sideImg1, scale, "center");
  const side2Style = getImgStyleProps(sideImg2, scale, "center");

  return (
    <AbsoluteFill style={{ overflow: "hidden" }}>
      {isVertical ? (
        <>
          <AbsoluteFill style={{ width: "30%", overflow: "hidden" }}>
            <Img
              src={sideImg1}
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                ...side1Style,
              }}
            />
            <AbsoluteFill style={{ backgroundColor: "rgba(0, 0, 0, 0.65)" }} />
          </AbsoluteFill>
          <AbsoluteFill
            style={{ left: "70%", width: "30%", overflow: "hidden" }}
          >
            <Img
              src={sideImg2}
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                ...side2Style,
              }}
            />
            <AbsoluteFill style={{ backgroundColor: "rgba(0, 0, 0, 0.65)" }} />
          </AbsoluteFill>
          <AbsoluteFill
            style={{
              left: "30%",
              width: "40%",
              overflow: "hidden",
              boxShadow: "0 0 60px rgba(0,0,0,0.9)",
            }}
          >
            <Img
              src={src}
              style={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                ...mainStyle,
              }}
            />
          </AbsoluteFill>
        </>
      ) : (
        <AbsoluteFill>
          <Img
            src={src}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              ...mainStyle,
            }}
          />
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};

const CountryFlagRevealOverlay: React.FC<{
  countryCode: string;
  fadeStartFrame: number;
  fadeEndFrame: number;
}> = ({ countryCode, fadeStartFrame, fadeEndFrame }) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();

  if (frame < fadeStartFrame) {
    return null;
  }

  const fullFlagOpacity = interpolate(
    frame,
    [fadeStartFrame, fadeEndFrame],
    [0, 1],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    },
  );

  const fullFlagScale = interpolate(
    frame,
    [fadeStartFrame, Math.max(fadeStartFrame + 1, durationInFrames)],
    [1.1, 1],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    },
  );

  return (
    <AbsoluteFill
      style={{ backgroundColor: "#000", zIndex: 15, opacity: fullFlagOpacity }}
    >
      <div
        className={`fi fi-${countryCode.toLowerCase()}`}
        style={{
          width: "100%",
          height: "100%",
          backgroundSize: "cover",
          backgroundPosition: "center",
          transform: `scale(${fullFlagScale})`,
          margin: 0,
        }}
      />
    </AbsoluteFill>
  );
};

const CountryParadeTitleOverlay: React.FC<{
  country: string;
  color1: string;
  color2: string;
}> = ({ country, color1, color2 }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const textScale = spring({ frame, fps, config: { damping: 12, mass: 0.8 } });
  const textOpacity = interpolate(frame, [0, 10], [0, 1], {
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill
      style={{
        justifyContent: "flex-end",
        alignItems: "center",
        paddingBottom: "100px",
        zIndex: 10,
      }}
    >
      <h1
        style={{
          fontFamily: "Impact, sans-serif",
          fontSize: "180px",
          color: color1,
          textShadow: `15px 15px 0px ${color2}`,
          margin: 0,
          textTransform: "uppercase",
          transform: `scale(${textScale})`,
          opacity: textOpacity,
          lineHeight: 1,
          textAlign: "center",
        }}
      >
        {country}
      </h1>
    </AbsoluteFill>
  );
};

const CountryParadeScreen: React.FC<{
  country: string;
  countryCode: string;
  images: string[];
  preloadedOrientations?: Record<string, boolean>;
}> = ({ country, countryCode, images, preloadedOrientations }) => {
  const { fps, durationInFrames } = useVideoConfig();

  const [handle] = useState(() =>
    preloadedOrientations === undefined
      ? delayRender(`Ładowanie zdjęć: ${country}`)
      : null,
  );
  const [orientations, setOrientations] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (preloadedOrientations !== undefined || handle === null) {
      return;
    }
    if (!images || images.length === 0) {
      continueRender(handle);
      return;
    }
    const preloadImages = async () => {
      const newOrientations: Record<string, boolean> = {};
      const promises = images.map((src) => {
        return new Promise((resolve) => {
          const img = new Image();
          img.onload = () => {
            newOrientations[src] = img.naturalHeight > img.naturalWidth;
            resolve(true);
          };
          img.onerror = resolve;
          img.src = src;
        });
      });
      await Promise.all(promises);
      setOrientations(newOrientations);
      continueRender(handle);
    };
    preloadImages();
  }, [images, handle, preloadedOrientations]);

  const effectiveOrientations = preloadedOrientations ?? orientations;

  const [color1, color2] = getFlagColors(country);

  const flagHoldFrames = Math.min(
    Math.floor(fps * 1.5),
    Math.max(1, Math.floor(durationInFrames * 0.4)),
  );
  const fadeStartFrame = Math.max(0, durationInFrames - flagHoldFrames);
  const fadeEndFrame = Math.min(
    durationInFrames,
    fadeStartFrame + Math.max(1, Math.floor(fps * 0.3)),
  );

  const len = images && images.length > 0 ? images.length : 1;
  const imageDuration = Math.max(1, Math.floor(durationInFrames / len));
  const getCircularIndex = (i: number, length: number) =>
    ((i % length) + length) % length;

  const hasValidCountryCode = Boolean(countryCode) && countryCode !== "xx";

  return (
    <AbsoluteFill>
      {hasValidCountryCode && (
        <Audio
          src={staticFile(`sounds/country_announcements/${countryCode}.mp3`)}
        />
      )}

      <AbsoluteFill style={{ zIndex: 2 }}>
        {Array.from({ length: len }).map((_, index) => {
          const src =
            images && images.length > 0
              ? images[index]
              : "https://picsum.photos/1920/1080";
          const sideImg1 =
            images && images.length > 0
              ? images[getCircularIndex(index - 1, len)]
              : src;
          const sideImg2 =
            images && images.length > 0
              ? images[getCircularIndex(index - 2, len)]
              : src;

          const startFrame = index * imageDuration;
          const duration =
            index === len - 1 ? durationInFrames - startFrame : imageDuration;

          return (
            <Sequence
              key={`img-${index}`}
              from={startFrame}
              durationInFrames={duration}
            >
              <FullscreenImage
                src={src}
                isVertical={effectiveOrientations[src] || false}
                sideImg1={sideImg1}
                sideImg2={sideImg2}
              />
            </Sequence>
          );
        })}

        <CountryParadeTitleOverlay
          country={country}
          color1={color1}
          color2={color2}
        />
      </AbsoluteFill>

      <CountryFlagRevealOverlay
        countryCode={countryCode}
        fadeStartFrame={fadeStartFrame}
        fadeEndFrame={fadeEndFrame}
      />
    </AbsoluteFill>
  );
};

export interface FlagParadeProps {
  contestName: string;
  entries: {
    country: string;
    countryCode: string;
    images: string[];
  }[];
  preloadedOrientations?: Record<string, boolean>;
}

const PARADE_COLORS = {
  purple: "#010a40",
  pink: "#eb0273",
  cyan: "#21d9c9",
};

const ParadeTitleScreen: React.FC<{ contestName: string }> = ({
  contestName,
}) => (
  <AbsoluteFill
    style={{
      justifyContent: "center",
      alignItems: "center",
      background: `radial-gradient(circle, ${PARADE_COLORS.pink} 0%, ${PARADE_COLORS.purple} 100%)`,
    }}
  >
    <h1
      style={{
        color: "white",
        fontFamily: "Montserrat",
        fontSize: "100px",
        margin: 0,
        fontWeight: 800,
        textTransform: "uppercase",
        letterSpacing: "15px",
        textAlign: "center",
        textShadow: `0 15px 40px rgba(0,0,0,0.5)`,
      }}
    >
      {contestName}
    </h1>
  </AbsoluteFill>
);

export const FlagParade: React.FC<FlagParadeProps> = ({
  contestName,
  entries,
  preloadedOrientations,
}) => {
  const { fps, durationInFrames } = useVideoConfig();

  const introDuration = fps * 5;
  const outroDuration = fps * 5;
  const paradeDuration = Math.max(
    1,
    durationInFrames - introDuration - outroDuration,
  );

  const sortedEntries = [...entries].sort((a, b) =>
    a.country.localeCompare(b.country),
  );

  if (sortedEntries.length === 0) {
    return (
      <AbsoluteFill style={{ backgroundColor: PARADE_COLORS.purple }}>
        <Audio src={staticFile("sounds/esc_flag_parade.mp3")} />
        <ParadeTitleScreen contestName={contestName} />
      </AbsoluteFill>
    );
  }

  const framesPerCountry = Math.max(
    1,
    Math.floor(paradeDuration / sortedEntries.length),
  );

  return (
    <AbsoluteFill style={{ backgroundColor: PARADE_COLORS.purple }}>
      <Audio src={staticFile("sounds/esc_flag_parade.mp3")} />

      <Sequence from={0} durationInFrames={introDuration}>
        <ParadeTitleScreen contestName={contestName} />
      </Sequence>

      {sortedEntries.map((entry, index) => {
        const startFrame = introDuration + index * framesPerCountry;
        const duration =
          index === sortedEntries.length - 1
            ? Math.max(1, paradeDuration - index * framesPerCountry)
            : framesPerCountry;

        return (
          <Sequence
            key={`parade-${entry.countryCode}-${index}`}
            from={startFrame}
            durationInFrames={duration}
          >
            <CountryParadeScreen
              country={entry.country}
              countryCode={entry.countryCode}
              images={entry.images}
              preloadedOrientations={preloadedOrientations}
            />
          </Sequence>
        );
      })}

      <Sequence
        from={durationInFrames - outroDuration}
        durationInFrames={outroDuration}
      >
        <ParadeTitleScreen contestName={contestName} />
      </Sequence>
    </AbsoluteFill>
  );
};
