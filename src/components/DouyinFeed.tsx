import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Film,
  FolderOpen,
  Gauge,
  Image as ImageIcon,
  Info,
  Layers,
  Lock,
  Maximize2,
  Minimize2,
  Repeat,
  Shuffle,
  Trash2,
  UserCheck,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {
  FeedContext,
  FeedFilterMode,
  MediaItem,
  MediaMeta,
  PersonSummary,
  VideoFitMode,
} from '../types/cinema';
import { formatBytes, formatDateShort } from '../services/mediaScanner';
import { prefetchMediaItem } from '../services/mediaUrlCache';
import { FeedSlide, type FeedSlideHandle } from './FeedSlide';
import { PersonAvatar } from './PersonAvatar';

interface DouyinFeedProps {
  items: MediaItem[];
  activeIndex: number;
  onIndexChange: (index: number) => void;
  mediaMetaMap: Record<string, MediaMeta>;
  peopleMap: Record<string, PersonSummary>;
  feedContext: FeedContext;
  filterMode: FeedFilterMode;
  onFilterModeChange: (mode: FeedFilterMode) => void;
  isShuffled: boolean;
  onToggleShuffle: () => void;
  pureMode?: boolean;
  onPureModeChange?: (next: boolean) => void;
  isLocked: boolean;
  canWriteLocal: boolean;
  onOpenPerson: (personId: string) => void;
  onExitSubView: () => void;
  onUpdateMediaMeta: (id: string, patch: Partial<MediaMeta>) => Promise<void>;
  onSetPersonAvatarFromMedia: (
    personId: string,
    item: MediaItem,
  ) => Promise<void>;
  onDeleteMedia: (item: MediaItem) => Promise<boolean>;
  onLockNow: () => void;
  onOpenLibrarySetup: () => void;
  onDurationResolved?: (id: string, duration: number) => void;
}

const SPEED_STEPS = [1, 1.25, 1.5, 2, 0.75];
const SNAP_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const GESTURE_DEADZONE_PX = 8;
const HORIZONTAL_LOCK_RATIO = 1.45;

interface GestureState {
  source: 'touch' | 'pointer';
  pointerId: number | null;
  startX: number;
  startY: number;
  lockOffsetY: number;
  axis: 'pending' | 'y' | 'x';
  samples: Array<{ y: number; t: number }>;
}

interface AnimState {
  active: boolean;
  targetIndex: number | null;
  timerId: number | null;
  bouncePhase: 'none' | 'out' | 'back';
}

function readCurrentTranslateY(el: HTMLElement): number {
  const transform = window.getComputedStyle(el).transform;
  if (!transform || transform === 'none') return 0;
  try {
    return new DOMMatrix(transform).m42;
  } catch {
    return 0;
  }
}

export function DouyinFeed({
  items,
  activeIndex,
  onIndexChange,
  mediaMetaMap,
  peopleMap,
  feedContext,
  filterMode,
  onFilterModeChange,
  isShuffled,
  onToggleShuffle,
  pureMode: controlledPureMode,
  onPureModeChange,
  isLocked,
  canWriteLocal,
  onOpenPerson,
  onExitSubView,
  onUpdateMediaMeta,
  onSetPersonAvatarFromMedia,
  onDeleteMedia,
  onLockNow,
  onOpenLibrarySetup,
  onDurationResolved,
}: DouyinFeedProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const activeSlideRef = useRef<FeedSlideHandle | null>(null);

  // Ref-driven drag & animation state (ZERO React re-renders during drag!)
  const isFeedDraggingRef = useRef<boolean>(false);
  const lastFeedDragEndRef = useRef<number>(0);
  const dragYRef = useRef<number>(0);
  const rafIdRef = useRef<number | null>(null);
  const gestureRef = useRef<GestureState | null>(null);
  const animStateRef = useRef<AnimState>({
    active: false,
    targetIndex: null,
    timerId: null,
    bouncePhase: 'none',
  });
  const wheelStateRef = useRef({
    accumY: 0,
    accumX: 0,
    lastTs: 0,
    cooldownUntil: 0,
  });

  const [muted, setMuted] = useState(false);
  const [fitMode, setFitMode] = useState<VideoFitMode>('contain');
  const [playbackRate, setPlaybackRate] = useState(1);
  const [autoAdvance, setAutoAdvance] = useState(false);
  const [internalPureMode, setInternalPureMode] = useState(false);
  const pureMode = controlledPureMode ?? internalPureMode;
  const setPureMode = useCallback(
    (value: boolean | ((prev: boolean) => boolean)) => {
      const next =
        typeof value === 'function' ? value(pureMode) : value;
      if (onPureModeChange) {
        onPureModeChange(next);
      } else {
        setInternalPureMode(next);
      }
    },
    [pureMode, onPureModeChange],
  );
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editNote, setEditNote] = useState('');
  const [savingMeta, setSavingMeta] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const safeIndex = Math.max(0, Math.min(items.length - 1, activeIndex));
  const currentItem = items[safeIndex] ?? null;
  const prevItem = safeIndex > 0 ? items[safeIndex - 1] : null;
  const nextItem = safeIndex < items.length - 1 ? items[safeIndex + 1] : null;
  const nextNextItem =
    safeIndex < items.length - 2 ? items[safeIndex + 2] : null;

  const currentMeta = currentItem ? mediaMetaMap[currentItem.id] : undefined;
  const currentPerson = currentItem ? peopleMap[currentItem.personId] : undefined;

  // Keep fresh values in refs synchronously before paint for zero-churn callbacks
  const safeIndexRef = useRef(safeIndex);
  const itemsLengthRef = useRef(items.length);
  const onIndexChangeRef = useRef(onIndexChange);
  useLayoutEffect(() => {
    safeIndexRef.current = safeIndex;
    itemsLengthRef.current = items.length;
    onIndexChangeRef.current = onIndexChange;
  }, [safeIndex, items.length, onIndexChange]);

  // Reset trackRef atomically before paint whenever active slide commits
  // (eliminates post-transition flicker / frame jump between slot=1 -> slot=0).
  useLayoutEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const anim = animStateRef.current;
    if (anim.timerId !== null) {
      window.clearTimeout(anim.timerId);
      anim.timerId = null;
    }
    anim.active = false;
    anim.targetIndex = null;
    anim.bouncePhase = 'none';
    track.style.transition = 'none';
    track.style.transform = `translate3d(0, ${dragYRef.current}px, 0)`;
  }, [safeIndex, currentItem?.id]);

  // Proactive lookahead preloading for index + 1 (high), index + 2 (low), and index - 1 (low)
  useEffect(() => {
    if (isLocked) return;
    const timer = window.setTimeout(() => {
      if (nextItem) prefetchMediaItem(nextItem, 'high');
      if (nextNextItem) prefetchMediaItem(nextNextItem, 'low');
      if (prevItem) prefetchMediaItem(prevItem, 'low');
    }, 50);
    return () => window.clearTimeout(timer);
  }, [isLocked, nextItem, nextNextItem, prevItem]);

  // Cleanup timers and rAF on unmount
  useEffect(() => {
    const anim = animStateRef.current;
    return () => {
      if (anim.timerId !== null) {
        window.clearTimeout(anim.timerId);
        anim.timerId = null;
      }
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 1800);
  }, []);

  const openDetailsDrawer = useCallback(() => {
    if (!currentItem) return;
    setEditTitle(currentMeta?.customTitle || currentItem.title);
    setEditNote(currentMeta?.note || '');
    setConfirmDelete(false);
    setDetailsOpen(true);
  }, [currentItem, currentMeta?.customTitle, currentMeta?.note]);

  const flushTrackTransform = useCallback(() => {
    rafIdRef.current = null;
    const track = trackRef.current;
    if (!track) return;
    track.style.transition = 'none';
    track.style.transform = `translate3d(0, ${dragYRef.current}px, 0)`;
  }, []);

  const scheduleTrackPaint = useCallback(() => {
    if (rafIdRef.current !== null) return;
    rafIdRef.current = requestAnimationFrame(flushTrackTransform);
  }, [flushTrackTransform]);

  const clearAnimTimer = useCallback(() => {
    const anim = animStateRef.current;
    if (anim.timerId !== null) {
      window.clearTimeout(anim.timerId);
      anim.timerId = null;
    }
  }, []);

  const completeActiveAnimation = useCallback(() => {
    const anim = animStateRef.current;
    if (!anim.active) return;

    clearAnimTimer();

    if (anim.bouncePhase === 'out') {
      // Edge bounce phase 2: smoothly spring back to 0
      const track = trackRef.current;
      anim.bouncePhase = 'back';
      dragYRef.current = 0;
      if (track) {
        track.style.transition = `transform 180ms ${SNAP_EASING}`;
        track.style.transform = 'translate3d(0, 0px, 0)';
      }
      anim.timerId = window.setTimeout(() => {
        if (!anim.active || anim.bouncePhase !== 'back') return;
        anim.timerId = null;
        anim.active = false;
        anim.targetIndex = null;
        anim.bouncePhase = 'none';
        dragYRef.current = 0;
        const el = trackRef.current;
        if (el) {
          el.style.transition = 'none';
          el.style.transform = 'translate3d(0, 0px, 0)';
        }
      }, 220);
      return;
    }

    const targetIndex = anim.targetIndex;
    anim.active = false;
    anim.targetIndex = null;
    anim.bouncePhase = 'none';

    if (targetIndex !== null) {
      // Leave track visually at targetY until React commits new safeIndex,
      // then useLayoutEffect resets trackRef to 0 synchronously before paint!
      dragYRef.current = 0;
      onIndexChangeRef.current(targetIndex);
    } else {
      const track = trackRef.current;
      dragYRef.current = 0;
      if (track) {
        track.style.transition = 'none';
        track.style.transform = 'translate3d(0, 0px, 0)';
      }
    }
  }, [clearAnimTimer]);

  const animateTrackTo = useCallback(
    (
      targetY: number,
      targetIndex: number | null,
      durationMs: number,
      forceReflow = false,
    ) => {
      clearAnimTimer();
      const track = trackRef.current;
      if (!track) {
        dragYRef.current = 0;
        if (targetIndex !== null) onIndexChangeRef.current(targetIndex);
        return;
      }

      if (Math.abs(targetY - dragYRef.current) < 1) {
        animStateRef.current.active = false;
        animStateRef.current.targetIndex = null;
        animStateRef.current.bouncePhase = 'none';
        if (targetIndex !== null) {
          dragYRef.current = 0;
          onIndexChangeRef.current(targetIndex);
        } else {
          dragYRef.current = 0;
          track.style.transition = 'none';
          track.style.transform = 'translate3d(0, 0px, 0)';
        }
        return;
      }

      if (forceReflow) {
        track.style.transition = 'none';
        track.style.transform = `translate3d(0, ${dragYRef.current}px, 0)`;
        void track.offsetHeight;
      }

      animStateRef.current.active = true;
      animStateRef.current.targetIndex = targetIndex;
      animStateRef.current.bouncePhase = 'none';
      dragYRef.current = targetY;

      track.style.transition = `transform ${durationMs}ms ${SNAP_EASING}`;
      track.style.transform = `translate3d(0, ${targetY}px, 0)`;

      animStateRef.current.timerId = window.setTimeout(() => {
        completeActiveAnimation();
      }, durationMs + 70);
    },
    [clearAnimTimer, completeActiveAnimation],
  );

  const handleTrackTransitionEnd = useCallback(
    (e: React.TransitionEvent<HTMLDivElement>) => {
      if (e.target !== trackRef.current || e.propertyName !== 'transform') {
        return;
      }
      completeActiveAnimation();
    },
    [completeActiveAnimation],
  );

  const animateNavigate = useCallback(
    (direction: 1 | -1) => {
      const anim = animStateRef.current;
      if (anim.active) return;

      const curIndex = safeIndexRef.current;
      const total = itemsLengthRef.current;
      const targetIndex = curIndex + direction;

      if (targetIndex < 0 || targetIndex >= total) {
        // Gentle edge bounce, tracked inside animStateRef so zero timer races
        clearAnimTimer();
        const track = trackRef.current;
        if (!track) return;
        anim.active = true;
        anim.targetIndex = null;
        anim.bouncePhase = 'out';
        dragYRef.current = -direction * 38;
        track.style.transition = `transform 110ms ${SNAP_EASING}`;
        track.style.transform = `translate3d(0, ${dragYRef.current}px, 0)`;
        anim.timerId = window.setTimeout(() => {
          completeActiveAnimation();
        }, 145);
        return;
      }

      const height = stageRef.current?.clientHeight || window.innerHeight;
      animateTrackTo(-direction * height, targetIndex, 230, true);
    },
    [animateTrackTo, clearAnimTimer, completeActiveAnimation],
  );

  // Stable callbacks for memoized FeedSlide (zero inline arrows!)
  const handleAutoMuted = useCallback(() => setMuted(true), []);
  const handleUnmuteRequest = useCallback(() => setMuted(false), []);
  const handleActiveSlideEnded = useCallback(() => {
    if (safeIndexRef.current < itemsLengthRef.current - 1) {
      animateNavigate(1);
    }
  }, [animateNavigate]);

  // Unified drag core for Touch (mobile + touchscreens) and non-touch Pointer (desktop mouse/pen)
  const beginDragGesture = useCallback(
    (
      clientX: number,
      clientY: number,
      source: 'touch' | 'pointer',
      pointerId: number | null,
    ) => {
      if (detailsOpen || isLocked) return;

      const anim = animStateRef.current;
      if (anim.active) {
        clearAnimTimer();
        if (anim.targetIndex !== null) {
          // Rapid consecutive swipe: commit the in-flight target immediately so zero swipes drop!
          const pendingTarget = anim.targetIndex;
          anim.active = false;
          anim.targetIndex = null;
          anim.bouncePhase = 'none';
          dragYRef.current = 0;
          safeIndexRef.current = pendingTarget;
          onIndexChangeRef.current(pendingTarget);
        } else {
          // Mid snap-back or edge-bounce: smoothly catch the track at its current visual offset
          anim.active = false;
          anim.bouncePhase = 'none';
          const track = trackRef.current;
          const visualY = track ? readCurrentTranslateY(track) : 0;
          dragYRef.current = visualY;
          if (track) {
            track.style.transition = 'none';
            track.style.transform = `translate3d(0, ${visualY}px, 0)`;
          }
        }
      }

      gestureRef.current = {
        source,
        pointerId,
        startX: clientX,
        startY: clientY,
        lockOffsetY: 0,
        axis: 'pending',
        samples: [{ y: dragYRef.current, t: performance.now() }],
      };
    },
    [detailsOpen, isLocked, clearAnimTimer],
  );

  const moveDragGesture = useCallback(
    (clientX: number, clientY: number) => {
      const g = gestureRef.current;
      if (!g) return;

      const dx = clientX - g.startX;
      const dy = clientY - g.startY;

      if (g.axis === 'pending') {
        if (Math.hypot(dx, dy) < GESTURE_DEADZONE_PX) return;
        // Match FeedSlide's exact 1.45x horizontal bias: diagonal upward thumb arcs lock 'y' immediately
        if (Math.abs(dx) > Math.abs(dy) * HORIZONTAL_LOCK_RATIO) {
          g.axis = 'x';
          return;
        }
        g.axis = 'y';
        // Subtract initial deadzone offset so movement begins smoothly from current visual offset
        g.lockOffsetY = dy - dragYRef.current;
        isFeedDraggingRef.current = true;
        if (g.source === 'pointer' && g.pointerId !== null) {
          try {
            stageRef.current?.setPointerCapture(g.pointerId);
          } catch {
            // Ignore if pointer is no longer active
          }
        }
      }

      if (g.axis !== 'y') return;

      const rawDy = dy - g.lockOffsetY;
      const atTop = safeIndexRef.current === 0 && rawDy > 0;
      const atBottom =
        safeIndexRef.current >= itemsLengthRef.current - 1 && rawDy < 0;
      const damped =
        atTop || atBottom
          ? Math.sign(rawDy) * Math.min(110, Math.abs(rawDy) * 0.28)
          : rawDy;

      dragYRef.current = damped;
      const now = performance.now();
      g.samples.push({ y: damped, t: now });
      while (g.samples.length > 2 && now - g.samples[0].t > 110) {
        g.samples.shift();
      }
      scheduleTrackPaint();
    },
    [scheduleTrackPaint],
  );

  const finishDragGesture = useCallback(
    (cancelled: boolean) => {
      const g = gestureRef.current;
      gestureRef.current = null;

      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
        flushTrackTransform();
      }

      if (!g) return;

      if (g.source === 'pointer' && g.pointerId !== null) {
        try {
          if (stageRef.current?.hasPointerCapture(g.pointerId)) {
            stageRef.current.releasePointerCapture(g.pointerId);
          }
        } catch {
          // Ignore if capture was already released
        }
      }

      if (g.axis !== 'y') {
        isFeedDraggingRef.current = false;
        // If we caught a mid-snap-back track and tapped without moving, ensure it returns to 0
        if (Math.abs(dragYRef.current) > 0.5) {
          animateTrackTo(0, null, 180);
        }
        return;
      }

      isFeedDraggingRef.current = false;
      lastFeedDragEndRef.current = Date.now();

      if (cancelled) {
        animateTrackTo(0, null, 200);
        return;
      }

      // Compute instantaneous release velocity over recent ~100ms window
      const last = g.samples[g.samples.length - 1];
      const first = g.samples[0];
      const dt = Math.max(1, last.t - first.t);
      const velocity =
        performance.now() - last.t > 100 ? 0 : (last.y - first.y) / dt;

      const height = stageRef.current?.clientHeight || window.innerHeight;
      const currentY = dragYRef.current;
      const threshold = Math.min(100, height * 0.14);
      const curIndex = safeIndexRef.current;
      const canGoNext = curIndex < itemsLengthRef.current - 1;
      const canGoPrev = curIndex > 0;

      let targetY = 0;
      let targetIndex: number | null = null;

      if (
        canGoNext &&
        ((currentY < -threshold && velocity <= 0.25) ||
          (currentY < -20 && velocity < -0.32))
      ) {
        targetY = -height;
        targetIndex = curIndex + 1;
      } else if (
        canGoPrev &&
        ((currentY > threshold && velocity >= -0.25) ||
          (currentY > 20 && velocity > 0.32))
      ) {
        targetY = height;
        targetIndex = curIndex - 1;
      }

      const remaining = Math.abs(targetY - currentY);
      const speed = Math.max(0.55, Math.abs(velocity));
      const durationMs = Math.round(
        Math.max(150, Math.min(250, remaining / (speed * 1.9))),
      );

      animateTrackTo(targetY, targetIndex, durationMs);
    },
    [animateTrackTo, flushTrackTransform],
  );

  // Touch handlers (native mobile, touchscreens, iOS/Android)
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) {
      // Multi-touch (e.g. pinch): cleanly cancel any active vertical drag
      if (gestureRef.current?.source === 'touch') {
        finishDragGesture(true);
      }
      return;
    }
    const target = e.target as HTMLElement | null;
    if (target?.closest('input[type="range"]')) return;
    const t = e.touches[0];
    beginDragGesture(t.clientX, t.clientY, 'touch', null);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (gestureRef.current?.source !== 'touch' || e.touches.length !== 1) return;
    const t = e.touches[0];
    moveDragGesture(t.clientX, t.clientY);
  };

  const handleTouchEnd = () => {
    if (gestureRef.current?.source !== 'touch') return;
    finishDragGesture(false);
  };

  const handleTouchCancel = () => {
    if (gestureRef.current?.source !== 'touch') return;
    finishDragGesture(true);
  };

  // Non-touch Pointer handlers (desktop mouse drag & stylus; touch handled above to avoid double-handling)
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' || !e.isPrimary || e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, textarea, [role="tab"]')) return;
    beginDragGesture(e.clientX, e.clientY, 'pointer', e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (!g || g.source !== 'pointer' || g.pointerId !== e.pointerId) return;
    if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
      finishDragGesture(false);
      return;
    }
    moveDragGesture(e.clientX, e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (!g || g.source !== 'pointer' || g.pointerId !== e.pointerId) return;
    finishDragGesture(false);
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (!g || g.source !== 'pointer' || g.pointerId !== e.pointerId) return;
    finishDragGesture(true);
  };

  const handleLostPointerCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (!g || g.source !== 'pointer' || g.pointerId !== e.pointerId) return;
    finishDragGesture(true);
  };

  // Smooth wheel navigation with delta normalization & inertia accumulator
  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      if (detailsOpen || isLocked) return;
      const now = performance.now();
      const ws = wheelStateRef.current;

      if (now < ws.cooldownUntil) {
        ws.lastTs = now;
        return;
      }

      if (now - ws.lastTs > 140) {
        ws.accumX = 0;
        ws.accumY = 0;
      }
      ws.lastTs = now;

      const scale =
        e.deltaMode === 1
          ? 32
          : e.deltaMode === 2
            ? stageRef.current?.clientHeight || window.innerHeight
            : 1;
      const dx = e.deltaX * scale;
      const dy = e.deltaY * scale;

      ws.accumX += dx;
      ws.accumY += dy;

      const absX = Math.abs(ws.accumX);
      const absY = Math.abs(ws.accumY);

      if (currentItem?.kind === 'album' && absX > absY * 1.2 && absX >= 36) {
        const dir: -1 | 1 = ws.accumX > 0 ? 1 : -1;
        ws.accumX = 0;
        ws.accumY = 0;
        ws.cooldownUntil = now + 280;
        activeSlideRef.current?.stepSlide(dir);
        return;
      }

      if (itemsLengthRef.current <= 1 || absY < 40 || absX > absY) return;
      const dir: -1 | 1 = ws.accumY > 0 ? 1 : -1;
      ws.accumX = 0;
      ws.accumY = 0;
      ws.cooldownUntil = now + 320;
      animateNavigate(dir);
    },
    [detailsOpen, isLocked, animateNavigate, currentItem?.kind],
  );

  // Keyboard shortcuts
  useEffect(() => {
    if (isLocked) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (detailsOpen) {
        if (e.key === 'Escape') setDetailsOpen(false);
        return;
      }

      switch (e.key) {
        case 'ArrowDown':
        case 's':
        case 'S':
        case 'j':
          e.preventDefault();
          animateNavigate(1);
          break;
        case 'ArrowUp':
        case 'w':
        case 'W':
        case 'k':
          e.preventDefault();
          animateNavigate(-1);
          break;
        case ' ':
          e.preventDefault();
          activeSlideRef.current?.togglePlay();
          break;
        case 'ArrowRight':
          e.preventDefault();
          if (currentItem?.kind === 'album') {
            activeSlideRef.current?.stepSlide(1);
          } else {
            activeSlideRef.current?.seekBy(5);
          }
          break;
        case 'ArrowLeft':
          e.preventDefault();
          if (currentItem?.kind === 'album') {
            activeSlideRef.current?.stepSlide(-1);
          } else {
            activeSlideRef.current?.seekBy(-5);
          }
          break;
        case 'm':
        case 'M':
          setMuted((m) => !m);
          break;
        case 'f':
        case 'F':
          setFitMode((mode) => (mode === 'contain' ? 'cover' : 'contain'));
          break;
        case 'h':
        case 'H':
          setPureMode((p) => !p);
          break;
        case 'l':
        case 'L':
          e.preventDefault();
          onLockNow();
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isLocked, detailsOpen, animateNavigate, onLockNow, currentItem?.kind, setPureMode]);

  const cycleSpeed = () => {
    const idx = SPEED_STEPS.indexOf(playbackRate);
    const next = SPEED_STEPS[(idx + 1) % SPEED_STEPS.length];
    setPlaybackRate(next);
    showToast(`倍速播放 ${next}x`);
  };

  const handleSaveDetails = async () => {
    if (!currentItem) return;
    setSavingMeta(true);
    try {
      await onUpdateMediaMeta(currentItem.id, {
        customTitle: editTitle.trim() || undefined,
        note: editNote.trim() || undefined,
      });
      showToast('已保存备注信息');
      setDetailsOpen(false);
    } finally {
      setSavingMeta(false);
    }
  };

  const handleDeleteCurrent = async () => {
    if (!currentItem) return;
    const ok = await onDeleteMedia(currentItem);
    if (ok) {
      setDetailsOpen(false);
      setConfirmDelete(false);
      showToast('已删除该文件');
    } else {
      showToast('删除失败：当前目录为只读模式');
    }
  };

  const canDeleteCurrent =
    currentItem != null &&
    (currentItem.source === 'idb' ||
      (currentItem.source === 'fs' && canWriteLocal));

  // Empty state when no media matches
  if (items.length === 0 || !currentItem) {
    return (
      <div className="relative flex h-full w-full flex-col items-center justify-center bg-[#07070a] px-6 text-center">
        {/* Top bar even when empty */}
        <div className="absolute inset-x-0 top-0 flex items-center justify-between px-4 py-3.5">
          {feedContext.fromSubView ? (
            <button
              type="button"
              onClick={onExitSubView}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-white"
            >
              <ArrowLeft className="h-4 w-4" />
              返回
            </button>
          ) : (
            <div className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 p-1 text-xs">
              {(['all', 'video', 'image'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => onFilterModeChange(m)}
                  className={`rounded-full px-3 py-1 transition ${
                    filterMode === m
                      ? 'bg-rose-500 text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {m === 'all' ? '全部' : m === 'video' ? '视频' : '图集/照片'}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={onLockNow}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-zinc-200 hover:bg-white/10"
          >
            <Lock className="h-3.5 w-3.5 text-rose-400" />
            锁屏
          </button>
        </div>

        <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-rose-400">
          <Film className="h-8 w-8" />
        </div>
        <h2 className="mt-4 text-lg font-semibold text-white">
          当前筛选下暂无媒体作品
        </h2>
        <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-zinc-400">
          {filterMode !== 'all'
            ? '试试切换回「全部」筛选，或者连接包含对应格式的本地文件夹。'
            : '连接你的本地影库文件夹，或点击下方「+」创建人物并上传照片/视频。'}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2.5">
          {filterMode !== 'all' && (
            <button
              type="button"
              onClick={() => onFilterModeChange('all')}
              className="rounded-full bg-white/10 px-4 py-2 text-xs font-medium text-white hover:bg-white/15"
            >
              查看全部类型
            </button>
          )}
          <button
            type="button"
            onClick={onOpenLibrarySetup}
            className="inline-flex items-center gap-1.5 rounded-full bg-rose-500 px-5 py-2 text-xs font-medium text-white shadow-lg shadow-rose-500/25 hover:bg-rose-400"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            连接本地文件夹
          </button>
        </div>
      </div>
    );
  }

  const displayTitle = currentMeta?.customTitle || currentItem.title;
  const displayPersonName = currentPerson?.name || currentItem.personName;

  const slidesToRender: Array<{ slot: -1 | 0 | 1; item: MediaItem }> = [];
  if (prevItem) slidesToRender.push({ slot: -1, item: prevItem });
  slidesToRender.push({ slot: 0, item: currentItem });
  if (nextItem) slidesToRender.push({ slot: 1, item: nextItem });

  return (
    <div
      ref={stageRef}
      onWheel={handleWheel}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onLostPointerCapture={handleLostPointerCapture}
      className="relative h-full w-full touch-none overflow-hidden bg-black select-none"
    >
      {/* Single GPU-composited vertical track containing the 3 virtualized slides */}
      <div
        ref={trackRef}
        onTransitionEnd={handleTrackTransitionEnd}
        className="absolute inset-0 h-full w-full will-change-transform"
      >
        {slidesToRender.map(({ slot, item }) => (
          <div
            key={item.id}
            style={{
              transform: `translate3d(0, ${slot * 100}%, 0)`,
            }}
            className="absolute inset-0 h-full w-full"
          >
            <FeedSlide
              ref={slot === 0 ? activeSlideRef : null}
              item={item}
              meta={mediaMetaMap[item.id]}
              slot={slot}
              isActive={slot === 0}
              isPausedExternally={isLocked || detailsOpen}
              muted={muted}
              fitMode={fitMode}
              playbackRate={playbackRate}
              autoAdvance={autoAdvance}
              pureMode={pureMode}
              isFeedDraggingRef={isFeedDraggingRef}
              lastFeedDragEndRef={lastFeedDragEndRef}
              onAutoMuted={handleAutoMuted}
              onUnmuteRequest={handleUnmuteRequest}
              onEnded={handleActiveSlideEnded}
              onDurationResolved={onDurationResolved}
            />
          </div>
        ))}
      </div>

      {/* TOP FLOATING HEADER */}
      {!pureMode && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-30 flex items-center justify-between gap-2 px-3 pt-3 sm:px-5 sm:pt-4">
          <div className="pointer-events-auto flex items-center gap-2">
            {feedContext.fromSubView ? (
              <button
                type="button"
                onClick={onExitSubView}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/50 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-md transition hover:bg-black/75"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span className="max-w-[140px] truncate">{feedContext.label}</span>
              </button>
            ) : (
              <div className="inline-flex items-center rounded-full border border-white/15 bg-black/45 p-0.5 text-xs backdrop-blur-md">
                {(['all', 'video', 'image'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onFilterModeChange(mode)}
                    className={`rounded-full px-3 py-1 font-medium transition ${
                      filterMode === mode
                        ? 'bg-white text-black shadow'
                        : 'text-white/75 hover:text-white'
                    }`}
                  >
                    {mode === 'all' ? '全部' : mode === 'video' ? '视频' : '图集/照片'}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                onToggleShuffle();
                showToast(isShuffled ? '已恢复默认排序' : '已开启随机漫游');
              }}
              title="随机漫游"
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-xs backdrop-blur-md transition ${
                isShuffled
                  ? 'border-rose-400/50 bg-rose-500/25 text-rose-200'
                  : 'border-white/15 bg-black/45 text-white/80 hover:bg-black/70'
              }`}
            >
              <Shuffle className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">随机</span>
            </button>
          </div>

          <div className="pointer-events-auto flex items-center gap-2">
            <span className="rounded-full border border-white/10 bg-black/45 px-2.5 py-1 font-mono text-[11px] text-white/80 backdrop-blur-md">
              {safeIndex + 1} / {items.length}
            </span>

            <button
              type="button"
              onClick={() => {
                setAutoAdvance((v) => {
                  const next = !v;
                  showToast(next ? '已开启播完自动下一个' : '已切换为单曲循环');
                  return next;
                });
              }}
              title={autoAdvance ? '自动连播下一个' : '单曲循环'}
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1.5 text-xs backdrop-blur-md transition ${
                autoAdvance
                  ? 'border-rose-400/50 bg-rose-500/25 text-rose-200'
                  : 'border-white/15 bg-black/45 text-white/80 hover:bg-black/70'
              }`}
            >
              <Repeat className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {autoAdvance ? '连播' : '循环'}
              </span>
            </button>

            <button
              type="button"
              onClick={onLockNow}
              title="一键锁屏 (快捷键 L)"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/50 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-md transition hover:border-rose-400/50 hover:bg-rose-500/25"
            >
              <Lock className="h-3.5 w-3.5 text-rose-400" />
              <span className="hidden sm:inline">锁屏</span>
            </button>
          </div>
        </div>
      )}

      {/* PURE MODE EXIT PILL */}
      {pureMode && (
        <button
          type="button"
          onClick={() => setPureMode(false)}
          className="absolute top-4 right-4 z-30 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/50 px-3 py-1.5 text-xs text-white/85 backdrop-blur-md transition hover:bg-black/80"
        >
          <Eye className="h-3.5 w-3.5" />
          退出纯净模式 (H)
        </button>
      )}

      {/* RIGHT FLOATING DOUYIN ACTION RAIL */}
      {!pureMode && (
        <div className="absolute right-3 bottom-14 z-30 flex flex-col items-center gap-3.5 sm:right-5 md:bottom-20 md:gap-4">
          {/* Person Avatar -> Go to Profile */}
          <button
            type="button"
            onClick={() => onOpenPerson(currentItem.personId)}
            title={`进入 ${displayPersonName} 的主页`}
            className="group relative flex flex-col items-center transition active:scale-95"
          >
            <PersonAvatar
              person={currentPerson}
              fallbackName={displayPersonName}
              sizeClass="h-12 w-12"
              ringClass="ring-2 ring-white/80 group-hover:ring-rose-400 transition"
            />
            <span className="-mt-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-rose-500 text-[10px] font-bold text-white shadow ring-2 ring-black">
              Ta
            </span>
          </button>

          {/* Mute / Unmute (Video only) */}
          {currentItem.kind === 'video' && (
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              title="静音切换 (M)"
              className="flex flex-col items-center gap-1 text-white transition active:scale-90"
            >
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-black/40 backdrop-blur-md transition hover:bg-black/60">
                {muted ? (
                  <VolumeX className="h-5 w-5 text-rose-300" />
                ) : (
                  <Volume2 className="h-5 w-5 text-white" />
                )}
              </div>
              <span className="text-[11px] text-white/85 drop-shadow">
                {muted ? '静音' : '声音'}
              </span>
            </button>
          )}

          {/* Fit Mode (Contain vs Cover) */}
          <button
            type="button"
            onClick={() => {
              setFitMode((m) => {
                const next = m === 'contain' ? 'cover' : 'contain';
                showToast(next === 'cover' ? '已切换：全屏铺满' : '已切换：完整画面');
                return next;
              });
            }}
            title="切换画面比例 (F)"
            className="flex flex-col items-center gap-1 text-white transition active:scale-90"
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-black/40 backdrop-blur-md transition hover:bg-black/60">
              {fitMode === 'contain' ? (
                <Maximize2 className="h-5 w-5" />
              ) : (
                <Minimize2 className="h-5 w-5 text-rose-300" />
              )}
            </div>
            <span className="text-[11px] text-white/85 drop-shadow">
              {fitMode === 'contain' ? '完整' : '铺满'}
            </span>
          </button>

          {/* Playback Speed (Video only) */}
          {currentItem.kind === 'video' && (
            <button
              type="button"
              onClick={cycleSpeed}
              title="切换播放倍速"
              className="flex flex-col items-center gap-1 text-white transition active:scale-90"
            >
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-black/40 backdrop-blur-md transition hover:bg-black/60">
                <Gauge className="h-5 w-5" />
              </div>
              <span className="text-[11px] font-mono text-white/85 drop-shadow">
                {playbackRate}x
              </span>
            </button>
          )}

          {/* Pure Cinema Mode */}
          <button
            type="button"
            onClick={() => setPureMode(true)}
            title="纯净观影模式 (H)"
            className="flex flex-col items-center gap-1 text-white transition active:scale-90"
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-black/40 backdrop-blur-md transition hover:bg-black/60">
              <EyeOff className="h-5 w-5" />
            </div>
            <span className="text-[11px] text-white/85 drop-shadow">纯净</span>
          </button>

          {/* Info & Edit */}
          <button
            type="button"
            onClick={openDetailsDrawer}
            title="详情与备注编辑"
            className="flex flex-col items-center gap-1 text-white transition active:scale-90"
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-black/40 backdrop-blur-md transition hover:bg-black/60">
              <Info className="h-5 w-5" />
            </div>
            <span className="text-[11px] text-white/85 drop-shadow">详情</span>
          </button>
        </div>
      )}

      {/* DESKTOP PREV / NEXT FLOATING ARROWS */}
      {!pureMode && items.length > 1 && (
        <div className="pointer-events-none absolute top-1/2 left-5 z-30 hidden -translate-y-1/2 flex-col gap-2.5 md:flex">
          <button
            type="button"
            disabled={safeIndex <= 0}
            onClick={() => animateNavigate(-1)}
            title="上一个 (↑ / W)"
            className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full border border-white/10 bg-black/45 text-white backdrop-blur-md transition hover:bg-black/75 disabled:opacity-25"
          >
            <ChevronUp className="h-5 w-5" />
          </button>
          <button
            type="button"
            disabled={safeIndex >= items.length - 1}
            onClick={() => animateNavigate(1)}
            title="下一个 (↓ / S)"
            className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full border border-white/10 bg-black/45 text-white backdrop-blur-md transition hover:bg-black/75 disabled:opacity-25"
          >
            <ChevronDown className="h-5 w-5" />
          </button>
        </div>
      )}

      {/* BOTTOM-LEFT CAPTION OVERLAY */}
      {!pureMode && (
        <div className="pointer-events-none absolute bottom-11 left-4 right-20 z-20 max-w-lg md:bottom-14 md:left-6">
          <div className="pointer-events-auto inline-flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenPerson(currentItem.personId)}
              className="text-base font-bold tracking-tight text-white drop-shadow transition hover:text-rose-300"
            >
              @{displayPersonName}
            </button>
            <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-medium text-white/90 backdrop-blur-sm">
              {currentItem.kind === 'video' ? (
                <>
                  <Film className="h-2.5 w-2.5" /> 视频
                </>
              ) : currentItem.kind === 'album' ? (
                <>
                  <Layers className="h-2.5 w-2.5 text-rose-300" /> 图集 ·{' '}
                  {currentItem.slides?.length || 0}图
                </>
              ) : (
                <>
                  <ImageIcon className="h-2.5 w-2.5" /> 照片
                </>
              )}
            </span>
            {currentItem.subFolder && (
              <span className="max-w-[140px] truncate rounded-full bg-black/45 px-2 py-0.5 text-[10px] text-zinc-300 backdrop-blur-sm">
                /{currentItem.subFolder}
              </span>
            )}
          </div>
          <p className="mt-1 line-clamp-2 text-sm font-medium text-white/95 drop-shadow">
            {displayTitle}
          </p>
          {currentMeta?.note && (
            <p className="mt-0.5 line-clamp-2 text-xs text-white/75 drop-shadow">
              {currentMeta.note}
            </p>
          )}
          <p className="mt-1.5 hidden text-[11px] text-white/45 md:block">
            滚轮 / ↑↓ 切换 · ←→ 翻图/快进 · 空格 暂停 · F 比例 · H 纯净 · L 锁屏
          </p>
        </div>
      )}

      {/* TRANSIENT TOAST */}
      {toastMsg && (
        <div className="pointer-events-none absolute top-16 left-1/2 z-40 -translate-x-1/2 rounded-full border border-white/15 bg-black/75 px-4 py-1.5 text-xs font-medium text-white shadow-xl backdrop-blur-md">
          {toastMsg}
        </div>
      )}

      {/* DETAILS & EDIT DRAWER */}
      {detailsOpen && (
        <div
          className="fixed inset-0 z-40 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={() => setDetailsOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl border border-white/10 bg-zinc-950 p-5 shadow-2xl sm:rounded-3xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">作品详情与备注</h3>
              <button
                type="button"
                onClick={() => setDetailsOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/5 text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3 text-zinc-300">
                <div className="flex justify-between py-1">
                  <span className="text-zinc-500">归属人物</span>
                  <button
                    type="button"
                    onClick={() => {
                      setDetailsOpen(false);
                      onOpenPerson(currentItem.personId);
                    }}
                    className="font-medium text-rose-400 hover:underline"
                  >
                    @{displayPersonName}
                  </button>
                </div>
                <div className="flex justify-between gap-4 py-1">
                  <span className="shrink-0 text-zinc-500">
                    {currentItem.source === 'hosted' ? '影库路径' : '本地路径'}
                  </span>
                  <span className="truncate font-mono text-[11px] text-zinc-200">
                    {currentItem.relativePath}
                  </span>
                </div>
                {currentItem.kind === 'album' && currentItem.slides?.length && (
                  <div className="flex justify-between py-1">
                    <span className="text-zinc-500">图集内容</span>
                    <span className="text-zinc-200">
                      共 {currentItem.slides.length} 张照片（支持左右滑动）
                    </span>
                  </div>
                )}
                <div className="flex justify-between py-1">
                  <span className="text-zinc-500">文件大小 / 日期</span>
                  <span className="text-zinc-200">
                    {formatBytes(currentItem.size)} ·{' '}
                    {formatDateShort(currentItem.lastModified)}
                  </span>
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-zinc-500">读取方式</span>
                  <span className="text-emerald-400">
                    {currentItem.source === 'hosted'
                      ? '内置线上影库'
                      : currentItem.source === 'fs'
                        ? '本地硬盘直读（未拷贝）'
                        : currentItem.source === 'file'
                          ? '本地目录直读'
                          : currentItem.source === 'idb'
                            ? '浏览器本地上传库'
                            : '内置演示数据'}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-zinc-400">自定义标题（仅保存在本机）</label>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-rose-500"
                />
              </div>

              <div>
                <label className="block text-zinc-400">个人备注</label>
                <textarea
                  rows={2}
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  placeholder="写点想记住的备注..."
                  className="mt-1.5 w-full resize-none rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-rose-500"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={async () => {
                    await onSetPersonAvatarFromMedia(
                      currentItem.personId,
                      currentItem,
                    );
                    showToast(`已将此画面设为 ${displayPersonName} 的头像`);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-zinc-200 hover:bg-white/10"
                >
                  <UserCheck className="h-3.5 w-3.5 text-rose-400" />
                  设为人物头像
                </button>

                {canDeleteCurrent && !confirmDelete && (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-xs text-rose-300 hover:bg-rose-500/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    删除文件
                  </button>
                )}

                {canDeleteCurrent && confirmDelete && (
                  <button
                    type="button"
                    onClick={handleDeleteCurrent}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-2 text-xs font-medium text-white hover:bg-rose-500"
                  >
                    确认永久删除
                  </button>
                )}

                <div className="flex-1" />
                <button
                  type="button"
                  disabled={savingMeta}
                  onClick={handleSaveDetails}
                  className="rounded-xl bg-rose-500 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-400 disabled:opacity-50"
                >
                  {savingMeta ? '保存中...' : '保存'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
