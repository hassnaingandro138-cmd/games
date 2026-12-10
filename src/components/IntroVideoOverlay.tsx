import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Play, Volume2 } from 'lucide-react';

const INTRO_VIDEOS = [
  '/assets/aistudio/Supercar_accelerating_in_futuris__e10d5361__1__ad9373dc.mp4',
  '/assets/aistudio/Supercar_accelerating_in_futuris__dbfa6514_9ad21867.mp4',
] as const;

interface IntroVideoOverlayProps {
  onComplete: () => void;
}

export const IntroVideoOverlay: React.FC<IntroVideoOverlayProps> = ({
  onComplete,
}) => {
  const video1Ref = useRef<HTMLVideoElement | null>(null);
  const video2Ref = useRef<HTMLVideoElement | null>(null);
  const completedRef = useRef(false);
  const activeIndexRef = useRef<0 | 1>(0);
  const soundEnabledRef = useRef(false);

  const [activeIndex, setActiveIndex] = useState<0 | 1>(0);
  const [fadingOut, setFadingOut] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [needsSoundTap, setNeedsSoundTap] = useState(false);
  const [preloadSecond, setPreloadSecond] = useState(false);
  const [clipProgress, setClipProgress] = useState(0);

  const finishIntro = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    setFadingOut(true);
    window.setTimeout(() => {
      onComplete();
    }, 620);
  }, [onComplete]);

  const tryPlayVideo = useCallback(
    async (el: HTMLVideoElement | null, onFail?: () => void) => {
      if (!el) return;

      el.defaultMuted = false;
      el.muted = false;
      el.volume = 1;
      el.playsInline = true;

      try {
        await el.play();
        soundEnabledRef.current = true;
        setNeedsSoundTap(false);
        setAutoplayBlocked(false);
        return;
      } catch (err) {
        const name = (err as { name?: string } | null)?.name;
        if (name === 'AbortError') return;
        if (name !== 'NotAllowedError') {
          if (onFail) onFail();
          return;
        }
      }

      el.defaultMuted = true;
      el.muted = true;
      try {
        await el.play();
        soundEnabledRef.current = false;
        setNeedsSoundTap(true);
        setAutoplayBlocked(false);
      } catch (err2) {
        const name2 = (err2 as { name?: string } | null)?.name;
        if (name2 === 'NotAllowedError') {
          setAutoplayBlocked(true);
        } else if (name2 !== 'AbortError' && onFail) {
          onFail();
        }
      }
    },
    [],
  );

  const enableSound = useCallback(() => {
    const v1 = video1Ref.current;
    const v2 = video2Ref.current;
    if (v1) {
      v1.defaultMuted = false;
      v1.muted = false;
      v1.volume = 1;
    }
    if (v2) {
      v2.defaultMuted = false;
      v2.muted = false;
      v2.volume = 1;
    }
    soundEnabledRef.current = true;
    setNeedsSoundTap(false);

    const activeVideo = activeIndexRef.current === 0 ? v1 : v2;
    if (activeVideo && activeVideo.paused) {
      activeVideo
        .play()
        .then(() => setAutoplayBlocked(false))
        .catch(() => setAutoplayBlocked(true));
    }
  }, []);

  useEffect(() => {
    void tryPlayVideo(video1Ref.current);
  }, [tryPlayVideo]);

  useEffect(() => {
    if (!needsSoundTap) return;
    const onKeyDown = () => enableSound();
    window.addEventListener('keydown', onKeyDown, { once: true });
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [needsSoundTap, enableSound]);

  const advanceToVideo2 = useCallback(() => {
    if (completedRef.current || activeIndexRef.current === 1) return;
    activeIndexRef.current = 1;
    setActiveIndex(1);
    setClipProgress(50);
    const v2 = video2Ref.current;
    if (!v2 || v2.error) {
      finishIntro();
      return;
    }
    try {
      v2.currentTime = 0;
    } catch {
      // Ignore if not yet seekable
    }

    if (soundEnabledRef.current) {
      v2.defaultMuted = false;
      v2.muted = false;
      v2.volume = 1;
      v2.play().catch(() => {
        void tryPlayVideo(v2, finishIntro);
      });
    } else {
      void tryPlayVideo(v2, finishIntro);
    }
  }, [finishIntro, tryPlayVideo]);

  const handleManualPlay = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      setAutoplayBlocked(false);
      enableSound();
      const target = activeIndexRef.current === 0 ? video1Ref.current : video2Ref.current;
      if (!target) {
        finishIntro();
      }
    },
    [enableSound, finishIntro],
  );

  const handleTimeUpdate = useCallback((idx: 0 | 1, el: HTMLVideoElement) => {
    if (activeIndexRef.current !== idx || !el.duration || !Number.isFinite(el.duration)) return;
    const ratio = Math.min(1, Math.max(0, el.currentTime / el.duration));
    setClipProgress(idx === 0 ? ratio * 50 : 50 + ratio * 50);
  }, []);

  return (
    <div
      onClick={needsSoundTap ? enableSound : undefined}
      className={`fixed inset-0 z-[9999] w-screen h-screen bg-[#05070B] overflow-hidden select-none transition-opacity duration-600 ease-out ${
        fadingOut ? 'opacity-0' : 'opacity-100'
      } ${needsSoundTap ? 'cursor-pointer' : ''}`}
    >
      {/* Video 1 */}
      <video
        ref={video1Ref}
        src={INTRO_VIDEOS[0]}
        playsInline
        preload="auto"
        controls={false}
        disablePictureInPicture
        onCanPlay={() => {
          if (activeIndexRef.current === 0 && video1Ref.current?.paused && !autoplayBlocked) {
            void tryPlayVideo(video1Ref.current);
          }
        }}
        onPlay={() => setPreloadSecond(true)}
        onTimeUpdate={(e) => handleTimeUpdate(0, e.currentTarget)}
        onEnded={advanceToVideo2}
        onError={() => {
          if (activeIndexRef.current === 0) advanceToVideo2();
        }}
        className={`absolute inset-0 w-full h-full object-cover pointer-events-none transition-opacity duration-500 ${
          activeIndex === 0 ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Video 2 */}
      <video
        ref={video2Ref}
        src={INTRO_VIDEOS[1]}
        playsInline
        preload={preloadSecond ? 'auto' : 'metadata'}
        controls={false}
        disablePictureInPicture
        onCanPlay={() => {
          if (activeIndexRef.current === 1 && video2Ref.current?.paused && !autoplayBlocked) {
            void tryPlayVideo(video2Ref.current, finishIntro);
          }
        }}
        onTimeUpdate={(e) => handleTimeUpdate(1, e.currentTarget)}
        onEnded={finishIntro}
        onError={() => {
          if (activeIndexRef.current === 1) finishIntro();
        }}
        className={`absolute inset-0 w-full h-full object-cover pointer-events-none transition-opacity duration-500 ${
          activeIndex === 1 ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Measured Atmospheric Scrims */}
      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/35 pointer-events-none" />
      <div className="absolute inset-0 bg-gradient-to-r from-black/45 via-transparent to-transparent pointer-events-none" />

      {/* Luxury Opening Brand Entrance Lockup */}
      <div className="absolute bottom-8 left-6 md:bottom-10 md:left-10 z-10 pointer-events-none eh-anim-slide-up">
        <div className="text-[11px] font-medium tracking-[0.32em] text-amber-300/90 uppercase">
          Open World Motorsport Showcase
        </div>
        <div className="font-display font-bold italic text-2xl sm:text-3xl tracking-wider text-white mt-1 drop-shadow-[0_4px_20px_rgba(0,0,0,0.85)]">
          EXTREME <span className="text-amber-400">HORIZON</span>
        </div>
      </div>

      {/* Fallback Play Intro button ONLY shown if browser completely blocks autoplay */}
      {autoplayBlocked && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/60">
          <button
            onClick={handleManualPlay}
            className="eh-glass-primary flex items-center gap-3 px-8 py-4 rounded-xl text-slate-950 font-display font-bold text-sm tracking-[0.2em] uppercase active:scale-95 cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-300"
          >
            <Play className="w-4 h-4 fill-slate-950" />
            <span>Launch Cinematic Intro</span>
          </button>
        </div>
      )}

      {/* Bottom Right Audio Control (only if muted by autoplay policy) */}
      {needsSoundTap && !autoplayBlocked && (
        <div className="fixed bottom-7 right-6 md:bottom-9 md:right-10 z-20 flex items-center">
          <button
            onClick={(e) => {
              e.stopPropagation();
              enableSound();
            }}
            className="eh-glass-nav flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl text-xs font-display font-semibold tracking-[0.14em] uppercase text-white hover:text-amber-300 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
            aria-label="Enable Sound"
          >
            <Volume2 className="w-4 h-4 text-amber-400" />
            <span>Enable Audio</span>
          </button>
        </div>
      )}

      {/* Hairline Golden Showcase Progress Bar */}
      <div className="fixed inset-x-0 bottom-0 h-[3px] bg-white/10 pointer-events-none">
        <div
          className="h-full bg-gradient-to-r from-amber-500 via-amber-300 to-cyan-400 transition-[width] duration-200 ease-out"
          style={{ width: `${Math.max(2, Math.round(clipProgress))}%` }}
        />
      </div>
    </div>
  );
};
