import { useEffect, useState } from 'react';
import type { PersonSummary } from '../types/cinema';
import { getOrCreateThumbnail } from '../services/mediaUrlCache';

const GRADIENTS = [
  'from-rose-500 via-pink-600 to-fuchsia-700',
  'from-amber-500 via-orange-600 to-rose-700',
  'from-violet-500 via-purple-600 to-indigo-700',
  'from-cyan-500 via-sky-600 to-blue-700',
  'from-emerald-500 via-teal-600 to-cyan-700',
  'from-pink-500 via-rose-600 to-red-700',
];

function pickGradient(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return GRADIENTS[hash % GRADIENTS.length];
}

interface PersonAvatarProps {
  person?: PersonSummary | null;
  fallbackName?: string;
  sizeClass?: string;
  textClass?: string;
  ringClass?: string;
}

export function PersonAvatar({
  person,
  fallbackName = '?',
  sizeClass = 'h-12 w-12',
  textClass = 'text-base',
  ringClass = 'ring-2 ring-white/25',
}: PersonAvatarProps) {
  const [thumbState, setThumbState] = useState<{ id: string; url: string } | null>(
    null,
  );
  const name = person?.name || fallbackName;
  const avatarMedia = person?.avatarMedia;
  const directThumb =
    person?.avatarDataUrl ||
    avatarMedia?.thumbUrl ||
    (avatarMedia?.kind === 'album'
      ? (avatarMedia.slides?.[0]?.thumbUrl ?? avatarMedia.slides?.[0]?.url ?? null)
      : null) ||
    null;

  useEffect(() => {
    if (directThumb || !avatarMedia) {
      return;
    }
    let cancelled = false;
    getOrCreateThumbnail(avatarMedia)
      .then((res) => {
        if (!cancelled && res?.url) {
          setThumbState({ id: avatarMedia.id, url: res.url });
        }
      })
      .catch(() => {
        // fallback to monogram
      });
    return () => {
      cancelled = true;
    };
  }, [directThumb, avatarMedia]);

  const resolvedThumb =
    avatarMedia && thumbState?.id === avatarMedia.id ? thumbState.url : null;
  const imgSrc = directThumb || resolvedThumb;
  const initial = Array.from(name.trim())[0] || '影';

  return (
    <div
      className={`relative shrink-0 overflow-hidden rounded-full bg-gradient-to-br ${pickGradient(
        name,
      )} ${sizeClass} ${ringClass} flex items-center justify-center font-semibold text-white shadow-lg`}
    >
      {imgSrc ? (
        <img
          src={imgSrc}
          alt={name}
          className="h-full w-full object-cover"
          loading="lazy"
        />
      ) : (
        <span className={textClass}>{initial}</span>
      )}
    </div>
  );
}
