import type {
  MediaMeta,
  PersonMeta,
  ThumbnailRecord,
  UploadedMediaRecord,
} from '../types/cinema';

const DB_NAME = 'private-cinema-vault-v1';
const DB_VERSION = 1;

const STORES = {
  HANDLES: 'handles',
  MEDIA_META: 'mediaMeta',
  PEOPLE_META: 'peopleMeta',
  THUMBNAILS: 'thumbnails',
  UPLOADED: 'uploadedMedia',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORES.HANDLES)) {
        db.createObjectStore(STORES.HANDLES);
      }
      if (!db.objectStoreNames.contains(STORES.MEDIA_META)) {
        db.createObjectStore(STORES.MEDIA_META, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.PEOPLE_META)) {
        db.createObjectStore(STORES.PEOPLE_META, { keyPath: 'personId' });
      }
      if (!db.objectStoreNames.contains(STORES.THUMBNAILS)) {
        db.createObjectStore(STORES.THUMBNAILS, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORES.UPLOADED)) {
        db.createObjectStore(STORES.UPLOADED, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

function txPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// --- Directory Handle Persistence ---

const ROOT_HANDLE_KEY = 'rootDirectoryHandle';

export async function saveRootDirectoryHandle(
  handle: FileSystemDirectoryHandle,
): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORES.HANDLES, 'readwrite');
  await txPromise(tx.objectStore(STORES.HANDLES).put(handle, ROOT_HANDLE_KEY));
}

export async function getSavedRootDirectoryHandle(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const db = await openDB();
    const tx = db.transaction(STORES.HANDLES, 'readonly');
    const result = await txPromise(
      tx.objectStore(STORES.HANDLES).get(ROOT_HANDLE_KEY),
    );
    return (result as FileSystemDirectoryHandle) ?? null;
  } catch {
    return null;
  }
}

export async function clearSavedRootDirectoryHandle(): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORES.HANDLES, 'readwrite');
  await txPromise(tx.objectStore(STORES.HANDLES).delete(ROOT_HANDLE_KEY));
}

// --- Media Metadata (notes, custom titles, durations) ---

export async function getAllMediaMeta(): Promise<Record<string, MediaMeta>> {
  const db = await openDB();
  const tx = db.transaction(STORES.MEDIA_META, 'readonly');
  const rows = (await txPromise(
    tx.objectStore(STORES.MEDIA_META).getAll(),
  )) as MediaMeta[];
  const map: Record<string, MediaMeta> = {};
  for (const row of rows) {
    map[row.id] = row;
  }
  return map;
}

export async function saveMediaMeta(meta: MediaMeta): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORES.MEDIA_META, 'readwrite');
  await txPromise(tx.objectStore(STORES.MEDIA_META).put(meta));
}

export async function deleteMediaMeta(id: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORES.MEDIA_META, 'readwrite');
  await txPromise(tx.objectStore(STORES.MEDIA_META).delete(id));
}

// --- People Metadata (bio, nickname, custom avatar, pinned) ---

export async function getAllPeopleMeta(): Promise<Record<string, PersonMeta>> {
  const db = await openDB();
  const tx = db.transaction(STORES.PEOPLE_META, 'readonly');
  const rows = (await txPromise(
    tx.objectStore(STORES.PEOPLE_META).getAll(),
  )) as PersonMeta[];
  const map: Record<string, PersonMeta> = {};
  for (const row of rows) {
    map[row.personId] = row;
  }
  return map;
}

export async function savePersonMeta(meta: PersonMeta): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORES.PEOPLE_META, 'readwrite');
  await txPromise(tx.objectStore(STORES.PEOPLE_META).put(meta));
}

export async function deletePersonMeta(personId: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORES.PEOPLE_META, 'readwrite');
  await txPromise(tx.objectStore(STORES.PEOPLE_META).delete(personId));
}

// --- Cached Thumbnails ---

export async function getThumbnail(key: string): Promise<ThumbnailRecord | null> {
  try {
    const db = await openDB();
    const tx = db.transaction(STORES.THUMBNAILS, 'readonly');
    const row = await txPromise(tx.objectStore(STORES.THUMBNAILS).get(key));
    return (row as ThumbnailRecord) ?? null;
  } catch {
    return null;
  }
}

export async function saveThumbnail(record: ThumbnailRecord): Promise<void> {
  try {
    const db = await openDB();
    const tx = db.transaction(STORES.THUMBNAILS, 'readwrite');
    await txPromise(tx.objectStore(STORES.THUMBNAILS).put(record));
  } catch {
    // Ignore quota errors on thumbnail cache
  }
}

export async function clearThumbnailCache(): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORES.THUMBNAILS, 'readwrite');
  await txPromise(tx.objectStore(STORES.THUMBNAILS).clear());
}

// --- Browser-Uploaded Media (Fallback when FS is not writable / mobile) ---

export async function getAllUploadedMedia(): Promise<UploadedMediaRecord[]> {
  const db = await openDB();
  const tx = db.transaction(STORES.UPLOADED, 'readonly');
  return (await txPromise(
    tx.objectStore(STORES.UPLOADED).getAll(),
  )) as UploadedMediaRecord[];
}

export async function saveUploadedMedia(
  record: UploadedMediaRecord,
): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORES.UPLOADED, 'readwrite');
  await txPromise(tx.objectStore(STORES.UPLOADED).put(record));
}

export async function deleteUploadedMedia(id: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORES.UPLOADED, 'readwrite');
  await txPromise(tx.objectStore(STORES.UPLOADED).delete(id));
}

export async function clearAllUploadedMedia(): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORES.UPLOADED, 'readwrite');
  await txPromise(tx.objectStore(STORES.UPLOADED).clear());
}
