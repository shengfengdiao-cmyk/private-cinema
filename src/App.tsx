import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Clapperboard,
  Film,
  HardDrive,
  Lock,
  Plus,
  Users,
} from 'lucide-react';
import type {
  AppTab,
  FeedContext,
  FeedFilterMode,
  LibraryStats,
  MediaItem,
  MediaMeta,
  PersonMeta,
  PersonSummary,
  PrivacyConfig,
  UploadedMediaRecord,
} from './types/cinema';
import {
  clearAllUploadedMedia,
  clearThumbnailCache,
  deleteMediaMeta,
  deleteUploadedMedia,
  getAllMediaMeta,
  getAllPeopleMeta,
  getAllUploadedMedia,
  getSavedRootDirectoryHandle,
  saveMediaMeta,
  savePersonMeta,
  saveRootDirectoryHandle,
  saveUploadedMedia,
} from './services/idb';
import {
  loadPrivacyConfig,
  pauseAllMediaElements,
  savePrivacyConfig,
} from './services/privacyLock';
import {
  deleteLocalMediaFile,
  detectMediaKind,
  guessMimeType,
  parseWebkitDirectoryFiles,
  scanDirectoryHandle,
  stripExtension,
  UNCATEGORIZED_PERSON_ID,
  UNCATEGORIZED_PERSON_NAME,
  verifyHandlePermission,
  writeFilesToLocalFolder,
} from './services/mediaScanner';
import { getOrCreateThumbnail, revokeAllMediaUrls } from './services/mediaUrlCache';
import { generateDemoLibrary } from './services/demoData';
import { loadHostedLibrary } from './services/hostedLibrary';
import {
  authenticateWithGate,
  clearGateSession,
  getStoredGateSession,
  isMediaGateEnabled,
} from './services/mediaGate';
import { LockScreen } from './components/LockScreen';
import { DouyinFeed } from './components/DouyinFeed';
import { PeopleView } from './components/PeopleView';
import { PersonProfileView } from './components/PersonProfileView';
import { LibrarySettingsView } from './components/LibrarySettingsView';
import { UploadModal } from './components/UploadModal';
import { WelcomeConnectView } from './components/WelcomeConnectView';

const DEFAULT_TITLE = '私人影院 · Private Cinema';
const REMOTE_GATE_ACTIVE = isMediaGateEnabled();

function mergePersonMetaMaps(
  base: Record<string, PersonMeta>,
  overrides: Record<string, PersonMeta>,
): Record<string, PersonMeta> {
  const merged: Record<string, PersonMeta> = { ...base };
  for (const [personId, override] of Object.entries(overrides)) {
    const baseEntry = base[personId];
    if (!baseEntry) {
      merged[personId] = override;
    } else {
      const combined: PersonMeta = { ...baseEntry, ...override, personId };
      if (override.avatarMediaId && !override.avatarDataUrl) {
        combined.avatarDataUrl = undefined;
      }
      merged[personId] = combined;
    }
  }
  return merged;
}

function uploadedRecordToMediaItem(rec: UploadedMediaRecord): MediaItem {
  const personName =
    rec.personId === UNCATEGORIZED_PERSON_ID
      ? UNCATEGORIZED_PERSON_NAME
      : rec.personId;
  return {
    id: rec.id,
    personId: rec.personId,
    personName,
    fileName: rec.fileName,
    title: stripExtension(rec.fileName),
    relativePath: `${personName}/${rec.fileName}`,
    kind: rec.kind,
    mimeType: rec.mimeType,
    size: rec.size,
    lastModified: rec.lastModified,
    source: 'idb',
    file: rec.blob,
  };
}

export default function App() {
  const remoteGateActive = REMOTE_GATE_ACTIVE;

  // --- Security & Lock State ---
  const [privacyConfig, setPrivacyConfig] = useState<PrivacyConfig>(() =>
    loadPrivacyConfig(),
  );
  const [gateToken, setGateToken] = useState<string | null>(() =>
    remoteGateActive ? (getStoredGateSession()?.token ?? null) : null,
  );
  const [isLocked, setIsLocked] = useState<boolean>(() => {
    if (remoteGateActive) {
      return !getStoredGateSession();
    }
    const cfg = loadPrivacyConfig();
    return cfg.enabled && Boolean(cfg.pinHash);
  });
  const [showPinSetup, setShowPinSetup] = useState<boolean>(() => {
    if (remoteGateActive) return false;
    const cfg = loadPrivacyConfig();
    return !cfg.hasCompletedSetup;
  });

  // --- Navigation & View State ---
  const [activeTab, setActiveTab] = useState<AppTab>('feed');
  const [selectedPersonId, setSelectedPersonId] = useState<string | null>(null);
  const [previousViewBeforeSubFeed, setPreviousViewBeforeSubFeed] = useState<{
    tab: AppTab;
    personId: string | null;
  } | null>(null);

  // --- Media Library State ---
  const [rootDirHandle, setRootDirHandle] =
    useState<FileSystemDirectoryHandle | null>(null);
  const [canWriteLocal, setCanWriteLocal] = useState(false);
  const [savedFolderName, setSavedFolderName] = useState<string | null>(null);
  const [needsReconnect, setNeedsReconnect] = useState(false);
  const [sourceMode, setSourceMode] = useState<LibraryStats['sourceMode']>('none');
  const [folderName, setFolderName] = useState<string | undefined>(undefined);
  const [lastScannedAt, setLastScannedAt] = useState<number | undefined>(undefined);
  const [isScanning, setIsScanning] = useState(false);
  const [scanStatusText, setScanStatusText] = useState('');

  const [diskItems, setDiskItems] = useState<MediaItem[]>([]);
  const [discoveredFolderNames, setDiscoveredFolderNames] = useState<string[]>([]);
  const [hostedItems, setHostedItems] = useState<MediaItem[]>([]);
  const [hostedPeopleMeta, setHostedPeopleMeta] = useState<Record<string, PersonMeta>>({});
  const [isHostedLoading, setIsHostedLoading] = useState<boolean>(() =>
    remoteGateActive ? Boolean(getStoredGateSession()) : true,
  );
  const [uploadedItems, setUploadedItems] = useState<MediaItem[]>([]);
  const [demoItems, setDemoItems] = useState<MediaItem[]>([]);
  const [demoPeopleMeta, setDemoPeopleMeta] = useState<Record<string, PersonMeta>>({});
  const [isDemoMode, setIsDemoMode] = useState(false);

  const [mediaMetaMap, setMediaMetaMap] = useState<Record<string, MediaMeta>>({});
  const [peopleMetaMap, setPeopleMetaMap] = useState<Record<string, PersonMeta>>({});

  // --- Feed State ---
  const [feedContext, setFeedContext] = useState<FeedContext>({
    label: '全部',
    fromSubView: false,
  });
  const [filterMode, setFilterMode] = useState<FeedFilterMode>('all');
  const [isShuffled, setIsShuffled] = useState(true);
  const [shuffleOrder, setShuffleOrder] = useState<string[]>([]);
  const [feedIndex, setFeedIndex] = useState(0);
  const [feedPureMode, setFeedPureMode] = useState(false);
  // Zoom past 1x auto-enters pure mode (layered over manual feedPureMode);
  // kept out of the back-swipe nav stack so zooming doesn't add history steps.
  const [feedZoomed, setFeedZoomed] = useState(false);

  // --- Upload Modal State ---
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadInitialPersonId, setUploadInitialPersonId] = useState<
    string | undefined
  >(undefined);

  // --- Global Toast ---
  const [globalToast, setGlobalToast] = useState<string | null>(null);
  const lastActivityRef = useRef<number>(0);

  const supportsDirectoryPicker =
    typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';

  const notify = useCallback((msg: string) => {
    setGlobalToast(msg);
    window.setTimeout(() => {
      setGlobalToast((curr) => (curr === msg ? null : curr));
    }, 2600);
  }, []);

  // --- Document Title Disguise when Locked ---
  useEffect(() => {
    if (isLocked) {
      document.title = privacyConfig.disguiseTitle.trim() || '新标签页';
    } else {
      document.title = DEFAULT_TITLE;
    }
  }, [isLocked, privacyConfig.disguiseTitle]);

  // --- Instant Lock Action (clears remote gate token & hosted media from memory) ---
  const handleLockNow = useCallback(() => {
    pauseAllMediaElements();
    if (remoteGateActive) {
      clearGateSession();
      revokeAllMediaUrls();
      setGateToken(null);
      setHostedItems([]);
      setHostedPeopleMeta({});
      setFeedPureMode(false);
      setFeedZoomed(false);
      setIsLocked(true);
      return;
    }
    if (privacyConfig.enabled) {
      setIsLocked(true);
    } else {
      setShowPinSetup(true);
      notify('请先设置隐私密码，设置后即可随时一键锁屏');
    }
  }, [remoteGateActive, privacyConfig.enabled, notify]);

  const handleRemoteUnlock = useCallback(
    async (
      pin: string,
    ): Promise<{ ok: true } | { ok: false; message: string }> => {
      const res = await authenticateWithGate(pin);
      if (res.ok) {
        setIsHostedLoading(true);
        setGateToken(res.token);
        return { ok: true };
      }
      if (res.reason === 'invalid') {
        return { ok: false, message: '密码不正确，请重试' };
      }
      return { ok: false, message: res.message };
    },
    [],
  );

  // --- Auto-lock on Inactivity & Tab Visibility ---
  useEffect(() => {
    const lockActive = remoteGateActive || privacyConfig.enabled;
    if (!lockActive || isLocked || showPinSetup) return;

    lastActivityRef.current = Date.now();
    const markActive = () => {
      lastActivityRef.current = Date.now();
    };
    const events: Array<keyof WindowEventMap> = [
      'pointerdown',
      'keydown',
      'wheel',
      'touchstart',
    ];
    events.forEach((ev) => window.addEventListener(ev, markActive, { passive: true }));

    const interval = window.setInterval(() => {
      if (privacyConfig.autoLockMinutes <= 0) return;
      const idleMs = Date.now() - lastActivityRef.current;
      if (idleMs >= privacyConfig.autoLockMinutes * 60_000) {
        handleLockNow();
      }
    }, 10_000);

    const onVisibility = () => {
      if (document.hidden && privacyConfig.lockOnTabHide) {
        handleLockNow();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, markActive));
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [
    remoteGateActive,
    privacyConfig.enabled,
    privacyConfig.autoLockMinutes,
    privacyConfig.lockOnTabHide,
    isLocked,
    showPinSetup,
    handleLockNow,
  ]);

  // --- Global 'L' hotkey outside Feed too ---
  useEffect(() => {
    if (isLocked || showPinSetup || activeTab === 'feed') return;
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
      if ((e.key === 'l' || e.key === 'L') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        handleLockNow();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isLocked, showPinSetup, activeTab, handleLockNow]);

  // --- Initial IndexedDB Hydration ---
  const performDirectoryScan = useCallback(
    async (handle: FileSystemDirectoryHandle, writable: boolean) => {
      setIsScanning(true);
      setScanStatusText(`正在扫描「${handle.name}」...`);
      try {
        const result = await scanDirectoryHandle(handle, (progress) => {
          setScanStatusText(
            `已发现 ${progress.matchedMedia} 个作品（当前：${progress.currentFolder}）`,
          );
        });
        setRootDirHandle(handle);
        setCanWriteLocal(writable);
        setSavedFolderName(handle.name);
        setNeedsReconnect(false);
        setFolderName(result.folderName);
        setSourceMode(writable ? 'fs-readwrite' : 'fs-read');
        setDiskItems(result.items);
        setDiscoveredFolderNames(result.discoveredPersonFolders);
        setIsDemoMode(false);
        setDemoItems([]);
        setLastScannedAt(Date.now());
        setFeedContext({ label: '全部', fromSubView: false });
        setFeedIndex(0);
        notify(
          `已加载「${result.folderName}」：${result.items.length} 个作品`,
        );
      } finally {
        setIsScanning(false);
        setScanStatusText('');
      }
    },
    [notify],
  );

  useEffect(() => {
    let cancelled = false;

    async function hydrate() {
      try {
        const [mMeta, pMeta, uploads, savedHandle] = await Promise.all([
          getAllMediaMeta(),
          getAllPeopleMeta(),
          getAllUploadedMedia(),
          getSavedRootDirectoryHandle(),
        ]);

        if (cancelled) return;
        setMediaMetaMap(mMeta);
        setPeopleMetaMap(pMeta);
        const mappedUploads = uploads
          .map(uploadedRecordToMediaItem)
          .sort((a, b) => b.lastModified - a.lastModified);
        setUploadedItems(mappedUploads);

        if (mappedUploads.length > 0 && !savedHandle) {
          setSourceMode((curr) => (curr === 'none' ? 'idb-only' : curr));
        }

        if (savedHandle) {
          setSavedFolderName(savedHandle.name);
          setRootDirHandle(savedHandle);
          // Check if permission is already granted without user gesture
          const hasRW = await verifyHandlePermission(savedHandle, 'readwrite', false);
          if (hasRW) {
            if (!cancelled) await performDirectoryScan(savedHandle, true);
            return;
          }
          const hasRead = await verifyHandlePermission(savedHandle, 'read', false);
          if (hasRead) {
            if (!cancelled) await performDirectoryScan(savedHandle, false);
            return;
          }
          if (!cancelled) {
            setNeedsReconnect(true);
          }
        }
      } catch {
        // Ignore IDB errors on restricted private browsing
      }
    }

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [performDirectoryScan]);

  // --- Load Hosted Library (Cloudflare Worker Gate or offline local ./media/) ---
  useEffect(() => {
    if (REMOTE_GATE_ACTIVE && !gateToken) {
      return;
    }

    let cancelled = false;
    loadHostedLibrary({ token: gateToken })
      .then((hosted) => {
        if (cancelled) return;
        if (hosted.unauthorized) {
          handleLockNow();
          notify('访问令牌已过期，请重新输入密码解锁');
          return;
        }
        setHostedItems(hosted.items);
        setHostedPeopleMeta(hosted.peopleMeta);
        if (hosted.items.length > 0) {
          setSourceMode((curr) =>
            curr === 'none' || curr === 'idb-only' ? 'hosted' : curr,
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsHostedLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [gateToken, handleLockNow, notify]);

  // --- Cleanup Object URLs on full unmount ---
  useEffect(() => {
    return () => revokeAllMediaUrls();
  }, []);

  // --- Folder Pickers & Demo Actions ---
  const handlePickLocalDirectory = useCallback(async () => {
    if (!window.showDirectoryPicker) return;
    try {
      let handle: FileSystemDirectoryHandle;
      let writable = true;
      try {
        handle = await window.showDirectoryPicker({
          id: 'private-cinema-library',
          mode: 'readwrite',
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        writable = false;
        handle = await window.showDirectoryPicker({
          id: 'private-cinema-library',
          mode: 'read',
        });
      }
      await saveRootDirectoryHandle(handle);
      await performDirectoryScan(handle, writable);
      setActiveTab('feed');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      notify('未能打开本地文件夹，请检查浏览器权限或使用兼容模式');
    }
  }, [performDirectoryScan, notify]);

  const handleReconnectSavedDirectory = useCallback(async () => {
    const handle = rootDirHandle || (await getSavedRootDirectoryHandle());
    if (!handle) {
      await handlePickLocalDirectory();
      return;
    }
    let writable = await verifyHandlePermission(handle, 'readwrite', true);
    let readable = writable;
    if (!readable) {
      readable = await verifyHandlePermission(handle, 'read', true);
    }
    if (!readable) {
      notify('未授予文件夹读取权限');
      return;
    }
    await performDirectoryScan(handle, writable);
    setActiveTab('feed');
  }, [rootDirHandle, handlePickLocalDirectory, performDirectoryScan, notify]);

  const handlePickFallbackDirectory = useCallback(
    (fileList: FileList) => {
      const result = parseWebkitDirectoryFiles(fileList);
      setRootDirHandle(null);
      setCanWriteLocal(false);
      setNeedsReconnect(false);
      setFolderName(result.folderName);
      setSourceMode('webkitdirectory');
      setDiskItems(result.items);
      setDiscoveredFolderNames(result.discoveredPersonFolders);
      setIsDemoMode(false);
      setDemoItems([]);
      setLastScannedAt(Date.now());
      setFeedContext({ label: '全部', fromSubView: false });
      setFeedIndex(0);
      setActiveTab('feed');
      notify(`已载入「${result.folderName}」：${result.items.length} 个作品`);
    },
    [notify],
  );

  const handleRescanDirectory = useCallback(async () => {
    if (!rootDirHandle) return;
    await performDirectoryScan(rootDirHandle, canWriteLocal);
  }, [rootDirHandle, canWriteLocal, performDirectoryScan]);

  const handleLoadDemoLibrary = useCallback(async () => {
    setIsScanning(true);
    setScanStatusText('正在生成本地演示短片与写真...');
    try {
      const demo = await generateDemoLibrary();
      const metaMap: Record<string, PersonMeta> = {};
      for (const p of demo.peopleMeta) metaMap[p.personId] = p;
      setDemoItems(demo.items);
      setDemoPeopleMeta(metaMap);
      setIsDemoMode(true);
      setSourceMode('demo');
      setFeedContext({ label: '全部', fromSubView: false });
      setFeedIndex(0);
      setActiveTab('feed');
      notify('已进入演示影库，可随时切换为你自己的本地文件夹');
    } finally {
      setIsScanning(false);
      setScanStatusText('');
    }
  }, [notify]);

  const handleClearDemoLibrary = useCallback(() => {
    setIsDemoMode(false);
    setDemoItems([]);
    setDemoPeopleMeta({});
    setSourceMode(
      diskItems.length > 0
        ? rootDirHandle
          ? canWriteLocal
            ? 'fs-readwrite'
            : 'fs-read'
          : 'webkitdirectory'
        : hostedItems.length > 0
          ? 'hosted'
          : uploadedItems.length > 0
            ? 'idb-only'
            : 'none',
    );
    notify('已退出演示影库');
  }, [
    diskItems.length,
    rootDirHandle,
    canWriteLocal,
    hostedItems.length,
    uploadedItems.length,
    notify,
  ]);

  const handleSwitchToHostedLibrary = useCallback(() => {
    setDiskItems([]);
    setDiscoveredFolderNames([]);
    setFolderName(undefined);
    setCanWriteLocal(false);
    if (rootDirHandle) {
      setNeedsReconnect(true);
    }
    setIsDemoMode(false);
    setDemoItems([]);
    setDemoPeopleMeta({});
    setSourceMode(
      hostedItems.length > 0
        ? 'hosted'
        : uploadedItems.length > 0
          ? 'idb-only'
          : 'none',
    );
    setFeedContext({ label: '全部', fromSubView: false });
    setSelectedPersonId(null);
    setFeedIndex(0);
    setActiveTab('feed');
    notify('已切换回内置线上影库');
  }, [rootDirHandle, hostedItems.length, uploadedItems.length, notify]);

  // --- Unified Media & People Computations ---
  const isUsingHosted =
    !isDemoMode && diskItems.length === 0 && hostedItems.length > 0;

  const effectiveSourceMode: LibraryStats['sourceMode'] = isDemoMode
    ? 'demo'
    : diskItems.length > 0
      ? sourceMode === 'webkitdirectory'
        ? 'webkitdirectory'
        : canWriteLocal
          ? 'fs-readwrite'
          : 'fs-read'
      : hostedItems.length > 0
        ? 'hosted'
        : uploadedItems.length > 0
          ? 'idb-only'
          : 'none';

  const allRawItems = useMemo<MediaItem[]>(() => {
    if (isDemoMode) return [...demoItems, ...uploadedItems];
    if (diskItems.length > 0) return [...diskItems, ...uploadedItems];
    if (hostedItems.length > 0) return [...hostedItems, ...uploadedItems];
    return uploadedItems;
  }, [isDemoMode, demoItems, diskItems, hostedItems, uploadedItems]);

  const effectivePeopleMeta = useMemo<Record<string, PersonMeta>>(() => {
    if (isDemoMode) {
      return mergePersonMetaMaps(demoPeopleMeta, peopleMetaMap);
    }
    if (isUsingHosted) {
      return mergePersonMetaMaps(hostedPeopleMeta, peopleMetaMap);
    }
    return peopleMetaMap;
  }, [
    isDemoMode,
    isUsingHosted,
    demoPeopleMeta,
    hostedPeopleMeta,
    peopleMetaMap,
  ]);

  // Hide explicit avatar.* / cover.* file from feeds when a person has other media
  const allPlayableItems = useMemo<MediaItem[]>(() => {
    const nonAvatarCountByPerson = new Map<string, number>();
    for (const item of allRawItems) {
      if (!item.isAvatarFile) {
        nonAvatarCountByPerson.set(
          item.personId,
          (nonAvatarCountByPerson.get(item.personId) || 0) + 1,
        );
      }
    }
    return allRawItems.filter(
      (item) =>
        !item.isAvatarFile || (nonAvatarCountByPerson.get(item.personId) || 0) === 0,
    );
  }, [allRawItems]);

  const itemsById = useMemo(() => {
    const map = new Map<string, MediaItem>();
    for (const item of allPlayableItems) map.set(item.id, item);
    return map;
  }, [allPlayableItems]);

  const peopleList = useMemo<PersonSummary[]>(() => {
    const rawGrouped = new Map<string, MediaItem[]>();
    const playableGrouped = new Map<string, MediaItem[]>();

    if (!isDemoMode && diskItems.length > 0) {
      for (const folder of discoveredFolderNames) {
        if (!rawGrouped.has(folder)) rawGrouped.set(folder, []);
        if (!playableGrouped.has(folder)) playableGrouped.set(folder, []);
      }
    } else if (isUsingHosted) {
      for (const personId of Object.keys(hostedPeopleMeta)) {
        if (!rawGrouped.has(personId)) rawGrouped.set(personId, []);
        if (!playableGrouped.has(personId)) playableGrouped.set(personId, []);
      }
    }

    for (const item of allRawItems) {
      const list = rawGrouped.get(item.personId) || [];
      list.push(item);
      rawGrouped.set(item.personId, list);
    }

    for (const item of allPlayableItems) {
      const list = playableGrouped.get(item.personId) || [];
      list.push(item);
      playableGrouped.set(item.personId, list);
    }

    const summaries: PersonSummary[] = [];
    for (const [personId, rawItems] of rawGrouped.entries()) {
      const items = playableGrouped.get(personId) || [];
      const meta = effectivePeopleMeta[personId];
      const videoCount = items.filter((i) => i.kind === 'video').length;
      const imageCount = items.filter(
        (i) => i.kind === 'image' || i.kind === 'album',
      ).length;
      const latestModified = items.reduce(
        (max, i) => Math.max(max, i.lastModified),
        meta?.createdAt || 0,
      );

      // Determine best avatar media
      const explicitAvatarFile = rawItems.find((i) => i.isAvatarFile);
      const chosenMetaMedia = meta?.avatarMediaId
        ? rawItems.find((i) => i.id === meta.avatarMediaId)
        : undefined;
      const firstImage = items.find(
        (i) => i.kind === 'image' || i.kind === 'album',
      );
      const avatarMedia = chosenMetaMedia || explicitAvatarFile || firstImage || items[0];

      const defaultName =
        personId === UNCATEGORIZED_PERSON_ID
          ? UNCATEGORIZED_PERSON_NAME
          : personId;

      summaries.push({
        id: personId,
        name: meta?.displayName || defaultName,
        bio: meta?.bio || '',
        tags: meta?.tags || [],
        pinned: Boolean(meta?.pinned),
        totalCount: items.length,
        videoCount,
        imageCount,
        latestModified,
        avatarDataUrl: meta?.avatarDataUrl,
        avatarMedia,
        previewItems: items.slice(0, 3),
      });
    }

    summaries.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.totalCount - a.totalCount;
    });

    return summaries;
  }, [
    allRawItems,
    allPlayableItems,
    isDemoMode,
    diskItems.length,
    discoveredFolderNames,
    isUsingHosted,
    hostedPeopleMeta,
    effectivePeopleMeta,
  ]);

  const peopleMap = useMemo<Record<string, PersonSummary>>(() => {
    const map: Record<string, PersonSummary> = {};
    for (const p of peopleList) map[p.id] = p;
    return map;
  }, [peopleList]);

  const libraryStats = useMemo<LibraryStats>(() => {
    const totalVideos = allPlayableItems.filter((i) => i.kind === 'video').length;
    const totalImages = allPlayableItems.filter(
      (i) => i.kind === 'image' || i.kind === 'album',
    ).length;
    const totalSize = allPlayableItems.reduce((sum, i) => sum + i.size, 0);
    const labelMap: Record<LibraryStats['sourceMode'], string> = {
      none: '尚未连接影库',
      hosted: REMOTE_GATE_ACTIVE
        ? '私密云端影库（Cloudflare R2）'
        : '内置线上影库',
      'fs-readwrite': `本地硬盘直读（可写入）· ${folderName || ''}`,
      'fs-read': `本地硬盘直读（只读）· ${folderName || ''}`,
      webkitdirectory: `本地目录直读 · ${folderName || ''}`,
      'idb-only': '本机浏览器本地上传库',
      demo: '内置演示影库',
    };
    return {
      sourceLabel: labelMap[effectiveSourceMode],
      sourceMode: effectiveSourceMode,
      folderName,
      totalMedia: allPlayableItems.length,
      totalVideos,
      totalImages,
      totalPeople: peopleList.length,
      totalSize,
      lastScannedAt,
    };
  }, [allPlayableItems, peopleList.length, effectiveSourceMode, folderName, lastScannedAt]);

  // --- Compute Ordered Feed Items ---
  const baseFeedItems = useMemo<MediaItem[]>(() => {
    let list: MediaItem[];
    if (feedContext.explicitIds && feedContext.explicitIds.length > 0) {
      list = feedContext.explicitIds
        .map((id) => itemsById.get(id))
        .filter((x): x is MediaItem => Boolean(x));
    } else if (feedContext.personId) {
      list = allPlayableItems.filter((i) => i.personId === feedContext.personId);
    } else {
      list = allPlayableItems;
    }

    if (!feedContext.fromSubView) {
      if (filterMode === 'video') {
        list = list.filter((i) => i.kind === 'video');
      } else if (filterMode === 'image') {
        list = list.filter((i) => i.kind === 'image' || i.kind === 'album');
      }
    }
    return list;
  }, [allPlayableItems, itemsById, feedContext, filterMode]);

  // 每次打开页面随机排序：媒体加载完成后生成一次随机顺序，本次会话内保持不变
  const shuffleSeededRef = useRef(false);
  useEffect(() => {
    if (shuffleSeededRef.current || allPlayableItems.length === 0) return;
    shuffleSeededRef.current = true;
    const ids = allPlayableItems.map((i) => i.id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    setShuffleOrder(ids);
    setFeedIndex(0);
  }, [allPlayableItems]);

  const feedItems = useMemo<MediaItem[]>(() => {
    if (!isShuffled || shuffleOrder.length === 0) return baseFeedItems;
    const pos = new Map<string, number>();
    shuffleOrder.forEach((id, idx) => pos.set(id, idx));
    return [...baseFeedItems].sort(
      (a, b) => (pos.get(a.id) ?? 999_999) - (pos.get(b.id) ?? 999_999),
    );
  }, [baseFeedItems, isShuffled, shuffleOrder]);

  const safeFeedIndex =
    feedItems.length === 0 ? 0 : Math.min(feedIndex, feedItems.length - 1);

  const handleToggleShuffle = useCallback(() => {
    setIsShuffled((prev) => {
      const next = !prev;
      if (next) {
        const ids = baseFeedItems.map((i) => i.id).sort(() => Math.random() - 0.5);
        setShuffleOrder(ids);
        setFeedIndex(0);
      } else {
        setShuffleOrder([]);
      }
      return next;
    });
  }, [baseFeedItems]);

  // --- Metadata Mutations ---
  const handleUpdateMediaMeta = useCallback(
    async (id: string, patch: Partial<MediaMeta>) => {
      const updated: MediaMeta = {
        ...(mediaMetaMap[id] || { id }),
        ...patch,
        id,
      };
      setMediaMetaMap((curr) => ({ ...curr, [id]: updated }));
      await saveMediaMeta(updated);
    },
    [mediaMetaMap],
  );

  const handleDurationResolved = useCallback((id: string, duration: number) => {
    if (!Number.isFinite(duration) || duration <= 0) return;
    const isMeaningfulDiff = (existing?: number) =>
      existing == null || Math.abs(existing - duration) > 0.35;

    setDiskItems((prev) =>
      prev.some((i) => i.id === id && isMeaningfulDiff(i.duration))
        ? prev.map((i) => (i.id === id ? { ...i, duration } : i))
        : prev,
    );
    setHostedItems((prev) =>
      prev.some((i) => i.id === id && isMeaningfulDiff(i.duration))
        ? prev.map((i) => (i.id === id ? { ...i, duration } : i))
        : prev,
    );
    setUploadedItems((prev) =>
      prev.some((i) => i.id === id && isMeaningfulDiff(i.duration))
        ? prev.map((i) => (i.id === id ? { ...i, duration } : i))
        : prev,
    );
  }, []);

  const handleUpdatePersonMeta = useCallback(
    async (personId: string, patch: Partial<PersonMeta>) => {
      const updated: PersonMeta = {
        ...(peopleMetaMap[personId] || { personId }),
        ...patch,
        personId,
      };
      setPeopleMetaMap((curr) => ({ ...curr, [personId]: updated }));
      await savePersonMeta(updated);
    },
    [peopleMetaMap],
  );

  const handleSetPersonAvatarFromMedia = useCallback(
    async (personId: string, item: MediaItem) => {
      const thumb = await getOrCreateThumbnail(item);
      if (thumb?.url) {
        await handleUpdatePersonMeta(personId, {
          avatarMediaId: item.id,
          avatarDataUrl: undefined,
        });
      } else {
        await handleUpdatePersonMeta(personId, {
          avatarMediaId: item.id,
          avatarDataUrl: undefined,
        });
      }
    },
    [handleUpdatePersonMeta],
  );

  const handleDeleteMedia = useCallback(
    async (item: MediaItem): Promise<boolean> => {
      if (item.source === 'idb') {
        await deleteUploadedMedia(item.id);
        await deleteMediaMeta(item.id);
        setUploadedItems((prev) => prev.filter((i) => i.id !== item.id));
        return true;
      }
      if (item.source === 'fs' && canWriteLocal) {
        const ok = await deleteLocalMediaFile(item);
        if (!ok) return false;
        await deleteMediaMeta(item.id);
        setDiskItems((prev) => prev.filter((i) => i.id !== item.id));
        return true;
      }
      return false;
    },
    [canWriteLocal],
  );

  // --- Upload Handler (Writes to Local Disk if writable, else IndexedDB) ---
  const handleSubmitUpload = useCallback(
    async (payload: {
      personId: string;
      isNewPerson: boolean;
      bio?: string;
      files: File[];
    }) => {
      const { personId, isNewPerson, bio, files } = payload;

      if (isNewPerson) {
        await handleUpdatePersonMeta(personId, {
          displayName: personId,
          bio: bio || '',
          createdAt: Date.now(),
        });
      }

      if (rootDirHandle && canWriteLocal && !isDemoMode) {
        const written = await writeFilesToLocalFolder(
          rootDirHandle,
          personId,
          files,
        );
        if (written.length > 0) {
          setDiskItems((prev) => [...written, ...prev]);
          setDiscoveredFolderNames((prev) =>
            prev.includes(personId) ? prev : [...prev, personId],
          );
          notify(`已写入本地硬盘「${personId}/」共 ${written.length} 个文件`);
          return { count: written.length, personId };
        }
      }

      // Fallback: Save into browser IndexedDB private library
      const created: MediaItem[] = [];
      for (const file of files) {
        const kind = detectMediaKind(file.name, file.type);
        if (!kind) continue;
        const id = `idb:${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
        const record: UploadedMediaRecord = {
          id,
          personId,
          fileName: file.name,
          kind,
          mimeType: guessMimeType(file.name, file.type),
          size: file.size,
          lastModified: file.lastModified || Date.now(),
          blob: file,
        };
        await saveUploadedMedia(record);
        created.push(uploadedRecordToMediaItem(record));
      }

      if (created.length > 0) {
        setUploadedItems((prev) => [...created, ...prev]);
        if (sourceMode === 'none') setSourceMode('idb-only');
        notify(`已保存到「${personId}」共 ${created.length} 个作品`);
      }

      return { count: created.length, personId };
    },
    [
      rootDirHandle,
      canWriteLocal,
      isDemoMode,
      sourceMode,
      handleUpdatePersonMeta,
      notify,
    ],
  );

  // --- View Transitions ---
  const openPersonProfile = useCallback((personId: string) => {
    setSelectedPersonId(personId);
    setActiveTab('people');
  }, []);

  const openScopedFeed = useCallback(
    (orderedIds: string[], startMediaId: string, label: string) => {
      setPreviousViewBeforeSubFeed({
        tab: activeTab,
        personId: selectedPersonId,
      });
      setIsShuffled(false);
      setShuffleOrder([]);
      setFeedContext({
        label,
        explicitIds: orderedIds,
        startMediaId,
        fromSubView: true,
      });
      const idx = Math.max(0, orderedIds.indexOf(startMediaId));
      setFeedIndex(idx);
      setActiveTab('feed');
    },
    [activeTab, selectedPersonId],
  );

  const playPersonFeedDirectly = useCallback(
    (personId: string, shuffled = false) => {
      const personItems = allPlayableItems.filter((i) => i.personId === personId);
      if (personItems.length === 0) return;
      let ids = personItems.map((i) => i.id);
      if (shuffled) ids = [...ids].sort(() => Math.random() - 0.5);
      const name = peopleMap[personId]?.name || personId;
      openScopedFeed(ids, ids[0], `@${name}`);
    },
    [allPlayableItems, peopleMap, openScopedFeed],
  );

  const exitSubViewFeed = useCallback(() => {
    setFeedContext({ label: '全部', fromSubView: false });
    setFeedIndex(0);
    if (previousViewBeforeSubFeed) {
      setActiveTab(previousViewBeforeSubFeed.tab);
      setSelectedPersonId(previousViewBeforeSubFeed.personId);
      setPreviousViewBeforeSubFeed(null);
    }
  }, [previousViewBeforeSubFeed]);

  // --- 手机左滑/系统返回：返回上一级而不是退出页面 ---
  const navStackRef = useRef<
    Array<{
      tab: AppTab;
      personId: string | null;
      feedContext: FeedContext;
      pureMode: boolean;
      uploadOpen: boolean;
    }>
  >([]);
  const restoringNavRef = useRef(false);
  const navKey = [
    activeTab,
    selectedPersonId || '',
    feedContext.fromSubView ? `sub:${feedContext.label}` : 'root',
    feedPureMode ? 'pure' : '',
    uploadOpen ? 'upload' : '',
  ].join('|');
  const lastNavKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const snapshot = {
      tab: activeTab,
      personId: selectedPersonId,
      feedContext,
      pureMode: feedPureMode,
      uploadOpen,
    };
    if (lastNavKeyRef.current === null) {
      // 首次进入：压一条守卫历史，左滑返回先落到这里
      lastNavKeyRef.current = navKey;
      navStackRef.current = [snapshot];
      window.history.pushState({ pcGuard: true }, '');
      return;
    }
    if (restoringNavRef.current) {
      restoringNavRef.current = false;
      lastNavKeyRef.current = navKey;
      return;
    }
    if (navKey !== lastNavKeyRef.current) {
      lastNavKeyRef.current = navKey;
      navStackRef.current.push(snapshot);
      window.history.pushState({ pcGuard: true }, '');
    }
  }, [navKey, activeTab, selectedPersonId, feedContext, feedPureMode, uploadOpen]);

  useEffect(() => {
    const onPopState = () => {
      const stack = navStackRef.current;
      if (stack.length > 1) {
        stack.pop();
        const prev = stack[stack.length - 1];
        restoringNavRef.current = true;
        setActiveTab(prev.tab);
        setSelectedPersonId(prev.personId);
        setFeedContext(prev.feedContext);
        setFeedPureMode(prev.pureMode);
        setUploadOpen(prev.uploadOpen);
      }
      // 始终补一条守卫历史，下一次左滑仍由站内处理；已在最上层时停留在当前页
      window.history.pushState({ pcGuard: true }, '');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // --- Privacy Config Updates ---
  const handleUpdatePrivacyConfig = useCallback(
    (patch: Partial<PrivacyConfig>) => {
      setPrivacyConfig((prev) => {
        const next = { ...prev, ...patch };
        savePrivacyConfig(next);
        return next;
      });
    },
    [],
  );

  const openUploadFor = (personId?: string) => {
    setUploadInitialPersonId(personId);
    setUploadOpen(true);
  };

  const hasAnyMedia = allPlayableItems.length > 0;
  const hideMobileNav =
    activeTab === 'feed' && hasAnyMedia && (feedPureMode || feedZoomed);
  const selectedPerson = selectedPersonId ? peopleMap[selectedPersonId] : null;
  const selectedPersonItems = useMemo(
    () =>
      selectedPersonId
        ? allPlayableItems.filter((i) => i.personId === selectedPersonId)
        : [],
    [allPlayableItems, selectedPersonId],
  );

  const navItems: Array<{
    id: AppTab;
    label: string;
    icon: typeof Film;
    badge?: number;
  }> = [
    { id: 'feed', label: '刷一刷', icon: Clapperboard },
    { id: 'people', label: '人物', icon: Users, badge: peopleList.length || undefined },
    { id: 'library', label: '影库', icon: HardDrive },
  ];

  return (
    <div className="relative flex h-[100dvh] w-screen flex-col overflow-hidden bg-[#07070a] text-white md:flex-row">
      {/* PRIVACY LOCK / FIRST-TIME SETUP OVERLAY */}
      {(isLocked || showPinSetup) && (
        <LockScreen
          mode={showPinSetup && !remoteGateActive ? 'setup' : 'unlock'}
          config={privacyConfig}
          useRemoteGate={remoteGateActive}
          onRemoteUnlock={handleRemoteUnlock}
          onUnlocked={() => {
            lastActivityRef.current = Date.now();
            setIsLocked(false);
            setShowPinSetup(false);
          }}
          onConfigUpdated={(next) => {
            setPrivacyConfig(next);
            notify('隐私密码锁已生效');
          }}
          onSkipSetup={() => {
            handleUpdatePrivacyConfig({ hasCompletedSetup: true });
            setShowPinSetup(false);
          }}
        />
      )}

      {/* DESKTOP LEFT NAVIGATION RAIL */}
      <aside className="z-30 hidden h-full w-20 shrink-0 flex-col items-center justify-between border-r border-white/10 bg-[#09090d] py-5 md:flex lg:w-52 lg:items-stretch lg:px-4">
        <div className="flex flex-col items-center gap-6 lg:items-stretch">
          {/* Brand */}
          <button
            type="button"
            onClick={() => {
              setSelectedPersonId(null);
              setFeedContext({ label: '全部', fromSubView: false });
              setActiveTab('feed');
            }}
            className="flex items-center justify-center gap-2.5 px-1 text-left lg:justify-start"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-500 to-pink-600 shadow-lg shadow-rose-500/25">
              <Film className="h-5 w-5 text-white" />
            </div>
            <div className="hidden min-w-0 lg:block">
              <div className="truncate text-sm font-bold tracking-tight text-white">
                私人影院
              </div>
              <div className="truncate text-[10px] text-zinc-500">
                Private Cinema
              </div>
            </div>
          </button>

          {/* Nav Links */}
          <nav className="flex flex-col gap-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'feed') {
                      setFeedContext({ label: '全部', fromSubView: false });
                    }
                    if (item.id !== 'people') {
                      setSelectedPersonId(null);
                    }
                    setActiveTab(item.id);
                  }}
                  className={`flex items-center justify-center gap-3 rounded-2xl px-3 py-3 text-sm font-medium transition lg:justify-start ${
                    active
                      ? 'bg-white/10 text-white shadow-inner'
                      : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100'
                  }`}
                >
                  <Icon
                    className={`h-5 w-5 shrink-0 ${
                      active ? 'text-rose-400' : ''
                    }`}
                  />
                  <span className="hidden flex-1 text-left lg:inline">
                    {item.label}
                  </span>
                  {item.badge !== undefined && (
                    <span className="hidden rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-zinc-300 lg:inline">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}

            {/* Prominent Upload Button */}
            <button
              type="button"
              onClick={() => openUploadFor(selectedPersonId || undefined)}
              className="mt-2 flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-rose-500 to-pink-600 px-3 py-3 text-sm font-semibold text-white shadow-lg shadow-rose-500/20 transition hover:brightness-110 active:scale-[0.98] lg:justify-center"
            >
              <Plus className="h-5 w-5" />
              <span className="hidden lg:inline">上传 / 新建人物</span>
            </button>
          </nav>
        </div>

        {/* Bottom Quick Lock */}
        <button
          type="button"
          onClick={handleLockNow}
          title="一键锁屏 (L)"
          className="flex items-center justify-center gap-2.5 rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-xs font-medium text-zinc-300 transition hover:border-rose-400/40 hover:bg-rose-500/15 hover:text-white lg:justify-start"
        >
          <Lock className="h-4 w-4 shrink-0 text-rose-400" />
          <span className="hidden lg:inline">一键锁屏 (L)</span>
        </button>
      </aside>

      {/* MAIN CONTENT VIEWPORT (strictly above mobile bottom nav so media is never occluded) */}
      <main
        className={`relative min-h-0 min-w-0 flex-1 overflow-hidden md:h-full ${
          hideMobileNav ? 'pb-[env(safe-area-inset-bottom)] md:pb-0' : ''
        }`}
      >
        {activeTab === 'feed' &&
          (hasAnyMedia ? (
            <DouyinFeed
              items={feedItems}
              activeIndex={safeFeedIndex}
              onIndexChange={setFeedIndex}
              mediaMetaMap={mediaMetaMap}
              peopleMap={peopleMap}
              feedContext={feedContext}
              filterMode={filterMode}
              onFilterModeChange={(mode) => {
                setFilterMode(mode);
                setFeedIndex(0);
              }}
              isShuffled={isShuffled}
              onToggleShuffle={handleToggleShuffle}
              pureMode={feedPureMode}
              onPureModeChange={setFeedPureMode}
              onZoomChange={setFeedZoomed}
              isLocked={isLocked || showPinSetup || uploadOpen}
              canWriteLocal={canWriteLocal}
              onOpenPerson={openPersonProfile}
              onExitSubView={exitSubViewFeed}
              onUpdateMediaMeta={handleUpdateMediaMeta}
              onSetPersonAvatarFromMedia={handleSetPersonAvatarFromMedia}
              onDeleteMedia={handleDeleteMedia}
              onLockNow={handleLockNow}
              onOpenLibrarySetup={() => setActiveTab('library')}
              onDurationResolved={handleDurationResolved}
            />
          ) : isHostedLoading ? (
            <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[#07070a] text-zinc-400">
              <div className="h-9 w-9 animate-spin rounded-full border-2 border-white/15 border-t-rose-500" />
              <span className="text-xs">正在载入影库...</span>
            </div>
          ) : (
            <WelcomeConnectView
              savedFolderName={savedFolderName}
              needsReconnect={needsReconnect}
              isScanning={isScanning}
              scanStatusText={scanStatusText}
              supportsDirectoryPicker={supportsDirectoryPicker}
              onPickLocalDirectory={handlePickLocalDirectory}
              onReconnectSavedDirectory={handleReconnectSavedDirectory}
              onPickFallbackDirectory={handlePickFallbackDirectory}
              onLoadDemoLibrary={handleLoadDemoLibrary}
              onOpenUpload={() => openUploadFor()}
              onLockNow={handleLockNow}
            />
          ))}

        {activeTab === 'people' &&
          (selectedPerson ? (
            <PersonProfileView
              key={selectedPerson.id}
              person={selectedPerson}
              items={selectedPersonItems}
              onBack={() => setSelectedPersonId(null)}
              onOpenFeedAt={openScopedFeed}
              onOpenUploadForPerson={(pid) => openUploadFor(pid)}
              onUpdatePersonMeta={handleUpdatePersonMeta}
              onLockNow={handleLockNow}
              onDurationResolved={handleDurationResolved}
            />
          ) : (
            <PeopleView
              people={peopleList}
              onSelectPerson={(pid) => setSelectedPersonId(pid)}
              onPlayPersonFeed={playPersonFeedDirectly}
              onOpenUpload={(pid) => openUploadFor(pid)}
              onOpenLibrarySetup={() => setActiveTab('library')}
              onLockNow={handleLockNow}
            />
          ))}

        {activeTab === 'library' && (
          <LibrarySettingsView
            stats={libraryStats}
            privacyConfig={privacyConfig}
            savedFolderName={savedFolderName}
            needsReconnect={needsReconnect}
            isScanning={isScanning}
            scanStatusText={scanStatusText}
            supportsDirectoryPicker={supportsDirectoryPicker}
            isDemoMode={isDemoMode}
            hasHostedLibrary={hostedItems.length > 0}
            isRemoteMediaGate={remoteGateActive}
            hostedCount={hostedItems.length}
            uploadedCount={uploadedItems.length}
            onPickLocalDirectory={handlePickLocalDirectory}
            onReconnectSavedDirectory={handleReconnectSavedDirectory}
            onPickFallbackDirectory={handlePickFallbackDirectory}
            onRescanDirectory={handleRescanDirectory}
            onSwitchToHostedLibrary={handleSwitchToHostedLibrary}
            onLoadDemoLibrary={handleLoadDemoLibrary}
            onClearDemoLibrary={handleClearDemoLibrary}
            onUpdatePrivacyConfig={handleUpdatePrivacyConfig}
            onOpenPinSetup={() => setShowPinSetup(true)}
            onDisablePin={() =>
              handleUpdatePrivacyConfig({
                enabled: false,
                pinHash: '',
                salt: '',
              })
            }
            onLockNow={handleLockNow}
            onClearThumbCache={clearThumbnailCache}
            onClearBrowserUploads={async () => {
              await clearAllUploadedMedia();
              setUploadedItems([]);
            }}
          />
        )}
      </main>

      {/* MOBILE BOTTOM NAVIGATION BAR (non-overlapping shrink-0 footer; hidden in Clean Mode) */}
      {!hideMobileNav && (
        <nav
          className={`relative z-30 flex shrink-0 items-center justify-around border-t border-white/10 px-2 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] md:hidden ${
            activeTab === 'feed' && hasAnyMedia
              ? 'bg-[#07070a]'
              : 'bg-[#09090d]'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              setFeedContext({ label: '全部', fromSubView: false });
              setActiveTab('feed');
            }}
            className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 px-3 py-1 text-[10px] font-medium ${
              activeTab === 'feed' ? 'text-white' : 'text-zinc-500'
            }`}
          >
            <Clapperboard
              className={`h-5 w-5 ${activeTab === 'feed' ? 'text-rose-400' : ''}`}
            />
            刷一刷
          </button>

          <button
            type="button"
            onClick={() => {
              setSelectedPersonId(null);
              setActiveTab('people');
            }}
            className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 px-3 py-1 text-[10px] font-medium ${
              activeTab === 'people' ? 'text-white' : 'text-zinc-500'
            }`}
          >
            <Users
              className={`h-5 w-5 ${activeTab === 'people' ? 'text-rose-400' : ''}`}
            />
            人物
          </button>

          {/* Center Douyin-style '+' Upload Button */}
          <button
            type="button"
            onClick={() => openUploadFor(selectedPersonId || undefined)}
            aria-label="上传照片或视频"
            className="flex h-9 w-12 items-center justify-center rounded-xl bg-gradient-to-r from-cyan-400 via-white to-rose-500 p-[2px] shadow-lg active:scale-95"
          >
            <span className="flex h-full w-full items-center justify-center rounded-[10px] bg-white text-black">
              <Plus className="h-5 w-5 stroke-[2.5]" />
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSelectedPersonId(null);
              setActiveTab('library');
            }}
            className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 px-3 py-1 text-[10px] font-medium ${
              activeTab === 'library' ? 'text-white' : 'text-zinc-500'
            }`}
          >
            <HardDrive
              className={`h-5 w-5 ${activeTab === 'library' ? 'text-rose-400' : ''}`}
            />
            影库
          </button>
        </nav>
      )}

      {/* UPLOAD MODAL */}
      <UploadModal
        key={uploadOpen ? `open-${uploadInitialPersonId || 'any'}` : 'closed'}
        isOpen={uploadOpen}
        initialPersonId={uploadInitialPersonId}
        people={peopleList}
        canWriteLocalFolder={canWriteLocal && !isDemoMode}
        localFolderName={folderName}
        onClose={() => setUploadOpen(false)}
        onSubmitUpload={handleSubmitUpload}
      />

      {/* GLOBAL TOAST */}
      {globalToast && (
        <div className="pointer-events-none fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-full border border-white/15 bg-zinc-900/95 px-4 py-2 text-xs font-medium text-white shadow-2xl backdrop-blur-md md:bottom-6">
          {globalToast}
        </div>
      )}
    </div>
  );
}
