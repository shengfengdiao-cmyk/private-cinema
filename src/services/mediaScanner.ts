import type { MediaItem, MediaKind } from '../types/cinema';

export const UNCATEGORIZED_PERSON_ID = '__uncategorized__';
export const UNCATEGORIZED_PERSON_NAME = '未分类';

const VIDEO_EXTENSIONS = new Set([
  'mp4',
  'webm',
  'mov',
  'm4v',
  'mkv',
  'ogv',
  'ogg',
  '3gp',
]);

const IMAGE_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'webp',
  'gif',
  'avif',
  'bmp',
  'svg',
  'jfif',
]);

const IGNORED_NAMES = new Set([
  '.ds_store',
  'thumbs.db',
  'desktop.ini',
  '@eadir',
  '.trash',
  '.trashes',
  '$recycle.bin',
  'system volume information',
]);

export function getExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0 || dot === fileName.length - 1) return '';
  return fileName.slice(dot + 1).toLowerCase();
}

export function stripExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0) return fileName;
  return fileName.slice(0, dot);
}

export function detectMediaKind(fileName: string, mimeType?: string): MediaKind | null {
  const ext = getExtension(fileName);
  if (VIDEO_EXTENSIONS.has(ext)) return 'video';
  if (IMAGE_EXTENSIONS.has(ext)) return 'image';
  if (mimeType) {
    if (mimeType.startsWith('video/')) return 'video';
    if (mimeType.startsWith('image/')) return 'image';
  }
  return null;
}

export function guessMimeType(fileName: string, fallbackType?: string): string {
  if (fallbackType) return fallbackType;
  const ext = getExtension(fileName);
  const map: Record<string, string> = {
    mp4: 'video/mp4',
    m4v: 'video/mp4',
    webm: 'video/webm',
    mov: 'video/quicktime',
    mkv: 'video/x-matroska',
    ogv: 'video/ogg',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    jfif: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif',
    avif: 'image/avif',
    bmp: 'image/bmp',
    svg: 'image/svg+xml',
  };
  return map[ext] ?? 'application/octet-stream';
}

export function isAvatarFileName(fileName: string, kind: MediaKind): boolean {
  if (kind !== 'image') return false;
  const base = stripExtension(fileName).toLowerCase().trim();
  return base === 'avatar' || base === 'cover' || base === '头像' || base === '封面';
}

function shouldIgnoreEntry(name: string): boolean {
  if (!name || name.startsWith('.') || name.startsWith('~$')) return true;
  return IGNORED_NAMES.has(name.toLowerCase());
}

export interface ScanProgress {
  scannedFiles: number;
  matchedMedia: number;
  currentFolder: string;
}

export interface ScanResult {
  folderName: string;
  items: MediaItem[];
  discoveredPersonFolders: string[];
}

export async function scanDirectoryHandle(
  rootHandle: FileSystemDirectoryHandle,
  onProgress?: (progress: ScanProgress) => void,
): Promise<ScanResult> {
  const items: MediaItem[] = [];
  const discoveredPersonFolders: string[] = [];
  let scannedFiles = 0;

  async function walkSubtree(
    dirHandle: FileSystemDirectoryHandle,
    personId: string,
    personName: string,
    pathParts: string[],
  ): Promise<void> {
    for await (const [entryName, handle] of dirHandle.entries()) {
      if (shouldIgnoreEntry(entryName)) continue;

      if (handle.kind === 'directory') {
        const subDir = handle as FileSystemDirectoryHandle;
        await walkSubtree(subDir, personId, personName, [...pathParts, entryName]);
      } else if (handle.kind === 'file') {
        scannedFiles += 1;
        const fileHandle = handle as FileSystemFileHandle;
        const kind = detectMediaKind(entryName);
        if (!kind) continue;

        try {
          const file = await fileHandle.getFile();
          const relativePath = [...pathParts, entryName].join('/');
          const subFolder =
            pathParts.length > 1 ? pathParts.slice(1).join('/') : undefined;
          const isAvatarFile =
            pathParts.length === 1 && isAvatarFileName(entryName, kind);

          items.push({
            id: `fs:${relativePath}`,
            personId,
            personName,
            fileName: entryName,
            title: stripExtension(entryName),
            relativePath,
            subFolder,
            kind,
            mimeType: guessMimeType(entryName, file.type),
            size: file.size,
            lastModified: file.lastModified,
            source: 'fs',
            fileHandle,
            parentDirHandle: dirHandle,
            isAvatarFile,
          });

          if (onProgress && items.length % 12 === 0) {
            onProgress({
              scannedFiles,
              matchedMedia: items.length,
              currentFolder: personName,
            });
          }
        } catch {
          // Skip unreadable files gracefully
        }
      }
    }
  }

  for await (const [entryName, handle] of rootHandle.entries()) {
    if (shouldIgnoreEntry(entryName)) continue;

    if (handle.kind === 'directory') {
      const personDir = handle as FileSystemDirectoryHandle;
      discoveredPersonFolders.push(entryName);
      onProgress?.({
        scannedFiles,
        matchedMedia: items.length,
        currentFolder: entryName,
      });
      await walkSubtree(personDir, entryName, entryName, [entryName]);
    } else if (handle.kind === 'file') {
      scannedFiles += 1;
      const fileHandle = handle as FileSystemFileHandle;
      const kind = detectMediaKind(entryName);
      if (!kind) continue;
      try {
        const file = await fileHandle.getFile();
        items.push({
          id: `fs:${entryName}`,
          personId: UNCATEGORIZED_PERSON_ID,
          personName: UNCATEGORIZED_PERSON_NAME,
          fileName: entryName,
          title: stripExtension(entryName),
          relativePath: entryName,
          kind,
          mimeType: guessMimeType(entryName, file.type),
          size: file.size,
          lastModified: file.lastModified,
          source: 'fs',
          fileHandle,
          parentDirHandle: rootHandle,
        });
      } catch {
        // skip
      }
    }
  }

  items.sort((a, b) => b.lastModified - a.lastModified);

  onProgress?.({
    scannedFiles,
    matchedMedia: items.length,
    currentFolder: rootHandle.name,
  });

  return {
    folderName: rootHandle.name,
    items,
    discoveredPersonFolders,
  };
}

export function parseWebkitDirectoryFiles(fileList: FileList | File[]): ScanResult {
  const files = Array.from(fileList);
  const items: MediaItem[] = [];
  const personFolderSet = new Set<string>();
  let folderName = '本地文件夹';

  for (const file of files) {
    const rawPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    const parts = rawPath.split('/').filter(Boolean);
    if (parts.length > 1 && folderName === '本地文件夹') {
      folderName = parts[0];
    }

    const fileName = parts[parts.length - 1] || file.name;
    if (shouldIgnoreEntry(fileName)) continue;

    const kind = detectMediaKind(fileName, file.type);
    if (!kind) continue;

    // parts = [rootFolder, personFolder, ...sub, fileName]
    let personId = UNCATEGORIZED_PERSON_ID;
    let personName = UNCATEGORIZED_PERSON_NAME;
    let relativePath = fileName;
    let subFolder: string | undefined;
    let isAvatarFile = false;

    if (parts.length >= 3) {
      personId = parts[1];
      personName = parts[1];
      personFolderSet.add(personId);
      relativePath = parts.slice(1).join('/');
      if (parts.length > 3) {
        subFolder = parts.slice(2, -1).join('/');
      }
      isAvatarFile = parts.length === 3 && isAvatarFileName(fileName, kind);
    } else if (parts.length === 2) {
      relativePath = parts[1];
    }

    items.push({
      id: `file:${relativePath}`,
      personId,
      personName,
      fileName,
      title: stripExtension(fileName),
      relativePath,
      subFolder,
      kind,
      mimeType: guessMimeType(fileName, file.type),
      size: file.size,
      lastModified: file.lastModified,
      source: 'file',
      file,
      isAvatarFile,
    });
  }

  items.sort((a, b) => b.lastModified - a.lastModified);

  return {
    folderName,
    items,
    discoveredPersonFolders: Array.from(personFolderSet),
  };
}

export function sanitizeFolderName(name: string): string {
  return name
    .trim()
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\.+$/, '')
    .trim();
}

export async function verifyHandlePermission(
  handle: FileSystemDirectoryHandle,
  mode: 'read' | 'readwrite',
  requestIfNeeded: boolean,
): Promise<boolean> {
  try {
    if (handle.queryPermission) {
      const current = await handle.queryPermission({ mode });
      if (current === 'granted') return true;
      if (requestIfNeeded && handle.requestPermission) {
        const next = await handle.requestPermission({ mode });
        return next === 'granted';
      }
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function resolveUniqueFileName(
  dirHandle: FileSystemDirectoryHandle,
  originalName: string,
): Promise<string> {
  const safeBase = stripExtension(originalName).replace(/[\\/:*?"<>|]/g, '_') || 'media';
  const ext = getExtension(originalName);
  const suffix = ext ? `.${ext}` : '';

  let candidate = `${safeBase}${suffix}`;
  let index = 1;
  while (index < 1000) {
    try {
      await dirHandle.getFileHandle(candidate, { create: false });
      candidate = `${safeBase} (${index})${suffix}`;
      index += 1;
    } catch {
      return candidate;
    }
  }
  return `${safeBase}_${Date.now()}${suffix}`;
}

export async function writeFilesToLocalFolder(
  rootHandle: FileSystemDirectoryHandle,
  personFolderName: string,
  files: File[],
): Promise<MediaItem[]> {
  const targetDir =
    personFolderName === UNCATEGORIZED_PERSON_ID
      ? rootHandle
      : await rootHandle.getDirectoryHandle(sanitizeFolderName(personFolderName), {
          create: true,
        });

  const written: MediaItem[] = [];

  for (const file of files) {
    const kind = detectMediaKind(file.name, file.type);
    if (!kind) continue;

    const finalName = await resolveUniqueFileName(targetDir, file.name);
    const fileHandle = await targetDir.getFileHandle(finalName, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(file);
    await writable.close();

    const personId =
      personFolderName === UNCATEGORIZED_PERSON_ID
        ? UNCATEGORIZED_PERSON_ID
        : sanitizeFolderName(personFolderName);
    const personName =
      personId === UNCATEGORIZED_PERSON_ID ? UNCATEGORIZED_PERSON_NAME : personId;
    const relativePath =
      personId === UNCATEGORIZED_PERSON_ID ? finalName : `${personId}/${finalName}`;

    written.push({
      id: `fs:${relativePath}`,
      personId,
      personName,
      fileName: finalName,
      title: stripExtension(finalName),
      relativePath,
      kind,
      mimeType: guessMimeType(finalName, file.type),
      size: file.size,
      lastModified: file.lastModified || Date.now(),
      source: 'fs',
      fileHandle,
      parentDirHandle: targetDir,
      isAvatarFile: isAvatarFileName(finalName, kind),
    });
  }

  return written;
}

export async function deleteLocalMediaFile(item: MediaItem): Promise<boolean> {
  if (item.source !== 'fs' || !item.parentDirHandle) return false;
  try {
    await item.parentDirHandle.removeEntry(item.fileName);
    return true;
  } catch {
    return false;
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function formatDuration(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatDateShort(timestamp: number): string {
  if (!timestamp) return '';
  const d = new Date(timestamp);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}
