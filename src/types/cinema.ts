export type MediaKind = 'video' | 'image' | 'album';

export interface AlbumSlide {
  url: string;
  thumbUrl?: string;
  width?: number;
  height?: number;
}

export type MediaSource = 'fs' | 'file' | 'idb' | 'demo' | 'hosted';

export type AppTab = 'feed' | 'people' | 'library';

export type FeedFilterMode = 'all' | 'video' | 'image';

export type VideoFitMode = 'contain' | 'cover';

export interface MediaItem {
  /** Stable ID: relative path for FS/file, or `idb:<uuid>` / `demo:<id>` / `hosted:<path>` */
  id: string;
  /** Person identifier (folder name or custom person ID) */
  personId: string;
  /** Display name of the person at scan time */
  personName: string;
  /** Original file name */
  fileName: string;
  /** Display title (without extension by default, overridden by MediaMeta.title) */
  title: string;
  /** Relative path inside root folder, e.g., "林夕/夜景/01.mp4" */
  relativePath: string;
  /** Subfolder path inside person's folder, if any */
  subFolder?: string;
  kind: MediaKind;
  mimeType: string;
  size: number;
  lastModified: number;
  source: MediaSource;
  /** Present when source === 'fs' */
  fileHandle?: FileSystemFileHandle;
  /** Parent directory handle when source === 'fs' (for delete/rename if writable) */
  parentDirHandle?: FileSystemDirectoryHandle;
  /** Present when source === 'file' or 'demo' */
  file?: File | Blob;
  /** Optional direct URL for demo or hosted items */
  staticUrl?: string;
  /** Optional lightweight thumbnail URL for fast grid and avatar rendering */
  thumbUrl?: string;
  /** Ordered image slides when kind === 'album' (Douyin-style horizontal carousel) */
  slides?: AlbumSlide[];
  /** Optional cached duration (seconds) */
  duration?: number;
  /** Optional explicit width/height */
  width?: number;
  height?: number;
  /** True if file looks like an explicit avatar image (avatar.* / cover.*) */
  isAvatarFile?: boolean;
}

export interface MediaMeta {
  id: string;
  customTitle?: string;
  note?: string;
  tags?: string[];
  duration?: number;
  viewCount?: number;
  lastViewedAt?: number;
}

export interface PersonMeta {
  personId: string;
  displayName?: string;
  bio?: string;
  tags?: string[];
  /** Custom avatar data URL (compressed JPEG/WebP) */
  avatarDataUrl?: string;
  /** Or specific media item ID chosen as avatar */
  avatarMediaId?: string;
  pinned?: boolean;
  createdAt?: number;
}

export interface PersonSummary {
  id: string;
  name: string;
  bio: string;
  tags: string[];
  pinned: boolean;
  totalCount: number;
  videoCount: number;
  imageCount: number;
  latestModified: number;
  /** Preferred avatar media item (or explicit avatarDataUrl) */
  avatarDataUrl?: string;
  avatarMedia?: MediaItem;
  /** Up to 3 preview items for cards */
  previewItems: MediaItem[];
}

export interface UploadedMediaRecord {
  id: string;
  personId: string;
  fileName: string;
  kind: MediaKind;
  mimeType: string;
  size: number;
  lastModified: number;
  blob: Blob;
}

export interface ThumbnailRecord {
  key: string; // `${id}:${lastModified}:${size}`
  blob: Blob;
  duration?: number;
  width?: number;
  height?: number;
  updatedAt: number;
}

export interface PrivacyConfig {
  enabled: boolean;
  pinHash: string;
  salt: string;
  pinLength: number;
  autoLockMinutes: number; // 0 = disabled
  lockOnTabHide: boolean;
  disguiseTitle: string;
  hasCompletedSetup: boolean;
}

export interface LibraryStats {
  sourceLabel: string;
  sourceMode:
    | 'none'
    | 'hosted'
    | 'fs-readwrite'
    | 'fs-read'
    | 'webkitdirectory'
    | 'idb-only'
    | 'demo';
  folderName?: string;
  totalMedia: number;
  totalVideos: number;
  totalImages: number;
  totalPeople: number;
  totalSize: number;
  lastScannedAt?: number;
}

export interface FeedContext {
  /** Scope title shown in feed header, e.g., "全部" or person name */
  label: string;
  /** Optional personId when viewing a specific person's feed */
  personId?: string;
  /** Optional explicit ordered list of media IDs (e.g., from profile grid) */
  explicitIds?: string[];
  /** Initial item ID to start playback at */
  startMediaId?: string;
  /** Whether to show a back button returning to previous tab/profile */
  fromSubView?: boolean;
}
