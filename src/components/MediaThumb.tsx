import { useEffect, useRef, useState } from 'react';
import { Film, Image as ImageIcon, Layers, Play } from 'lucide-react';
import type { MediaItem } from '../types/cinema';
import { formatDuration } from '../services/mediaScanner';
import { getOrCreateThumbnail } from '../services/mediaUrlCache';

interface MediaThumbProps {
  item: MediaItem;
  className?: string;
  showBadges?: boolean;
  onDurationResolved?: (id: string, duration: number) => void;
}

export function MediaThumb({
  item,
  className = '',
  showBadges = true,
  onDurationResolved,
}: MediaThumbProps) {
  const directThumbUrl =
    item.thumbUrl ??
    (item.kind === 'album'
      ? (item.slides?.[0]?.thumbUrl ?? item.slides?.[0]?.url ?? null)
      : null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState(
    () => typeof IntersectionObserver === 'undefined',
  );
  const [thumbState, setThumbState] = useState<{
    id: string;
    url: string | null;
    duration?: number;
    failed: boolean;
  } | null>(null);
  const [imgErrorId, setImgErrorId] = useState<string | null>(null);

  useEffect(() => {
    if (directThumbUrl || inView) return;
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '240px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [directThumbUrl, inView]);

  useEffect(() => {
    if (directThumbUrl || !inView) return;
    let cancelled = false;

    getOrCreateThumbnail(item)
      .then((res) => {
        if (cancelled) return;
        if (res?.url) {
          setThumbState({
            id: item.id,
            url: res.url,
            duration: res.duration,
            failed: false,
          });
          if (res.duration && res.duration > 0) {
            onDurationResolved?.(item.id, res.duration);
          }
        } else {
          setThumbState({ id: item.id, url: null, failed: true });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setThumbState({ id: item.id, url: null, failed: true });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [directThumbUrl, inView, item, onDurationResolved]);

  const matched = thumbState?.id === item.id ? thumbState : null;
  const imgFailed = imgErrorId === item.id;
  const thumbUrl = imgFailed ? null : (directThumbUrl ?? matched?.url ?? null);
  const failed = imgFailed || (matched?.failed ?? false);
  const duration = matched?.duration ?? item.duration;

  return (
    <div
      ref={containerRef}
      className={`relative overflow-hidden bg-zinc-900 select-none ${className}`}
    >
      {thumbUrl ? (
        <img
          src={thumbUrl}
          alt={item.title}
          loading="lazy"
          decoding="async"
          onError={() => setImgErrorId(item.id)}
          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
        />
      ) : failed ? (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-zinc-900 to-zinc-800 text-zinc-500">
          {item.kind === 'video' ? (
            <Film className="h-6 w-6 opacity-70" />
          ) : item.kind === 'album' ? (
            <Layers className="h-6 w-6 opacity-70" />
          ) : (
            <ImageIcon className="h-6 w-6 opacity-70" />
          )}
          <span className="max-w-[85%] truncate px-2 text-[10px] text-zinc-400">
            {item.title}
          </span>
        </div>
      ) : (
        <div className="h-full w-full animate-pulse bg-gradient-to-br from-zinc-900 via-zinc-800/80 to-zinc-900" />
      )}

      {showBadges && (
        <>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/75 via-black/25 to-transparent" />
          <div className="pointer-events-none absolute bottom-1.5 left-1.5 right-1.5 flex items-center justify-between gap-1 text-[11px] font-medium text-white/95">
            {item.kind === 'video' ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-black/50 px-1.5 py-0.5 backdrop-blur-sm">
                <Play className="h-2.5 w-2.5 fill-white" />
                {duration ? formatDuration(duration) : '视频'}
              </span>
            ) : item.kind === 'album' ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-black/55 px-1.5 py-0.5 text-[10px] font-medium text-white/95 backdrop-blur-sm">
                <Layers className="h-2.5 w-2.5 text-rose-300" />
                {item.slides?.length || 0} 图
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-black/45 px-1.5 py-0.5 text-[10px] text-white/85 backdrop-blur-sm">
                <ImageIcon className="h-2.5 w-2.5" />
                图
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}
