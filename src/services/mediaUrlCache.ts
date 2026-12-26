import type { MediaItem } from '../types/cinema';
import { getThumbnail, saveThumbnail } from './idb';

interface CachedUrlEntry {
  url: string;
  refCount: number;
  lastUsed: number;
  isBlobUrl: boolean;
}

const MAX_ACTIVE_MEDIA_URLS = 32;
const mediaUrlPool = new Map<string, CachedUrlEntry>();
const pendingLoads = new Map<string, Promise<string>>();

function evictMediaUrlsIfNeeded(): void {
  if (mediaUrlPool.size <= MAX_ACTIVE_MEDIA_URLS) return;
  const candidates = Array.from(mediaUrlPool.entries())
    .filter(([, entry]) => entry.refCount <= 0)
    .sort((a, b) => a[1].lastUsed - b[1].lastUsed);

  for (const [key, entry] of candidates) {
    if (mediaUrlPool.size <= MAX_ACTIVE_MEDIA_URLS - 6) break;
    if (entry.isBlobUrl) {
      URL.revokeObjectURL(entry.url);
    }
    mediaUrlPool.delete(key);
  }
}

async function resolveBlobForItem(item: MediaItem): Promise<Blob | null> {
  if (item.source === 'fs' && item.fileHandle) {
    return await item.fileHandle.getFile();
  }
  if (item.file) {
    return item.file;
  }
  return null;
}

export async function acquireMediaUrl(item: MediaItem): Promise<string> {
  if (item.staticUrl) return item.staticUrl;

  const existing = mediaUrlPool.get(item.id);
  if (existing) {
    existing.refCount += 1;
    existing.lastUsed = Date.now();
    return existing.url;
  }

  let promise = pendingLoads.get(item.id);
  if (!promise) {
    promise = (async () => {
      const blob = await resolveBlobForItem(item);
      if (!blob) throw new Error(`无法读取媒体文件: ${item.fileName}`);
      const url = URL.createObjectURL(blob);
      mediaUrlPool.set(item.id, {
        url,
        refCount: 0,
        lastUsed: Date.now(),
        isBlobUrl: true,
      });
      return url;
    })();
    pendingLoads.set(item.id, promise);
  }

  try {
    const url = await promise;
    const entry = mediaUrlPool.get(item.id);
    if (entry) {
      entry.refCount += 1;
      entry.lastUsed = Date.now();
    }
    evictMediaUrlsIfNeeded();
    return url;
  } finally {
    pendingLoads.delete(item.id);
  }
}

export function releaseMediaUrl(id: string): void {
  const entry = mediaUrlPool.get(id);
  if (!entry) return;
  entry.refCount = Math.max(0, entry.refCount - 1);
  entry.lastUsed = Date.now();
  evictMediaUrlsIfNeeded();
}

export function revokeAllMediaUrls(): void {
  for (const entry of mediaUrlPool.values()) {
    if (entry.isBlobUrl) URL.revokeObjectURL(entry.url);
  }
  mediaUrlPool.clear();
  for (const url of thumbUrlCache.values()) {
    URL.revokeObjectURL(url);
  }
  thumbUrlCache.clear();
  warmedImageUrls.clear();
  decodedImageUrls.clear();
}

// --- Proactive Feed Lookahead Preloading & Async Decode ---

const MAX_WARMED_IMAGES = 64;
const warmedImageUrls = new Set<string>();
const decodedImageUrls = new Set<string>();

function trimSet(set: Set<string>, maxSize: number): void {
  if (set.size <= maxSize) return;
  const excess = set.size - Math.floor(maxSize * 0.75);
  let removed = 0;
  for (const key of set) {
    set.delete(key);
    removed += 1;
    if (removed >= excess) break;
  }
}

export function isImageDecoded(url?: string | null): boolean {
  return Boolean(url && decodedImageUrls.has(url));
}

export function markImageDecoded(url?: string | null): void {
  if (!url) return;
  decodedImageUrls.add(url);
  trimSet(decodedImageUrls, MAX_WARMED_IMAGES);
}

export function warmImageUrl(url?: string | null): void {
  if (!url || warmedImageUrls.has(url)) return;
  warmedImageUrls.add(url);
  trimSet(warmedImageUrls, MAX_WARMED_IMAGES);

  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  if (typeof img.decode === 'function') {
    img
      .decode()
      .then(() => markImageDecoded(url))
      .catch(() => {
        // Ignore decode errors for aborted/unsupported images
      });
  } else {
    img.onload = () => markImageDecoded(url);
  }
}

export function prefetchMediaItem(
  item: MediaItem | null | undefined,
  priority: 'high' | 'low' = 'high',
): void {
  if (!item) return;

  // Always warm lightweight poster/thumbnail first for instant paint
  if (item.thumbUrl) {
    warmImageUrl(item.thumbUrl);
  }

  if (item.kind === 'album' && item.slides?.length) {
    const first = item.slides[0];
    if (first.thumbUrl) warmImageUrl(first.thumbUrl);
    if (priority === 'high') {
      warmImageUrl(first.url);
      if (item.slides[1]?.thumbUrl) {
        warmImageUrl(item.slides[1].thumbUrl);
      }
    }
    return;
  }

  if (item.kind === 'image') {
    if (item.staticUrl) {
      if (priority === 'high' || !item.thumbUrl) {
        warmImageUrl(item.staticUrl);
      }
      return;
    }
    // Local FS/IDB image: warm Object URL into LRU pool without leaking refCount
    void acquireMediaUrl(item)
      .then((url) => {
        if (priority === 'high') warmImageUrl(url);
        releaseMediaUrl(item.id);
      })
      .catch(() => {});
    return;
  }

  // Video: warm local Object URL if needed (hosted video poster already warmed above;
  // video bytes for slot === 1 are warmed by <video preload="auto"> in FeedSlide)
  if (!item.staticUrl) {
    void acquireMediaUrl(item)
      .then(() => releaseMediaUrl(item.id))
      .catch(() => {});
  }
}

// --- Thumbnail Generation & Caching ---

export interface ThumbnailResult {
  url: string;
  duration?: number;
  width?: number;
  height?: number;
}

const thumbUrlCache = new Map<string, string>();
const thumbDurationCache = new Map<string, number>();
const pendingThumbnails = new Map<string, Promise<ThumbnailResult | null>>();

const MAX_CONCURRENT_THUMB_JOBS = 3;
let activeThumbJobs = 0;
const thumbQueue: Array<() => void> = [];

function scheduleThumbJob<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const run = () => {
      activeThumbJobs += 1;
      fn()
        .then(resolve, reject)
        .finally(() => {
          activeThumbJobs -= 1;
          const next = thumbQueue.shift();
          if (next) next();
        });
    };
    if (activeThumbJobs < MAX_CONCURRENT_THUMB_JOBS) {
      run();
    } else {
      thumbQueue.push(run);
    }
  });
}

function getThumbKey(item: MediaItem): string {
  return `${item.id}:${item.lastModified}:${item.size}`;
}

async function generateImageThumbnail(
  blob: Blob,
): Promise<{ blob: Blob; width: number; height: number } | null> {
  const tempUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.decoding = 'async';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load failed'));
      el.src = tempUrl;
    });

    const maxEdge = 440;
    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, width, height);

    const thumbBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.78),
    );
    if (!thumbBlob) return null;
    return { blob: thumbBlob, width: img.naturalWidth, height: img.naturalHeight };
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(tempUrl);
  }
}

async function generateVideoThumbnail(
  blob: Blob,
): Promise<{ blob: Blob; duration: number; width: number; height: number } | null> {
  const tempUrl = URL.createObjectURL(blob);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';

  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('Video metadata timeout')), 8000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timeout);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timeout);
        reject(new Error('Video decode error'));
      };
      video.src = tempUrl;
    });

    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    const seekTime = duration > 1.2 ? Math.min(1.2, duration * 0.15) : Math.min(0.15, duration * 0.5);

    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('Video seek timeout')), 8000);
      const finish = () => {
        window.clearTimeout(timeout);
        resolve();
      };
      video.onseeked = finish;
      video.onloadeddata = () => {
        if (seekTime <= 0.05) finish();
      };
      video.onerror = () => {
        window.clearTimeout(timeout);
        reject(new Error('Video seek error'));
      };
      try {
        video.currentTime = seekTime;
      } catch {
        finish();
      }
    });

    const vw = video.videoWidth || 480;
    const vh = video.videoHeight || 640;
    const maxEdge = 440;
    const scale = Math.min(1, maxEdge / Math.max(vw, vh));
    const width = Math.max(1, Math.round(vw * scale));
    const height = Math.max(1, Math.round(vh * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, width, height);

    const thumbBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.78),
    );
    if (!thumbBlob) return null;
    return { blob: thumbBlob, duration, width: vw, height: vh };
  } catch {
    return null;
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(tempUrl);
  }
}

export async function getOrCreateThumbnail(
  item: MediaItem,
): Promise<ThumbnailResult | null> {
  if (item.thumbUrl) {
    return {
      url: item.thumbUrl,
      duration: item.duration,
      width: item.width,
      height: item.height,
    };
  }

  if (item.kind === 'album' && item.slides?.length) {
    const first = item.slides[0];
    return {
      url: first.thumbUrl || first.url,
      width: first.width ?? item.width,
      height: first.height ?? item.height,
    };
  }

  if (item.staticUrl && (item.kind === 'image' || item.kind === 'album')) {
    return {
      url: item.staticUrl,
      duration: item.duration,
      width: item.width,
      height: item.height,
    };
  }

  const key = getThumbKey(item);
  const memUrl = thumbUrlCache.get(key);
  if (memUrl) {
    return { url: memUrl, duration: thumbDurationCache.get(key) ?? item.duration };
  }

  const existingPromise = pendingThumbnails.get(key);
  if (existingPromise) return existingPromise;

  const job = scheduleThumbJob(async (): Promise<ThumbnailResult | null> => {
    // 1. Check IndexedDB cache first (not for demo items)
    if (item.source !== 'demo') {
      const cached = await getThumbnail(key);
      if (cached) {
        const url = URL.createObjectURL(cached.blob);
        thumbUrlCache.set(key, url);
        if (cached.duration) thumbDurationCache.set(key, cached.duration);
        return {
          url,
          duration: cached.duration,
          width: cached.width,
          height: cached.height,
        };
      }
    }

    // 2. Generate thumbnail from file blob
    const blob = await resolveBlobForItem(item);
    if (!blob) return null;

    if (item.kind === 'image') {
      const generated = await generateImageThumbnail(blob);
      if (!generated) return null;
      if (item.source !== 'demo') {
        await saveThumbnail({
          key,
          blob: generated.blob,
          width: generated.width,
          height: generated.height,
          updatedAt: Date.now(),
        });
      }
      const url = URL.createObjectURL(generated.blob);
      thumbUrlCache.set(key, url);
      return { url, width: generated.width, height: generated.height };
    }

    const generated = await generateVideoThumbnail(blob);
    if (!generated) return null;
    if (item.source !== 'demo') {
      await saveThumbnail({
        key,
        blob: generated.blob,
        duration: generated.duration,
        width: generated.width,
        height: generated.height,
        updatedAt: Date.now(),
      });
    }
    const url = URL.createObjectURL(generated.blob);
    thumbUrlCache.set(key, url);
    if (generated.duration) thumbDurationCache.set(key, generated.duration);
    return {
      url,
      duration: generated.duration,
      width: generated.width,
      height: generated.height,
    };
  }).finally(() => {
    pendingThumbnails.delete(key);
  });

  pendingThumbnails.set(key, job);
  return job;
}
