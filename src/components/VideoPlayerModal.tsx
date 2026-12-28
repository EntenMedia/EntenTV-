import {
  Bookmark,
  BookmarkCheck,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import Hls from 'hls.js';
import {useEffect, useRef, useState} from 'react';
import {formatSeconds, type Episode, type ShowItem} from '../data/program';
import {pondAudio} from '../utils/pondAudio';
import {MediaThumb} from './MediaThumb';

interface VideoPlayerModalProps {
  show: ShowItem | null;
  streamUrl?: string | null;
  streamError?: string | null;
  initialEpisodeId?: string;
  initialTimeSec?: number;
  isBookmarked: boolean;
  onToggleBookmark: (showId: string) => void;
  onProgress: (showId: string, timeSec: number, durationSec: number) => void;
  onClose: () => void;
}

const QUALITIES = ['4K UHD', '1080p HD', '720p'] as const;
type Quality = (typeof QUALITIES)[number];

export function VideoPlayerModal({
  show,
  streamUrl = null,
  streamError = null,
  initialEpisodeId,
  initialTimeSec = 0,
  isBookmarked,
  onToggleBookmark,
  onProgress,
  onClose,
}: VideoPlayerModalProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [episodeId, setEpisodeId] = useState<string>('');
  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [quality, setQuality] = useState<Quality>('1080p HD');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hlsError, setHlsError] = useState<string | null>(null);

  const activeEpisode: Episode | undefined =
    show?.episodes.find((ep) => ep.id === episodeId) ?? show?.episodes[0];
  const duration = activeEpisode?.durationSec ?? show?.durationSec ?? 1800;

  useEffect(() => {
    if (!show) return;
    const ep =
      show.episodes.find((item) => item.id === initialEpisodeId) ??
      show.episodes[0];
    setEpisodeId(ep?.id ?? '');
    setCurrentTime(Math.min(initialTimeSec, (ep?.durationSec ?? show.durationSec) - 10));
    setIsPlaying(true);
    setIsMuted(true);
  }, [show, initialEpisodeId, initialTimeSec]);

  // Real playback ticker
  useEffect(() => {
    if (!show || !isPlaying) return;
    const timer = window.setInterval(() => {
      setCurrentTime((prev) => {
        if (show.isLive) {
          return (prev + 1) % duration;
        }
        if (prev + 1 >= duration) {
          setIsPlaying(false);
          onProgress(show.id, duration, duration);
          return duration;
        }
        const next = prev + 1;
        if (next % 5 === 0) {
          onProgress(show.id, next, duration);
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [show, isPlaying, duration, onProgress]);

  // Attach hls.js for .m3u8 live streams
  useEffect(() => {
    setHlsError(null);
    const video = videoRef.current;
    if (!show || !streamUrl || !video) return;

    const isHls = streamUrl.includes('.m3u8');
    if (isHls && Hls.isSupported()) {
      const hls = new Hls({enableWorker: true, lowLatencyMode: true});
      hls.loadSource(streamUrl);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        video.play().catch(() => {});
      });
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (data.fatal) {
          setHlsError(
            `Livestream konnte nicht geladen werden (${data.details}). Manche Sender blockieren direkte Browser-Abrufe (CORS/Geo-Sperre).`
          );
          hls.destroy();
        }
      });
      return () => hls.destroy();
    } else {
      video.src = streamUrl;
      video.play().catch(() => {});
    }
  }, [show, streamUrl]);

  // Ambient Web Audio control (only for built-in EntenTV showcase playback)
  useEffect(() => {
    if (show && !streamUrl && !streamError && isPlaying && !isMuted) {
      pondAudio.start(show.audioProfile);
    } else {
      pondAudio.stop();
    }
    return () => pondAudio.stop();
  }, [show, streamUrl, streamError, isPlaying, isMuted]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!show) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        } else {
          onClose();
        }
      } else if (e.key === ' ') {
        e.preventDefault();
        setIsPlaying((prev) => !prev);
      } else if (e.key.toLowerCase() === 'm') {
        setIsMuted((prev) => !prev);
      } else if (e.key.toLowerCase() === 'f') {
        handleToggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [show, onClose]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  if (!show || !activeEpisode) return null;

  const progressRatio = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const currentEpisodeIdx = show.episodes.findIndex((ep) => ep.id === activeEpisode.id);
  const nextEpisode =
    currentEpisodeIdx >= 0 && currentEpisodeIdx < show.episodes.length - 1
      ? show.episodes[currentEpisodeIdx + 1]
      : null;

  const handleClose = () => {
    onProgress(show.id, currentTime, duration);
    pondAudio.stop();
    onClose();
  };

  const handleToggleFullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      el.requestFullscreen().catch(() => {});
    }
  };

  const handleCycleQuality = () => {
    const idx = QUALITIES.indexOf(quality);
    setQuality(QUALITIES[(idx + 1) % QUALITIES.length]);
  };

  const handleSelectEpisode = (ep: Episode) => {
    setEpisodeId(ep.id);
    setCurrentTime(0);
    setIsPlaying(true);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Wiedergabe: ${show.title}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#06080A]/92 p-4 backdrop-blur-sm sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        ref={containerRef}
        className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-[#0F1419] shadow-2xl"
      >
        {/* Top stage bar */}
        <div className="flex items-center justify-between gap-4 border-b border-white/8 px-5 py-3.5 sm:px-6">
          <div className="min-w-0">
            <p className="truncate font-display text-base font-semibold text-[#E8EDF2] sm:text-lg">
              {show.title}
            </p>
            <p className="truncate text-xs text-[#98A4B3]">
              Folge {activeEpisode.number}: {activeEpisode.title}
            </p>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Player schließen"
            className="inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-white/10 text-[#E8EDF2] transition-colors hover:bg-white/10"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Viewport stage */}
        <div className="relative aspect-video w-full overflow-hidden bg-black">
          {streamUrl && !hlsError ? (
            <video
              ref={videoRef}
              key={streamUrl}
              controls
              autoPlay
              playsInline
              className="h-full w-full bg-black object-contain"
            />
          ) : streamError || hlsError ? (
            <div className="flex h-full w-full flex-col items-center justify-center px-8 text-center">
              <p className="font-display text-xl font-semibold text-[#E8EDF2]">
                Wiedergabe nicht möglich
              </p>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#B2BCC8]">
                {hlsError || streamError}
              </p>
            </div>
          ) : (
            <>
              <div
                className={`h-full w-full ${
                  isPlaying ? 'animate-kenburns' : 'animate-kenburns animate-kenburns-paused'
                }`}
              >
                <MediaThumb
                  src={show.image}
                  alt={show.title}
                  title={show.title}
                  editorialArt={show.editorialArt}
                  className="h-full w-full"
                />
              </div>

              {/* Subtle measured scrim for controls */}
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent" />
            </>
          )}

          {/* Subtle playback state indicator when paused */}
          {!streamUrl && !streamError && !isPlaying && (
            <button
              type="button"
              onClick={() => setIsPlaying(true)}
              aria-label="Wiedergabe fortsetzen"
              className="absolute inset-0 flex cursor-pointer items-center justify-center bg-black/25 transition-colors hover:bg-black/35"
            >
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[#F2B705] text-[#0B0E11] shadow-lg">
                <Play className="ml-0.5 h-7 w-7 fill-current" />
              </span>
            </button>
          )}

          {/* Bottom player controls */}
          {!streamUrl && !streamError && (
          <div className="absolute inset-x-0 bottom-0 flex flex-col gap-3 px-4 pb-4 sm:px-6 sm:pb-5">
            {!show.isLive && (
              <div className="flex items-center gap-3">
                <span className="w-12 font-mono text-xs text-[#E8EDF2] tabular-nums">
                  {formatSeconds(currentTime)}
                </span>
                <input
                  type="range"
                  min={0}
                  max={duration}
                  value={currentTime}
                  aria-label="Wiedergabeposition"
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setCurrentTime(next);
                    onProgress(show.id, next, duration);
                  }}
                  className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-white/25 accent-[#F2B705]"
                />
                <span className="w-12 text-right font-mono text-xs text-[#98A4B3] tabular-nums">
                  {formatSeconds(duration)}
                </span>
              </div>
            )}

            {show.isLive && (
              <div className="flex items-center gap-3">
                <span className="text-xs font-medium text-[#F2B705]">
                  Live-Übertragung
                </span>
                <span aria-hidden="true" className="text-xs text-white/40">
                  ·
                </span>
                <span className="text-xs text-[#E8EDF2]">{show.location}</span>
                <div className="ml-auto h-1 w-28 overflow-hidden rounded-full bg-white/20">
                  <div
                    className="h-full bg-[#F2B705]"
                    style={{width: `${progressRatio}%`}}
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsPlaying((prev) => !prev)}
                  className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-[#F2B705] px-4 py-2 text-sm font-semibold text-[#0B0E11] whitespace-nowrap transition-colors hover:bg-[#F7C733]"
                >
                  {isPlaying ? (
                    <Pause className="h-4 w-4 fill-current" />
                  ) : (
                    <Play className="h-4 w-4 fill-current" />
                  )}
                  <span>{isPlaying ? 'Pause' : 'Abspielen'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsMuted((prev) => !prev)}
                  className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-white/12 px-3.5 py-2 text-sm font-medium text-[#E8EDF2] whitespace-nowrap transition-colors hover:bg-white/20"
                  aria-label={isMuted ? 'Gewässerton einschalten' : 'Ton ausschalten'}
                >
                  {isMuted ? (
                    <VolumeX className="h-4 w-4" />
                  ) : (
                    <Volume2 className="h-4 w-4 text-[#F2B705]" />
                  )}
                  <span className="hidden sm:inline">
                    {isMuted ? 'Ton aus' : 'Teichton an'}
                  </span>
                </button>

                {nextEpisode && (
                  <button
                    type="button"
                    onClick={() => handleSelectEpisode(nextEpisode)}
                    className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-white/10 px-3.5 py-2 text-sm font-medium text-[#E8EDF2] whitespace-nowrap transition-colors hover:bg-white/20"
                  >
                    <SkipForward className="h-4 w-4" />
                    <span className="hidden sm:inline">Nächste Folge</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCycleQuality}
                  className="min-h-10 cursor-pointer rounded-lg bg-white/10 px-3 py-2 font-mono text-xs font-medium text-[#E8EDF2] whitespace-nowrap transition-colors hover:bg-white/20"
                  aria-label="Bildqualität wechseln"
                >
                  {quality}
                </button>

                <button
                  type="button"
                  onClick={() => onToggleBookmark(show.id)}
                  className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg bg-white/10 px-3.5 py-2 text-sm font-medium text-[#E8EDF2] whitespace-nowrap transition-colors hover:bg-white/20"
                >
                  {isBookmarked ? (
                    <BookmarkCheck className="h-4 w-4 text-[#F2B705]" />
                  ) : (
                    <Bookmark className="h-4 w-4" />
                  )}
                  <span className="hidden sm:inline">
                    {isBookmarked ? 'Gemerkt' : 'Merken'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleFullscreen}
                  aria-label={isFullscreen ? 'Vollbild beenden' : 'Vollbild'}
                  className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg bg-white/10 text-[#E8EDF2] transition-colors hover:bg-white/20"
                >
                  {isFullscreen ? (
                    <Minimize2 className="h-4 w-4" />
                  ) : (
                    <Maximize2 className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>
          </div>
          )}
        </div>

        {/* Lower details & episode list */}
        <div className="overflow-y-auto px-5 py-5 sm:px-6">
          <div className="grid gap-6 md:grid-cols-[1.4fr_1fr]">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#98A4B3]">
                <span>{show.category}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{show.year}</span>
                <span aria-hidden="true">·</span>
                <span>{show.ageRating}</span>
                <span aria-hidden="true">·</span>
                <span>{show.location}</span>
              </div>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[#C9D3DE]">
                {activeEpisode.synopsis}
              </p>
              <p className="mt-3 text-xs text-[#98A4B3]">
                Regie: {show.director}
              </p>
            </div>

            {show.episodes.length > 1 && (
              <div className="border-t border-white/8 pt-4 md:border-t-0 md:border-l md:pt-0 md:pl-6">
                <p className="mb-3 text-xs font-medium text-[#98A4B3]">Folgen</p>
                <div className="flex flex-col gap-1.5">
                  {show.episodes.map((ep) => {
                    const isCurrent = ep.id === activeEpisode.id;
                    return (
                      <button
                        key={ep.id}
                        type="button"
                        onClick={() => handleSelectEpisode(ep)}
                        className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                          isCurrent
                            ? 'bg-[#F2B705]/14 text-[#F2B705]'
                            : 'text-[#E8EDF2] hover:bg-white/5'
                        }`}
                      >
                        <span className="truncate">
                          <span className="mr-2 font-mono text-xs tabular-nums opacity-75">
                            0{ep.number}.
                          </span>
                          {ep.title}
                        </span>
                        <span className="shrink-0 font-mono text-xs text-[#98A4B3] tabular-nums">
                          {ep.durationLabel}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
