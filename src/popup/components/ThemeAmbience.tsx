import React from 'react';
import type { ThemeMode } from '@/popup/hooks/useTheme';
import { resolveThemeMode } from '@/popup/hooks/useTheme';

interface ThemeAmbienceProps {
  mode: ThemeMode;
}

type MediaTheme = 'sunny' | 'moonlight' | 'rainy';

const videoSources: Record<MediaTheme, string> = {
  sunny: chrome.runtime.getURL('assets/ambient/leaves.mp4'),
  moonlight: chrome.runtime.getURL('assets/ambient/月光youtube2.mp4'),
  rainy: chrome.runtime.getURL('assets/ambient/西湖下雨.mp4'),
};

const audioSources: Record<MediaTheme, string> = {
  sunny: chrome.runtime.getURL('assets/ambient/forest.mp3'),
  moonlight: chrome.runtime.getURL('assets/ambient/night_normalized.mp3'),
  rainy: chrome.runtime.getURL('assets/ambient/rain_normalized.mp3'),
};

const audioVolumes: Record<MediaTheme, number> = {
  sunny: 0.42,
  moonlight: 0.34,
  rainy: 0.46,
};

const mediaThemes: MediaTheme[] = ['sunny', 'moonlight', 'rainy'];

const resetMedia = (media: HTMLMediaElement | null) => {
  if (!media) return;
  media.pause();
  media.currentTime = 0;
};

export const ThemeAmbience: React.FC<ThemeAmbienceProps> = ({ mode }) => {
  const effectiveTheme = resolveThemeMode(mode);
  const activeMediaTheme = (mediaThemes.includes(effectiveTheme as MediaTheme)
    ? effectiveTheme
    : null) as MediaTheme | null;
  const showAtmosphereOverlay = activeMediaTheme === null;

  const videoRefs = React.useRef<Record<MediaTheme, HTMLVideoElement | null>>({
    sunny: null,
    moonlight: null,
    rainy: null,
  });
  const audioRefs = React.useRef<Record<MediaTheme, HTMLAudioElement | null>>({
    sunny: null,
    moonlight: null,
    rainy: null,
  });

  React.useEffect(() => {
    const stopInactive = () => {
      mediaThemes.forEach((theme) => {
        if (theme === activeMediaTheme) return;
        resetMedia(videoRefs.current[theme]);
        resetMedia(audioRefs.current[theme]);
      });
    };

    const syncActiveTheme = async () => {
      stopInactive();

      if (!activeMediaTheme || document.hidden) return;

      const video = videoRefs.current[activeMediaTheme];
      const audio = audioRefs.current[activeMediaTheme];

      if (video) {
        video.muted = true;
        video.loop = true;
        void video.play().catch(() => {});
      }

      if (audio) {
        audio.loop = true;
        audio.volume = audioVolumes[activeMediaTheme];
        try {
          await audio.play();
        } catch {
          // Retry on the next user gesture if autoplay is blocked.
        }
      }
    };

    void syncActiveTheme();

    const handleVisibilityChange = () => {
      if (document.hidden) {
        if (activeMediaTheme) {
          videoRefs.current[activeMediaTheme]?.pause();
          audioRefs.current[activeMediaTheme]?.pause();
        }
        return;
      }
      void syncActiveTheme();
    };

    const retryPlayback = () => {
      void syncActiveTheme();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pointerdown', retryPlayback, { passive: true });
    window.addEventListener('keydown', retryPlayback);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pointerdown', retryPlayback);
      window.removeEventListener('keydown', retryPlayback);
    };
  }, [activeMediaTheme]);

  return (
    <div className="meloo-theme-ambience" aria-hidden="true">
      <div className="meloo-theme-ambience__base" />

      <video
        ref={(node) => {
          videoRefs.current.sunny = node;
        }}
        className="meloo-theme-ambience__video meloo-theme-ambience__video--sunny"
        src={videoSources.sunny}
        playsInline
        loop
        muted
        preload="auto"
      />
      <video
        ref={(node) => {
          videoRefs.current.moonlight = node;
        }}
        className="meloo-theme-ambience__video meloo-theme-ambience__video--moonlight"
        src={videoSources.moonlight}
        playsInline
        loop
        muted
        preload="auto"
      />
      <video
        ref={(node) => {
          videoRefs.current.rainy = node;
        }}
        className="meloo-theme-ambience__video meloo-theme-ambience__video--rainy"
        src={videoSources.rainy}
        playsInline
        loop
        muted
        preload="auto"
      />

      <audio
        ref={(node) => {
          audioRefs.current.sunny = node;
        }}
        src={audioSources.sunny}
        preload="auto"
        loop
      />
      <audio
        ref={(node) => {
          audioRefs.current.moonlight = node;
        }}
        src={audioSources.moonlight}
        preload="auto"
        loop
      />
      <audio
        ref={(node) => {
          audioRefs.current.rainy = node;
        }}
        src={audioSources.rainy}
        preload="auto"
        loop
      />

      {showAtmosphereOverlay ? <div className="meloo-theme-ambience__veil" /> : null}
      {showAtmosphereOverlay ? <div className="meloo-theme-ambience__glow" /> : null}
    </div>
  );
};
