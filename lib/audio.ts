let currentTheme: HTMLAudioElement | null = null;
let bgMusic: HTMLAudioElement | null = null;
let isMutedByUser = true;
let isBgActuallyPlaying = false;

type AudioListener = (isPlaying: boolean) => void;
const listeners = new Set<AudioListener>();

function notifyListeners() {
  for (const listener of listeners) {
    listener(isBgActuallyPlaying);
  }
}

export function subscribeAudioState(listener: AudioListener): () => void {
  listeners.add(listener);
  listener(isBgActuallyPlaying);
  return () => {
    listeners.delete(listener);
  };
}

const isMobileDevice = () => {
  if (typeof window === "undefined") return false;
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
    navigator.userAgent,
  );
};

export const initBackgroundMusic = (src: string, volume: number = 0.5) => {
  if (typeof window === "undefined" || isMobileDevice() || bgMusic) return;

  bgMusic = new Audio(src);
  bgMusic.loop = true;
  bgMusic.volume = volume;
};

export const playBackgroundMusic = () => {
  if (isMobileDevice() || isMutedByUser) return;

  if (bgMusic && !currentTheme) {
    bgMusic
      .play()
      .then(() => {
        isBgActuallyPlaying = true;
        notifyListeners();
      })
      .catch(() => {
        isBgActuallyPlaying = false;
        notifyListeners();
        console.warn("Audio play blocked");
      });
  }
};

export const pauseBackgroundMusic = () => {
  if (bgMusic) {
    bgMusic.pause();
  }
  if (isBgActuallyPlaying) {
    isBgActuallyPlaying = false;
    notifyListeners();
  }
};

export const toggleBackgroundMusic = (): boolean => {
  if (isMobileDevice()) return false;

  isMutedByUser = !isMutedByUser;

  if (isMutedByUser) {
    pauseBackgroundMusic();
  } else {
    playBackgroundMusic();
  }

  return !isMutedByUser;
};

export const playTheme = (
  src: string,
  loop: boolean = true,
  volume: number = 0.5,
) => {
  if (typeof window === "undefined" || isMobileDevice()) return;

  pauseBackgroundMusic();

  if (currentTheme) {
    currentTheme.pause();
    currentTheme.currentTime = 0;
  }

  currentTheme = new Audio(src);
  currentTheme.loop = loop;
  currentTheme.volume = volume;
  currentTheme.play().catch(() => {});
};

export const stopTheme = (resumeBackground: boolean = true) => {
  if (currentTheme) {
    currentTheme.pause();
    currentTheme.currentTime = 0;
    currentTheme = null;
  }

  if (resumeBackground && !isMobileDevice() && !isMutedByUser) {
    playBackgroundMusic();
  }
};