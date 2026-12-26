import type { AlbumSlide, MediaItem, MediaKind, PersonMeta } from '../types/cinema';
import {
  buildGateMediaUrl,
  clearGateSession,
  isMediaGateEnabled,
} from './mediaGate';
import { guessMimeType, stripExtension } from './mediaScanner';

export interface HostedManifestPerson {
  id: string;
  name?: string;
  bio?: string;
  tags?: string[];
  avatarUrl?: string;
  avatar?: string;
  pinned?: boolean;
}

export interface HostedManifestSlide {
  url?: string;
  thumbUrl?: string;
  cover?: string;
  width?: number;
  height?: number;
}

export interface HostedManifestItem {
  id: string;
  personId: string;
  personName?: string;
  fileName?: string;
  title?: string;
  relativePath?: string;
  subFolder?: string;
  kind: MediaKind;
  mimeType?: string;
  size?: number;
  lastModified?: number;
  url?: string;
  thumbUrl?: string;
  cover?: string;
  width?: number;
  height?: number;
  duration?: number;
  slides?: HostedManifestSlide[];
}

export interface HostedManifest {
  version?: number;
  generatedAt?: string;
  people?: HostedManifestPerson[];
  items?: HostedManifestItem[];
}

export interface HostedLibraryResult {
  items: MediaItem[];
  peopleMeta: Record<string, PersonMeta>;
  generatedAt?: string;
  unauthorized?: boolean;
}

const LOCAL_MANIFEST_URL = './media/manifest.json';

function isValidKind(value: unknown): value is MediaKind {
  return value === 'image' || value === 'video' || value === 'album';
}

function normalizeOptionalString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function normalizePositiveNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : undefined;
}

function parseAlbumSlides(
  rawSlides: unknown,
  resolveUrl: (raw?: string) => string | undefined,
): AlbumSlide[] {
  if (!Array.isArray(rawSlides)) return [];
  const parsed: AlbumSlide[] = [];
  for (const slide of rawSlides) {
    if (!slide || typeof slide !== 'object') continue;
    const candidate = slide as HostedManifestSlide;
    const url = resolveUrl(normalizeOptionalString(candidate.url));
    if (!url) continue;
    parsed.push({
      url,
      thumbUrl: resolveUrl(
        normalizeOptionalString(candidate.thumbUrl) ??
          normalizeOptionalString(candidate.cover),
      ),
      width: normalizePositiveNumber(candidate.width),
      height: normalizePositiveNumber(candidate.height),
    });
  }
  return parsed;
}

export async function loadHostedLibrary(options?: {
  token?: string | null;
}): Promise<HostedLibraryResult> {
  const gateActive = isMediaGateEnabled();
  const token = options?.token?.trim() || null;

  if (gateActive && !token) {
    return { items: [], peopleMeta: {} };
  }

  const manifestUrl =
    gateActive && token
      ? buildGateMediaUrl('manifest.json', token)
      : LOCAL_MANIFEST_URL;

  const resolveUrl = (raw?: string): string | undefined => {
    if (!raw) return undefined;
    return gateActive && token ? buildGateMediaUrl(raw, token) : raw;
  };

  try {
    const response = await fetch(manifestUrl, {
      cache: gateActive ? 'no-store' : 'no-cache',
    });
    if (response.status === 401 && gateActive) {
      clearGateSession();
      return { items: [], peopleMeta: {}, unauthorized: true };
    }
    if (!response.ok) {
      return { items: [], peopleMeta: {} };
    }

    const raw: unknown = await response.json();
    if (!raw || typeof raw !== 'object') {
      return { items: [], peopleMeta: {} };
    }

    const manifest = raw as HostedManifest;
    const peopleMeta: Record<string, PersonMeta> = {};

    if (Array.isArray(manifest.people)) {
      for (const person of manifest.people) {
        if (!person || typeof person !== 'object') continue;
        const personId = normalizeOptionalString(person.id);
        if (!personId) continue;

        const tags = Array.isArray(person.tags)
          ? person.tags
              .map((t) => normalizeOptionalString(t))
              .filter((t): t is string => Boolean(t))
          : undefined;

        peopleMeta[personId] = {
          personId,
          displayName: normalizeOptionalString(person.name) ?? personId,
          bio: typeof person.bio === 'string' ? person.bio : undefined,
          tags,
          avatarDataUrl: resolveUrl(
            normalizeOptionalString(person.avatarUrl) ??
              normalizeOptionalString(person.avatar),
          ),
          pinned: typeof person.pinned === 'boolean' ? person.pinned : undefined,
        };
      }
    }

    const items: MediaItem[] = [];
    if (Array.isArray(manifest.items)) {
      for (const entry of manifest.items) {
        if (!entry || typeof entry !== 'object') continue;
        const id = normalizeOptionalString(entry.id);
        const personId = normalizeOptionalString(entry.personId);
        if (!id || !personId || !isValidKind(entry.kind)) {
          continue;
        }

        const rawEntryUrl = normalizeOptionalString(entry.url);
        const parsedSlides =
          entry.kind === 'album' ? parseAlbumSlides(entry.slides, resolveUrl) : [];
        const rawFirstSlideUrl =
          entry.kind === 'album' && Array.isArray(entry.slides)
            ? normalizeOptionalString(entry.slides[0]?.url)
            : undefined;
        const inferredNameSource = rawEntryUrl ?? rawFirstSlideUrl ?? id;
        const inferredFileName =
          inferredNameSource.split('/').filter(Boolean).pop() ?? id;
        const fileName =
          normalizeOptionalString(entry.fileName) ?? inferredFileName;

        const entryUrl = resolveUrl(rawEntryUrl);

        let resolvedKind: MediaKind = entry.kind;
        let resolvedUrl = entryUrl;
        let resolvedThumbUrl = resolveUrl(
          normalizeOptionalString(entry.thumbUrl) ??
            normalizeOptionalString(entry.cover),
        );
        let resolvedWidth = normalizePositiveNumber(entry.width);
        let resolvedHeight = normalizePositiveNumber(entry.height);
        let resolvedSlides: AlbumSlide[] | undefined;

        if (entry.kind === 'album') {
          if (parsedSlides.length >= 2) {
            resolvedSlides = parsedSlides;
            resolvedUrl = resolvedUrl ?? parsedSlides[0].url;
            resolvedThumbUrl = resolvedThumbUrl ?? parsedSlides[0].thumbUrl;
            resolvedWidth = resolvedWidth ?? parsedSlides[0].width;
            resolvedHeight = resolvedHeight ?? parsedSlides[0].height;
          } else if (parsedSlides.length === 1) {
            // Gracefully downgrade single-slide albums to standard photos
            resolvedKind = 'image';
            resolvedUrl = parsedSlides[0].url;
            resolvedThumbUrl = resolvedThumbUrl ?? parsedSlides[0].thumbUrl;
            resolvedWidth = resolvedWidth ?? parsedSlides[0].width;
            resolvedHeight = resolvedHeight ?? parsedSlides[0].height;
          } else {
            // Gracefully downgrade empty-slides album if cover URL is valid
            resolvedKind = 'image';
          }
        }

        if (!resolvedUrl) {
          continue;
        }

        const personName =
          normalizeOptionalString(entry.personName) ??
          peopleMeta[personId]?.displayName ??
          personId;
        const subFolder = normalizeOptionalString(entry.subFolder);
        const relativePath =
          normalizeOptionalString(entry.relativePath) ??
          (subFolder
            ? `${personName}/${subFolder}/${fileName}`
            : `${personName}/${fileName}`);

        items.push({
          id,
          personId,
          personName,
          fileName,
          title: normalizeOptionalString(entry.title) ?? stripExtension(fileName),
          relativePath,
          subFolder,
          kind: resolvedKind,
          mimeType:
            normalizeOptionalString(entry.mimeType) ??
            (resolvedKind === 'album' ? 'image/jpeg' : guessMimeType(fileName)),
          size:
            typeof entry.size === 'number' &&
            Number.isFinite(entry.size) &&
            entry.size >= 0
              ? entry.size
              : 0,
          lastModified:
            typeof entry.lastModified === 'number' &&
            Number.isFinite(entry.lastModified)
              ? entry.lastModified
              : 0,
          source: 'hosted',
          staticUrl: resolvedUrl,
          thumbUrl: resolvedThumbUrl,
          slides: resolvedSlides,
          width: resolvedWidth,
          height: resolvedHeight,
          duration:
            resolvedKind === 'video'
              ? normalizePositiveNumber(entry.duration)
              : undefined,
        });
      }
    }

    return {
      items,
      peopleMeta,
      generatedAt: normalizeOptionalString(manifest.generatedAt),
    };
  } catch {
    return { items: [], peopleMeta: {} };
  }
}
