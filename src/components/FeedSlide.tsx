import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from 'react';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Film,
  Image as ImageIcon,
  Layers,
  Pause,
  Play,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { MediaItem, MediaMeta, VideoFitMode } from '../types/cinema';
import { formatDuration } from '../services/mediaScanner';
import {
  acquireMediaUrl,
  isImageDecoded,
  markImageDecoded,
  releaseMediaUrl,
  warmImageUrl,
} from '../services/mediaUrlCache';

export interface FeedSlideHandle {
  togglePlay: () => void;
  seekBy: (deltaSec: number) => void;
  stepSlide: (delta: -1 | 1) => void;
  resetZoom: () => void;
}

interface FeedSlideProps {
  item: MediaItem;
  meta?: MediaMeta;
  slot: -1 | 0 | 1;
  isActive: boolean;
  isPausedExternally: boolean;
  muted: boolean;
  fitMode: VideoFitMode;
  playbackRate: number;
  autoAdvance: boolean;
  pureMode: boolean;
  isFeedDraggingRef?: MutableRefObject<boolean>;
  lastFeedDragEndRef?: MutableRefObject<number>;
  onAutoMuted: () => void;
  onUnmuteRequest: () => void;
  onEnded: () => void;
  onDurationResolved?: (id: string, duration: number) => void;
  onZoomChange?: (zoomed: boolean) => void;
}

const PHOTO_SLIDESHOW_MS = 5200;
const ALBUM_SLIDE_MS = 3500;
const GESTURE_DEADZONE_PX = 8;
const HORIZONTAL_LOCK_RATIO = 1.45;
const EDGE_HORIZONTAL_LOCK_RATIO = 2.0;

interface AlbumGestureState {
  startX: number;
  startY: number;
  lockOffsetX: number;
  axis: 'pending' | 'x' | 'y';
  samples: Array<{ x: number; t: number }>;
}

export const FeedSlide = memo(
  forwardRef<FeedSlideHandle, FeedSlideProps>(function FeedSlide(
    {
      item,
      slot,
      isActive,
      isPausedExternally,
      muted,
      fitMode,
      playbackRate,
      autoAdvance,
      pureMode,
      isFeedDraggingRef,
      lastFeedDragEndRef,
      onAutoMuted,
      onUnmuteRequest,
      onEnded,
      onDurationResolved,
      onZoomChange,
    },
    ref,
  ) {
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const albumTrackRef = useRef<HTMLDivElement | null>(null);
    const albumStripRef = useRef<HTMLDivElement | null>(null);
    const activeAlbumBarRef = useRef<HTMLSpanElement | null>(null);
    const photoProgressBarRef = useRef<HTMLDivElement | null>(null);

    const lastSwipeEndRef = useRef<number>(0);
    const albumElapsedRef = useRef<number>(0);
    const isAlbumDraggingRef = useRef<boolean>(false);
    const albumDragXRef = useRef<number>(0);
    const albumRafIdRef = useRef<number | null>(null);
    const albumTouchRef = useRef<AlbumGestureState | null>(null);

    // Keep callback refs stable so media/rAF effects never restart due to callback identity changes
    const onAutoMutedRef = useRef(onAutoMuted);
    const onEndedRef = useRef(onEnded);
    const onDurationResolvedRef = useRef(onDurationResolved);
    useEffect(() => {
      onAutoMutedRef.current = onAutoMuted;
      onEndedRef.current = onEnded;
      onDurationResolvedRef.current = onDurationResolved;
    }, [onAutoMuted, onEnded, onDurationResolved]);

    const albumSlides = useMemo(
      () => (item.kind === 'album' && item.slides?.length ? item.slides : []),
      [item.kind, item.slides],
    );
    const isAlbum = albumSlides.length > 0;

    const [mediaState, setMediaState] = useState<{
      id: string;
      url: string | null;
      error: string | null;
    } | null>(null);
    const [decodeError, setDecodeError] = useState<string | null>(null);
    const [isPlaying, setIsPlaying] = useState(false);
    const [isBuffering, setIsBuffering] = useState(false);
    const [currentTime, setCurrentTime] = useState(0);
    const [duration, setDuration] = useState(item.duration || 0);
    const [isScrubbing, setIsScrubbing] = useState(false);
    const [showAutoMutedTip, setShowAutoMutedTip] = useState(false);
    const [tapFeedback, setTapFeedback] = useState<'play' | 'pause' | null>(null);
    const [photoZoomed, setPhotoZoomed] = useState(false);
    // Pinch / double-tap zoom (images, albums, videos; incl. pure mode)
    const [zoom, setZoom] = useState<{ scale: number; x: number; y: number }>({
      scale: 1,
      x: 0,
      y: 0,
    });
    const zoomRef = useRef(zoom);
    zoomRef.current = zoom;
    const stageRef = useRef<HTMLDivElement | null>(null);
    const pinchRef = useRef<{
      mode: 'pinch' | 'pan';
      startDist: number;
      startScale: number;
      startX: number;
      startY: number;
      lastMidX: number;
      lastMidY: number;
      moved: boolean;
    } | null>(null);
    const tapRef = useRef<{ t: number; x: number; y: number } | null>(null);
    const touchStartRef = useRef<{ t: number; x: number; y: number } | null>(null);
    const suppressClickRef = useRef(0);
    const [fullImageLoaded, setFullImageLoaded] = useState<boolean>(() =>
      isImageDecoded(item.staticUrl),
    );
    const [loadedSlideUrls, setLoadedSlideUrls] = useState<Record<string, true>>(
      () => ({}),
    );

    // Album horizontal-swipe & auto-play state (drag offset itself is ref-driven for 60fps!)
    const [slideIndex, setSlideIndex] = useState(0);
    const [albumPaused, setAlbumPaused] = useState(false);

    const safeSlideIndex = isAlbum
      ? Math.max(0, Math.min(albumSlides.length - 1, slideIndex))
      : 0;
    const activeAlbumSlide = isAlbum ? albumSlides[safeSlideIndex] : null;

    const clampZoom = useCallback(
      (scale: number, x: number, y: number) => {
        const el = stageRef.current;
        const w = el?.clientWidth || window.innerWidth;
        const h = el?.clientHeight || window.innerHeight;
        const maxX = Math.max(0, ((scale - 1) * w) / 2);
        const maxY = Math.max(0, ((scale - 1) * h) / 2);
        return {
          scale,
          x: Math.max(-maxX, Math.min(maxX, x)),
          y: Math.max(-maxY, Math.min(maxY, y)),
        };
      },
      [],
    );
    const resetZoom = useCallback(() => {
      pinchRef.current = null;
      setZoom({ scale: 1, x: 0, y: 0 });
      setPhotoZoomed(false);
    }, []);
    useEffect(() => {
      resetZoom();
    }, [item.id, safeSlideIndex, isActive, resetZoom]);

    const mediaUrl =
      item.staticUrl ?? (mediaState?.id === item.id ? mediaState.url : null);
    const loadError =
      decodeError || (mediaState?.id === item.id ? mediaState.error : null);
    const effectiveZoomed = isActive && (photoZoomed || zoom.scale > 1.01);
    const effectiveAutoMutedTip = isActive && showAutoMutedTip;

    // Report zoomed state up (parent auto-enters pure mode while zoomed > 1x,
    // exits on return to 1x). Only notify on boolean flips, and clear on unmount.
    const onZoomChangeRef = useRef(onZoomChange);
    onZoomChangeRef.current = onZoomChange;
    const reportedZoomedRef = useRef(false);
    useEffect(() => {
      if (reportedZoomedRef.current !== effectiveZoomed) {
        reportedZoomedRef.current = effectiveZoomed;
        onZoomChangeRef.current?.(effectiveZoomed);
      }
    }, [effectiveZoomed]);
    useEffect(
      () => () => {
        if (reportedZoomedRef.current) {
          reportedZoomedRef.current = false;
          onZoomChangeRef.current?.(false);
        }
      },
      [],
    );

    // Acquire and release Object URL lazily for local FS/IDB items
    useEffect(() => {
      if (item.staticUrl || isAlbum) return;
      let cancelled = false;

      acquireMediaUrl(item)
        .then((url) => {
          if (!cancelled) {
            setMediaState({ id: item.id, url, error: null });
          }
        })
        .catch(() => {
          if (!cancelled) {
            setMediaState({
              id: item.id,
              url: null,
              error:
                item.source === 'hosted'
                  ? '无法加载该线上媒体，请检查网络后重试'
                  : '无法读取该本地文件，可能已被移动或权限失效',
            });
          }
        });

      return () => {
        cancelled = true;
        releaseMediaUrl(item.id);
      };
    }, [item, isAlbum]);

    // Proactively decode adjacent slides inside active album
    useEffect(() => {
      if (!isAlbum || !isActive) return;
      const next1 = albumSlides[safeSlideIndex + 1];
      const next2 = albumSlides[safeSlideIndex + 2];
      if (next1) {
        if (next1.thumbUrl) warmImageUrl(next1.thumbUrl);
        warmImageUrl(next1.url);
      }
      if (next2?.thumbUrl) {
        warmImageUrl(next2.thumbUrl);
      }
    }, [isAlbum, isActive, albumSlides, safeSlideIndex]);

    // Sync mute and playbackRate independently so changing them never restarts attemptPlay()
    useEffect(() => {
      const video = videoRef.current;
      if (!video || item.kind !== 'video') return;
      video.playbackRate = playbackRate;
      video.muted = muted;
    }, [item.kind, muted, playbackRate]);

    // Sync video play/pause strictly with active / locked / modal state
    useEffect(() => {
      const video = videoRef.current;
      if (!video || item.kind !== 'video' || !mediaUrl) return;

      if (!isActive || isPausedExternally) {
        if (!video.paused) {
          video.pause();
        }
        return;
      }

      video.playbackRate = playbackRate;
      video.muted = muted;

      let cancelled = false;
      const attemptPlay = async () => {
        try {
          await video.play();
          if (!cancelled) {
            setIsPlaying(true);
            setShowAutoMutedTip(false);
          }
        } catch (err) {
          if (cancelled) return;
          const isNotAllowed =
            err instanceof DOMException && err.name === 'NotAllowedError';
          if (isNotAllowed && !video.muted) {
            video.muted = true;
            onAutoMutedRef.current();
            try {
              await video.play();
              if (!cancelled) {
                setIsPlaying(true);
                setShowAutoMutedTip(true);
              }
            } catch {
              if (!cancelled) setIsPlaying(false);
            }
          } else {
            setIsPlaying(false);
          }
        }
      };

      void attemptPlay();
      return () => {
        cancelled = true;
      };
      // Intentionally omit muted/playbackRate (handled in separate effect above)
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isActive, isPausedExternally, mediaUrl, item.kind]);

    // Position album strip smoothly whenever safeSlideIndex changes (zero React drag state)
    const prevSlideIndexRef = useRef(safeSlideIndex);
    useLayoutEffect(() => {
      const strip = albumStripRef.current;
      if (!strip) return;
      const changed = prevSlideIndexRef.current !== safeSlideIndex;
      prevSlideIndexRef.current = safeSlideIndex;
      if (!isAlbumDraggingRef.current) {
        strip.style.transition = changed
          ? 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)'
          : 'none';
        strip.style.transform = `translate3d(${-safeSlideIndex * 100}%, 0, 0)`;
      }
      if (activeAlbumBarRef.current) {
        const pct = Math.min(1, albumElapsedRef.current / ALBUM_SLIDE_MS);
        activeAlbumBarRef.current.style.transform = `scaleX(${pct})`;
      }
    }, [safeSlideIndex, isActive]);

    // Cleanup pending album drag rAF on unmount
    useEffect(() => {
      return () => {
        if (albumRafIdRef.current !== null) {
          cancelAnimationFrame(albumRafIdRef.current);
          albumRafIdRef.current = null;
        }
      };
    }, []);

    // Album auto-playing horizontal slideshow (direct DOM scaleX update -> ZERO 60fps React re-renders!)
    useEffect(() => {
      if (
        !isAlbum ||
        !isActive ||
        isPausedExternally ||
        albumPaused ||
        zoom.scale > 1.01 ||
        albumSlides.length <= 1
      ) {
        return;
      }

      let lastTs = performance.now();
      let rafId = 0;

      const tick = (now: number) => {
        // Pause progression cleanly during vertical feed swipe or horizontal album drag
        if (isFeedDraggingRef?.current || isAlbumDraggingRef.current) {
          lastTs = now;
          rafId = requestAnimationFrame(tick);
          return;
        }

        const dt = Math.max(0, Math.min(250, now - lastTs));
        lastTs = now;
        albumElapsedRef.current += dt;
        const pct = Math.min(1, albumElapsedRef.current / ALBUM_SLIDE_MS);
        if (activeAlbumBarRef.current) {
          activeAlbumBarRef.current.style.transform = `scaleX(${pct})`;
        }

        if (pct >= 1) {
          albumElapsedRef.current = 0;
          if (activeAlbumBarRef.current) {
            activeAlbumBarRef.current.style.transform = 'scaleX(0)';
          }
          if (safeSlideIndex >= albumSlides.length - 1) {
            if (autoAdvance) {
              onEndedRef.current();
              return;
            }
            setSlideIndex(0);
          } else {
            setSlideIndex((prev) => Math.min(albumSlides.length - 1, prev + 1));
          }
          return;
        }

        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(rafId);
    }, [
      isAlbum,
      isActive,
      isPausedExternally,
      albumPaused,
      zoom.scale,
      albumSlides.length,
      safeSlideIndex,
      autoAdvance,
      isFeedDraggingRef,
    ]);

    // Single-photo auto-advance timer (direct DOM scaleX update -> ZERO 60fps React re-renders!)
    useEffect(() => {
      if (
        item.kind !== 'image' ||
        !isActive ||
        isPausedExternally ||
        !autoAdvance ||
        effectiveZoomed ||
        !mediaUrl
      ) {
        if (photoProgressBarRef.current) {
          photoProgressBarRef.current.style.transform = 'scaleX(0)';
        }
        return;
      }

      let elapsed = 0;
      let lastTs = performance.now();
      let rafId = 0;

      const tick = (now: number) => {
        if (isFeedDraggingRef?.current) {
          lastTs = now;
          rafId = requestAnimationFrame(tick);
          return;
        }
        const dt = Math.max(0, Math.min(250, now - lastTs));
        lastTs = now;
        elapsed += dt;
        const pct = Math.min(1, elapsed / PHOTO_SLIDESHOW_MS);
        if (photoProgressBarRef.current) {
          photoProgressBarRef.current.style.transform = `scaleX(${pct})`;
        }
        if (pct >= 1) {
          onEndedRef.current();
          return;
        }
        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(rafId);
    }, [
      item.kind,
      isActive,
      isPausedExternally,
      autoAdvance,
      effectiveZoomed,
      mediaUrl,
      isFeedDraggingRef,
    ]);

    const flashFeedback = useCallback((kind: 'play' | 'pause') => {
      setTapFeedback(kind);
      window.setTimeout(() => {
        setTapFeedback((curr) => (curr === kind ? null : curr));
      }, 480);
    }, []);

    const goToSlide = useCallback(
      (targetIdx: number) => {
        if (!isAlbum) return;
        const clamped = Math.max(0, Math.min(albumSlides.length - 1, targetIdx));
        albumElapsedRef.current = 0;
        if (activeAlbumBarRef.current) {
          activeAlbumBarRef.current.style.transform = 'scaleX(0)';
        }
        setSlideIndex(clamped);
      },
      [isAlbum, albumSlides.length],
    );

    const stepSlide = useCallback(
      (delta: -1 | 1) => {
        if (!isAlbum || albumSlides.length <= 1) return;
        const next = safeSlideIndex + delta;
        if (next < 0 || next >= albumSlides.length) return;
        albumElapsedRef.current = 0;
        if (activeAlbumBarRef.current) {
          activeAlbumBarRef.current.style.transform = 'scaleX(0)';
        }
        setSlideIndex(next);
      },
      [isAlbum, albumSlides.length, safeSlideIndex],
    );

    const togglePlay = useCallback(() => {
      if (isAlbum) {
        setAlbumPaused((prev) => {
          const nextPaused = !prev;
          flashFeedback(nextPaused ? 'pause' : 'play');
          return nextPaused;
        });
        return;
      }
      const video = videoRef.current;
      if (!video || item.kind !== 'video') return;
      if (video.paused) {
        video
          .play()
          .then(() => {
            setIsPlaying(true);
            flashFeedback('play');
          })
          .catch(() => {
            setIsPlaying(false);
          });
      } else {
        video.pause();
        setIsPlaying(false);
        flashFeedback('pause');
      }
    }, [isAlbum, item.kind, flashFeedback]);

    const seekBy = useCallback(
      (deltaSec: number) => {
        const video = videoRef.current;
        if (!video || item.kind !== 'video') return;
        const maxDur = Number.isFinite(video.duration) ? video.duration : duration;
        const next = Math.max(
          0,
          Math.min(maxDur || 0, video.currentTime + deltaSec),
        );
        video.currentTime = next;
        setCurrentTime(next);
      },
      [item.kind, duration],
    );

    useImperativeHandle(
      ref,
      () => ({
        togglePlay,
        seekBy,
        stepSlide,
        resetZoom,
      }),
      [togglePlay, seekBy, stepSlide, resetZoom],
    );

    const paintAlbumDrag = useCallback(() => {
      albumRafIdRef.current = null;
      const strip = albumStripRef.current;
      if (!strip) return;
      strip.style.transition = 'none';
      strip.style.transform = `translate3d(calc(${-safeSlideIndex * 100}% + ${albumDragXRef.current}px), 0, 0)`;
    }, [safeSlideIndex]);

    const scheduleAlbumDragPaint = useCallback(() => {
      if (albumRafIdRef.current !== null) return;
      albumRafIdRef.current = requestAnimationFrame(paintAlbumDrag);
    }, [paintAlbumDrag]);

    // Horizontal swipe handlers for album slides:
    // Shared 8px radial deadzone + 1.45x horizontal bias so natural diagonal UP thumb arcs
    // ALWAYS yield cleanly to vertical DouyinFeed navigation.
    const handleAlbumTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
      if (
        !isAlbum ||
        !isActive ||
        isPausedExternally ||
        isFeedDraggingRef?.current ||
        albumSlides.length <= 1 ||
        e.touches.length !== 1
      ) {
        return;
      }
      const t = e.touches[0];
      albumTouchRef.current = {
        startX: t.clientX,
        startY: t.clientY,
        lockOffsetX: 0,
        axis: 'pending',
        samples: [{ x: 0, t: performance.now() }],
      };
    };

    const handleAlbumTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
      const g = albumTouchRef.current;
      if (!g || e.touches.length !== 1) return;
      if (isFeedDraggingRef?.current) {
        g.axis = 'y';
        return;
      }

      const dx = e.touches[0].clientX - g.startX;
      const dy = e.touches[0].clientY - g.startY;

      if (g.axis === 'pending') {
        if (Math.hypot(dx, dy) < GESTURE_DEADZONE_PX) return;
        const pushingPastEdge =
          (safeSlideIndex === 0 && dx > 0) ||
          (safeSlideIndex === albumSlides.length - 1 && dx < 0);
        const ratio = pushingPastEdge
          ? EDGE_HORIZONTAL_LOCK_RATIO
          : HORIZONTAL_LOCK_RATIO;

        if (Math.abs(dx) > Math.abs(dy) * ratio) {
          g.axis = 'x';
          g.lockOffsetX = dx;
          isAlbumDraggingRef.current = true;
        } else {
          g.axis = 'y';
          return;
        }
      }

      if (g.axis === 'x') {
        e.stopPropagation();
        const rawDx = dx - g.lockOffsetX;
        const atStart = safeSlideIndex === 0 && rawDx > 0;
        const atEnd = safeSlideIndex === albumSlides.length - 1 && rawDx < 0;
        const damped = atStart || atEnd ? rawDx * 0.28 : rawDx;
        albumDragXRef.current = damped;
        const now = performance.now();
        g.samples.push({ x: damped, t: now });
        while (g.samples.length > 2 && now - g.samples[0].t > 110) {
          g.samples.shift();
        }
        scheduleAlbumDragPaint();
      }
    };

    const finishAlbumTouch = (
      e: React.TouchEvent<HTMLDivElement>,
      cancelled: boolean,
    ) => {
      const g = albumTouchRef.current;
      albumTouchRef.current = null;

      if (albumRafIdRef.current !== null) {
        cancelAnimationFrame(albumRafIdRef.current);
        albumRafIdRef.current = null;
      }

      if (!g || g.axis !== 'x') {
        isAlbumDraggingRef.current = false;
        albumDragXRef.current = 0;
        return;
      }

      // Let touchend/touchcancel bubble so parent DouyinFeed clears its pending gesture ref cleanly.
      void e;
      isAlbumDraggingRef.current = false;
      lastSwipeEndRef.current = Date.now();

      const currentX = albumDragXRef.current;
      albumDragXRef.current = 0;

      const strip = albumStripRef.current;
      if (cancelled) {
        if (strip) {
          strip.style.transition =
            'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)';
          strip.style.transform = `translate3d(${-safeSlideIndex * 100}%, 0, 0)`;
        }
        return;
      }

      const last = g.samples[g.samples.length - 1];
      const first = g.samples[0];
      const dt = Math.max(1, last.t - first.t);
      const velocity =
        performance.now() - last.t > 100 ? 0 : (last.x - first.x) / dt;

      const width = albumTrackRef.current?.clientWidth || window.innerWidth;
      const threshold = Math.min(90, width * 0.16);

      if (
        (currentX < -threshold || (currentX < -24 && velocity < -0.32)) &&
        safeSlideIndex < albumSlides.length - 1
      ) {
        albumElapsedRef.current = 0;
        setSlideIndex(safeSlideIndex + 1);
      } else if (
        (currentX > threshold || (currentX > 24 && velocity > 0.32)) &&
        safeSlideIndex > 0
      ) {
        albumElapsedRef.current = 0;
        setSlideIndex(safeSlideIndex - 1);
      } else if (strip) {
        strip.style.transition =
          'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)';
        strip.style.transform = `translate3d(${-safeSlideIndex * 100}%, 0, 0)`;
      }
    };


    // --- Pinch zoom / pan / double-tap (capture phase: wins over feed & album swipes) ---
    const zoomTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
      if (!isActive) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, input, [role="tab"]')) return;
      if (e.touches.length === 2) {
        // no stopPropagation: parent feed must cancel its pending vertical drag
        const [a, b] = [e.touches[0], e.touches[1]];
        pinchRef.current = {
          mode: 'pinch',
          startDist: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
          startScale: zoomRef.current.scale,
          startX: zoomRef.current.x,
          startY: zoomRef.current.y,
          lastMidX: (a.clientX + b.clientX) / 2,
          lastMidY: (a.clientY + b.clientY) / 2,
          moved: true,
        };
        albumTouchRef.current = null;
        isAlbumDraggingRef.current = false;
        suppressClickRef.current = Date.now();
      } else if (e.touches.length === 1) {
        const t = e.touches[0];
        touchStartRef.current = { t: Date.now(), x: t.clientX, y: t.clientY };
        if (zoomRef.current.scale > 1.01) {
          e.stopPropagation();
          pinchRef.current = {
            mode: 'pan',
            startDist: 1,
            startScale: zoomRef.current.scale,
            startX: zoomRef.current.x,
            startY: zoomRef.current.y,
            lastMidX: t.clientX,
            lastMidY: t.clientY,
            moved: false,
          };
        }
      }
    };
    const zoomTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
      const g = pinchRef.current;
      if (!g || !isActive) return;
      if (g.mode === 'pinch' && e.touches.length === 2) {
        e.stopPropagation();
        const [a, b] = [e.touches[0], e.touches[1]];
        const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
        const midX = (a.clientX + b.clientX) / 2;
        const midY = (a.clientY + b.clientY) / 2;
        const scale = Math.max(1, Math.min(4, g.startScale * (dist / g.startDist)));
        const cur = zoomRef.current;
        setZoom(clampZoom(scale, cur.x + (midX - g.lastMidX), cur.y + (midY - g.lastMidY)));
        g.lastMidX = midX;
        g.lastMidY = midY;
        suppressClickRef.current = Date.now();
      } else if (g.mode === 'pan' && e.touches.length === 1) {
        e.stopPropagation();
        const t = e.touches[0];
        const dx = t.clientX - g.lastMidX;
        const dy = t.clientY - g.lastMidY;
        if (Math.abs(t.clientX - (touchStartRef.current?.x ?? t.clientX)) > 6 ||
            Math.abs(t.clientY - (touchStartRef.current?.y ?? t.clientY)) > 6) {
          g.moved = true;
          suppressClickRef.current = Date.now();
        }
        const cur = zoomRef.current;
        setZoom(clampZoom(cur.scale, cur.x + dx, cur.y + dy));
        g.lastMidX = t.clientX;
        g.lastMidY = t.clientY;
      }
    };
    const zoomTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
      if (!isActive) return;
      const g = pinchRef.current;
      if (g?.mode === 'pinch') {
        e.stopPropagation();
        suppressClickRef.current = Date.now();
        if (zoomRef.current.scale < 1.08) {
          resetZoom();
        } else if (e.touches.length === 1) {
          const t = e.touches[0];
          pinchRef.current = { ...g, mode: 'pan', lastMidX: t.clientX, lastMidY: t.clientY, moved: true };
          touchStartRef.current = { t: Date.now(), x: t.clientX, y: t.clientY };
          return;
        }
        pinchRef.current = null;
        return;
      }
      if (g?.mode === 'pan') {
        e.stopPropagation();
        pinchRef.current = null;
        if (g.moved) suppressClickRef.current = Date.now();
      }
      // Double-tap detection (tap = short, near-stationary single touch)
      const start = touchStartRef.current;
      touchStartRef.current = null;
      if (e.touches.length !== 0 || !start) return;
      const t = e.changedTouches[0];
      if (!t) return;
      const isTap = Date.now() - start.t < 300 &&
        Math.hypot(t.clientX - start.x, t.clientY - start.y) < 12;
      if (!isTap) { tapRef.current = null; return; }
      const prev = tapRef.current;
      if (prev && Date.now() - prev.t < 320 &&
          Math.hypot(t.clientX - prev.x, t.clientY - prev.y) < 48) {
        tapRef.current = null;
        suppressClickRef.current = Date.now();
        if (item.kind === 'video' || isAlbum) togglePlay();
        if (zoomRef.current.scale > 1.01) {
          resetZoom();
        } else {
          const el = stageRef.current;
          const rect = el?.getBoundingClientRect();
          const cx = rect ? t.clientX - rect.left - rect.width / 2 : 0;
          const cy = rect ? t.clientY - rect.top - rect.height / 2 : 0;
          setZoom(clampZoom(2, -cx, -cy));
        }
      } else {
        tapRef.current = { t: Date.now(), x: t.clientX, y: t.clientY };
      }
    };
    const zoomWheel = (e: React.WheelEvent<HTMLDivElement>) => {
      if (!isActive || !(e.ctrlKey || e.metaKey)) return;
      e.stopPropagation();
      const cur = zoomRef.current;
      const scale = Math.max(1, Math.min(4, cur.scale * Math.exp(-e.deltaY * 0.002)));
      setZoom(scale < 1.05 ? { scale: 1, x: 0, y: 0 } : clampZoom(scale, cur.x, cur.y));
    };

    const handleStageClick = () => {
      const now = Date.now();
      if (now - suppressClickRef.current < 350) return;
      if (now - lastSwipeEndRef.current < 260) return;
      if (lastFeedDragEndRef && now - lastFeedDragEndRef.current < 260) return;

      // Single click/tap toggles video or album playback immediately
      if (item.kind === 'video' || isAlbum) {
        togglePlay();
      }
    };

    const progressPercent =
      duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

    // Prefer lightweight pre-decoded thumbnail for ambient backdrop, rendered on active slide only
    // to eliminate 64px blur GPU overdraw across 3 translating slides during vertical swipes.
    const ambientBackdropUrl = isActive
      ? isAlbum
        ? activeAlbumSlide?.thumbUrl || null
        : item.kind === 'image'
          ? item.thumbUrl || null
          : null
      : null;

    const showSingleImageThumb =
      !fullImageLoaded && Boolean(item.thumbUrl) && item.thumbUrl !== mediaUrl;

    return (
      <div
        ref={stageRef}
        className="relative flex h-full w-full touch-none items-center justify-center overflow-hidden bg-[#050508] select-none"
        onClick={handleStageClick}
        onTouchStartCapture={zoomTouchStart}
        onTouchMoveCapture={zoomTouchMove}
        onTouchEndCapture={zoomTouchEnd}
        onTouchCancelCapture={zoomTouchEnd}
        onWheelCapture={zoomWheel}
      >
        {/* Lightweight ambient blurred backdrop on active slide only */}
        {ambientBackdropUrl && fitMode === 'contain' && (
          <img
            src={ambientBackdropUrl}
            alt=""
            aria-hidden="true"
            decoding="async"
            className="pointer-events-none absolute inset-0 h-full w-full scale-105 object-cover opacity-20 blur-xl"
          />
        )}

        {/* Loading state (non-album) */}
        {!isAlbum && !mediaUrl && !loadError && (
          <div className="flex flex-col items-center gap-3 text-zinc-400">
            <div className="h-9 w-9 animate-spin rounded-full border-2 border-white/15 border-t-rose-500" />
            <span className="text-xs">
              {item.source === 'hosted'
                ? '正在加载媒体...'
                : '正在加载本地媒体...'}
            </span>
          </div>
        )}

        {/* Error state */}
        {!isAlbum && loadError && (
          <div className="mx-6 flex max-w-sm flex-col items-center rounded-2xl border border-white/10 bg-zinc-950/90 p-6 text-center backdrop-blur-md">
            <AlertCircle className="h-9 w-9 text-rose-400" />
            <p className="mt-3 text-sm font-medium text-white">{loadError}</p>
            <p className="mt-1.5 break-all text-xs text-zinc-400">
              {item.relativePath}
            </p>
            <p className="mt-3 text-[11px] text-zinc-500">
              提示：浏览器原生支持 MP4 (H.264/HEVC)、WebM 及常见图片格式；部分特殊编码 MKV/MOV 可能需要转码。
            </p>
          </div>
        )}

        <div
          className="absolute inset-0 z-10 will-change-transform"
          style={{
            transform: `translate3d(${zoom.x}px, ${zoom.y}px, 0) scale(${zoom.scale})`,
            transition: pinchRef.current ? 'none' : 'transform 220ms ease-out',
          }}
        >
        {/* VIDEO RENDERER: slot === 1 (next slide) preloads frames ahead of UP swipe */}
        {mediaUrl && !loadError && item.kind === 'video' && (
          <video
            ref={videoRef}
            src={mediaUrl}
            poster={item.thumbUrl}
            playsInline
            loop={!autoAdvance}
            muted={muted}
            preload={isActive || slot === 1 ? 'auto' : 'metadata'}
            onLoadedMetadata={(e) => {
              const dur = e.currentTarget.duration;
              if (Number.isFinite(dur) && dur > 0) {
                setDuration(dur);
                onDurationResolvedRef.current?.(item.id, dur);
              }
            }}
            onTimeUpdate={(e) => {
              if (!isScrubbing) {
                setCurrentTime(e.currentTarget.currentTime);
              }
            }}
            onWaiting={() => setIsBuffering(true)}
            onPlaying={() => {
              setIsBuffering(false);
              setIsPlaying(true);
            }}
            onPause={() => setIsPlaying(false)}
            onEnded={() => {
              if (autoAdvance) {
                onEndedRef.current();
              }
            }}
            onError={() => {
              setDecodeError('浏览器无法解码此视频格式');
            }}
            className={`relative z-10 h-full w-full ${
              fitMode === 'cover' ? 'object-cover' : 'object-contain'
            }`}
          />
        )}

        {/* DOUYIN-STYLE HORIZONTAL-SWIPE ALBUM CAROUSEL (virtualized slides + poster-first) */}
        {isAlbum && (
          <div
            ref={albumTrackRef}
            onTouchStart={handleAlbumTouchStart}
            onTouchMove={handleAlbumTouchMove}
            onTouchEnd={(e) => finishAlbumTouch(e, false)}
            onTouchCancel={(e) => finishAlbumTouch(e, true)}
            className="relative z-10 h-full w-full overflow-hidden"
          >
            <div
              ref={albumStripRef}
              className="flex h-full w-full will-change-transform"
            >
              {albumSlides.map((slide, idx) => {
                // Only mount nearby slides when active, and ONLY the visible slide (0) when inactive.
                // Prevents 20 concurrent HTTP fetches + decodes when an album enters slot === 1!
                const shouldMount = isActive
                  ? Math.abs(idx - safeSlideIndex) <= 1
                  : idx === safeSlideIndex;

                if (!shouldMount) {
                  return (
                    <div
                      key={`${slide.url}-${idx}`}
                      className="relative flex h-full w-full shrink-0 items-center justify-center overflow-hidden"
                    />
                  );
                }

                const isFullReady =
                  Boolean(loadedSlideUrls[slide.url]) ||
                  isImageDecoded(slide.url);
                const showThumbPlaceholder =
                  !isFullReady &&
                  Boolean(slide.thumbUrl) &&
                  slide.thumbUrl !== slide.url;

                const fitClass =
                  fitMode === 'cover' ? 'object-cover' : 'object-contain';

                return (
                  <div
                    key={`${slide.url}-${idx}`}
                    className="relative flex h-full w-full shrink-0 items-center justify-center overflow-hidden"
                  >
                    {showThumbPlaceholder && slide.thumbUrl && (
                      <img
                        src={slide.thumbUrl}
                        alt=""
                        aria-hidden="true"
                        draggable={false}
                        decoding="async"
                        className={`pointer-events-none absolute inset-0 h-full w-full ${fitClass}`}
                      />
                    )}
                    <img
                      src={slide.url}
                      alt={`${item.title} (${idx + 1}/${albumSlides.length})`}
                      draggable={false}
                      decoding="async"
                      onLoad={() => {
                        markImageDecoded(slide.url);
                        setLoadedSlideUrls((prev) =>
                          prev[slide.url]
                            ? prev
                            : { ...prev, [slide.url]: true },
                        );
                      }}
                      className={`relative h-full w-full ${fitClass}`}
                    />
                  </div>
                );
              })}
            </div>

            {/* Left / Right horizontal chevron controls (no touchstart stopPropagation so UP swipes still pass through) */}
            {isActive && !pureMode && albumSlides.length > 1 && (
              <>
                <button
                  type="button"
                  disabled={safeSlideIndex <= 0}
                  aria-label="上一张"
                  title="上一张 (←)"
                  onClick={(e) => {
                    e.stopPropagation();
                    stepSlide(-1);
                  }}
                  className="absolute top-1/2 left-3 z-30 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white backdrop-blur-md transition hover:bg-black/75 active:scale-95 disabled:opacity-25 sm:h-10 sm:w-10 md:left-20"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  disabled={safeSlideIndex >= albumSlides.length - 1}
                  aria-label="下一张"
                  title="下一张 (→)"
                  onClick={(e) => {
                    e.stopPropagation();
                    stepSlide(1);
                  }}
                  className="absolute top-1/2 right-16 z-30 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/45 text-white backdrop-blur-md transition hover:bg-black/75 active:scale-95 disabled:opacity-25 sm:right-20 sm:h-10 sm:w-10 md:right-24"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              </>
            )}
          </div>
        )}

        {/* SINGLE IMAGE RENDERER (instant thumbUrl layer + async full-res decode) */}
        {mediaUrl && !loadError && item.kind === 'image' && (
          <div className="relative z-10 flex h-full w-full items-center justify-center overflow-hidden">
            {showSingleImageThumb && item.thumbUrl && (
              <img
                src={item.thumbUrl}
                alt=""
                aria-hidden="true"
                draggable={false}
                decoding="async"
                className={`pointer-events-none absolute inset-0 max-h-full max-w-full ${
                  fitMode === 'cover' && !effectiveZoomed
                    ? 'h-full w-full object-cover'
                    : 'h-full w-full object-contain'
                }`}
              />
            )}
            <img
              src={mediaUrl}
              alt={item.title}
              draggable={false}
              decoding="async"
              onLoad={() => {
                markImageDecoded(mediaUrl);
                setFullImageLoaded(true);
              }}
              onError={() => setDecodeError('图片文件损坏或格式暂不支持')}
              className={`relative max-h-full max-w-full ${
                fitMode === 'cover' && !effectiveZoomed
                  ? 'h-full w-full object-cover'
                  : 'h-full w-full object-contain'
              } ${effectiveZoomed ? 'cursor-zoom-out' : ''}`}
            />

            {/* Quick zoom toggle chip for photos */}
            {!pureMode && isActive && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (zoom.scale > 1.01 || photoZoomed) resetZoom();
                  else setZoom({ scale: 2, x: 0, y: 0 });
                }}
                className="absolute top-16 left-4 z-20 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/45 px-3 py-1.5 text-xs text-white/90 backdrop-blur-md transition hover:bg-black/65"
              >
                {effectiveZoomed ? (
                  <>
                    <ZoomOut className="h-3.5 w-3.5" />
                    还原画面
                  </>
                ) : (
                  <>
                    <ZoomIn className="h-3.5 w-3.5" />
                    放大查看
                  </>
                )}
              </button>
            )}
          </div>
        )}

        </div>

        {/* Center paused overlay indicator for video and album (hidden in pure mode, playback stays paused) */}
        {isActive &&
          !pureMode &&
          ((item.kind === 'video' &&
            mediaUrl &&
            !loadError &&
            !isPlaying &&
            !isBuffering) ||
            (isAlbum && albumPaused)) && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-black/45 text-white/90 shadow-2xl backdrop-blur-sm">
                <Play className="ml-1 h-8 w-8 fill-white" />
              </div>
            </div>
          )}

        {/* Brief Play/Pause tap pulse */}
        {tapFeedback && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
            <div className="flex h-16 w-16 animate-ping items-center justify-center rounded-full bg-white/20 text-white">
              {tapFeedback === 'play' ? (
                <Play className="ml-1 h-7 w-7 fill-white" />
              ) : (
                <Pause className="h-7 w-7 fill-white" />
              )}
            </div>
          </div>
        )}

        {/* Buffering spinner */}
        {isBuffering && isActive && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
            <div className="h-10 w-10 animate-spin rounded-full border-2 border-white/20 border-t-white" />
          </div>
        )}

        {/* Auto-muted unlock prompt */}
        {effectiveAutoMutedTip && muted && isActive && item.kind === 'video' && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onUnmuteRequest();
              setShowAutoMutedTip(false);
            }}
            className="absolute top-16 left-1/2 z-30 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/20 bg-black/65 px-3.5 py-1.5 text-xs font-medium text-white shadow-lg backdrop-blur-md transition hover:bg-black/85"
          >
            <VolumeX className="h-3.5 w-3.5 text-rose-400" />
            已静音播放 · 点击开启声音
            <Volume2 className="h-3.5 w-3.5 text-zinc-300" />
          </button>
        )}

        {/* Bottom gradient vignette for text legibility */}
        {!pureMode && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-36 bg-gradient-to-t from-black/80 via-black/30 to-transparent md:h-44" />
        )}

        {/* Video Progress Scrubber: outer wrapper does NOT stopPropagation on touchstart so UP swipes work from bottom area */}
        {item.kind === 'video' && mediaUrl && !loadError && isActive && (
          <div
            onClick={(e) => e.stopPropagation()}
            className={`absolute inset-x-0 bottom-2 z-30 px-3 pt-3 pb-1 transition-opacity duration-200 md:bottom-3 ${
              pureMode ? 'opacity-20 hover:opacity-100' : 'opacity-100'
            }`}
          >
            <div className="mx-auto flex max-w-2xl items-center gap-2.5">
              <span className="w-10 text-right font-mono text-[11px] text-white/80 drop-shadow">
                {formatDuration(currentTime)}
              </span>
              <input
                type="range"
                min={0}
                max={duration || 1}
                step={0.1}
                value={Math.min(currentTime, duration || 1)}
                onMouseDown={() => setIsScrubbing(true)}
                onTouchStart={(e) => {
                  e.stopPropagation();
                  setIsScrubbing(true);
                }}
                onMouseUp={() => setIsScrubbing(false)}
                onTouchEnd={() => setIsScrubbing(false)}
                onTouchCancel={() => setIsScrubbing(false)}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setCurrentTime(val);
                  if (videoRef.current) {
                    videoRef.current.currentTime = val;
                  }
                }}
                style={{
                  background: `linear-gradient(to right, #f43f5e ${progressPercent}%, rgba(255,255,255,0.24) ${progressPercent}%)`,
                }}
                aria-label="视频播放进度"
                className="cinema-scrubber h-1.5 flex-1 rounded-full"
              />
              <span className="w-10 font-mono text-[11px] text-white/65 drop-shadow">
                {formatDuration(duration)}
              </span>
            </div>
          </div>
        )}

        {/* Album Douyin-Style Segmented Progress Bar (no touchstart stopPropagation so UP swipes work seamlessly) */}
        {isAlbum && isActive && albumSlides.length > 1 && (
          <div
            onClick={(e) => e.stopPropagation()}
            className={`absolute inset-x-0 bottom-2 z-30 px-3 pt-2 pb-1 transition-opacity duration-200 md:bottom-3 ${
              pureMode ? 'opacity-20 hover:opacity-100' : 'opacity-100'
            }`}
          >
            <div
              className="mx-auto flex max-w-2xl items-center gap-1.5"
              role="tablist"
              aria-label="图集进度条"
            >
              {albumSlides.map((_, idx) => {
                const isCurrent = idx === safeSlideIndex;
                const isCompleted = idx < safeSlideIndex;
                return (
                  <button
                    key={idx}
                    type="button"
                    role="tab"
                    aria-selected={isCurrent}
                    aria-label={`切换到第 ${idx + 1} 张`}
                    onClick={(e) => {
                      e.stopPropagation();
                      goToSlide(idx);
                    }}
                    className="group relative flex h-5 flex-1 items-center py-2"
                  >
                    <span className="relative h-[3px] w-full overflow-hidden rounded-full bg-white/25 transition-all group-hover:h-[5px]">
                      <span
                        ref={isCurrent ? activeAlbumBarRef : null}
                        className="absolute inset-0 origin-left rounded-full bg-white will-change-transform"
                        style={
                          isCurrent
                            ? undefined
                            : {
                                transform: isCompleted
                                  ? 'scaleX(1)'
                                  : 'scaleX(0)',
                              }
                        }
                      />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Single Photo Auto-Slideshow Slim Progress Bar (DOM ref driven) */}
        {item.kind === 'image' && autoAdvance && isActive && !effectiveZoomed && (
          <div className="pointer-events-none absolute inset-x-0 bottom-2.5 z-30 px-4 md:bottom-4">
            <div className="mx-auto h-0.5 max-w-2xl overflow-hidden rounded-full bg-white/15">
              <div
                ref={photoProgressBarRef}
                className="h-full w-full origin-left bg-rose-500 will-change-transform"
                style={{ transform: 'scaleX(0)' }}
              />
            </div>
          </div>
        )}

        {/* Tiny media type pill when pureMode is off and item is inactive preview */}
        {!isActive && (mediaUrl || isAlbum) && (
          <div className="pointer-events-none absolute bottom-6 left-4 z-20 inline-flex items-center gap-1 rounded-full bg-black/50 px-2.5 py-1 text-xs text-white/75 backdrop-blur-sm">
            {item.kind === 'video' ? (
              <Film className="h-3 w-3" />
            ) : isAlbum ? (
              <Layers className="h-3 w-3 text-rose-300" />
            ) : (
              <ImageIcon className="h-3 w-3" />
            )}
            {item.title}
            {isAlbum ? ` · ${albumSlides.length}图` : ''}
          </div>
        )}
      </div>
    );
  }),
);
