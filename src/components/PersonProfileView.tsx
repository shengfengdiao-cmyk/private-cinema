import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Edit3,
  Film,
  Image as ImageIcon,
  Lock,
  Pin,
  Play,
  Plus,
  Shuffle,
  X,
} from 'lucide-react';
import type {
  MediaItem,
  PersonMeta,
  PersonSummary,
} from '../types/cinema';
import { MediaThumb } from './MediaThumb';
import { PersonAvatar } from './PersonAvatar';

interface PersonProfileViewProps {
  person: PersonSummary;
  items: MediaItem[];
  onBack: () => void;
  onOpenFeedAt: (orderedIds: string[], startMediaId: string, label: string) => void;
  onOpenUploadForPerson: (personId: string) => void;
  onUpdatePersonMeta: (personId: string, patch: Partial<PersonMeta>) => Promise<void>;
  onLockNow: () => void;
  onDurationResolved?: (id: string, duration: number) => void;
}

type ProfileTab = 'all' | 'video' | 'image';

export function PersonProfileView({
  person,
  items,
  onBack,
  onOpenFeedAt,
  onOpenUploadForPerson,
  onUpdatePersonMeta,
  onLockNow,
  onDurationResolved,
}: PersonProfileViewProps) {
  const [tab, setTab] = useState<ProfileTab>('all');
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState(person.name);
  const [bio, setBio] = useState(person.bio);
  const [tagsText, setTagsText] = useState(person.tags.join(' '));
  const [saving, setSaving] = useState(false);

  const visibleItems = useMemo(() => {
    return items.filter((item) => {
      if (tab === 'video') return item.kind === 'video';
      if (tab === 'image') return item.kind === 'image' || item.kind === 'album';
      return true;
    });
  }, [items, tab]);

  const launchFeed = (startId?: string, shuffled = false) => {
    const pool = visibleItems.length > 0 ? visibleItems : items;
    if (pool.length === 0) return;
    let ids = pool.map((i) => i.id);
    if (shuffled) {
      ids = [...ids].sort(() => Math.random() - 0.5);
    }
    const target = startId && ids.includes(startId) ? startId : ids[0];
    onOpenFeedAt(ids, target, `@${person.name}`);
  };

  const handleAvatarFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const tempUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = tempUrl;
      });
      const size = 256;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const minSide = Math.min(img.naturalWidth, img.naturalHeight);
      const sx = (img.naturalWidth - minSide) / 2;
      const sy = (img.naturalHeight - minSide) / 2;
      ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
      await onUpdatePersonMeta(person.id, {
        avatarDataUrl: dataUrl,
        avatarMediaId: undefined,
      });
    } finally {
      URL.revokeObjectURL(tempUrl);
      e.target.value = '';
    }
  };

  const handleSaveProfile = async () => {
    setSaving(true);
    try {
      const tags = tagsText
        .split(/[\s,，#]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      await onUpdatePersonMeta(person.id, {
        displayName: displayName.trim() || person.id,
        bio: bio.trim(),
        tags,
      });
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#07070a]">
      {/* Top Bar */}
      <header className="shrink-0 border-b border-white/10 bg-[#07070a]/90 px-4 py-3 backdrop-blur-xl sm:px-6">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-white/10"
          >
            <ArrowLeft className="h-4 w-4" />
            返回人物
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                onUpdatePersonMeta(person.id, { pinned: !person.pinned })
              }
              title={person.pinned ? '取消置顶' : '置顶人物'}
              className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs transition ${
                person.pinned
                  ? 'border-rose-400/50 bg-rose-500/20 text-rose-200'
                  : 'border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10'
              }`}
            >
              <Pin className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {person.pinned ? '已置顶' : '置顶'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setDisplayName(person.name);
                setBio(person.bio);
                setTagsText(person.tags.join(' '));
                setEditing(true);
              }}
              className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-zinc-200 hover:bg-white/10"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">编辑</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenUploadForPerson(person.id)}
              className="inline-flex items-center gap-1 rounded-full bg-rose-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-400"
            >
              <Plus className="h-3.5 w-3.5" />
              上传给 Ta
            </button>

            <button
              type="button"
              onClick={onLockNow}
              title="一键锁屏 (L)"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/5 text-rose-400 hover:bg-rose-500/20"
            >
              <Lock className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* Scrollable Profile + Douyin Grid */}
      <div className="flex-1 overflow-y-auto pb-10">
        {/* Hero Header */}
        <div className="relative overflow-hidden border-b border-white/10 bg-gradient-to-b from-rose-950/25 via-zinc-950 to-[#07070a] px-4 py-6 sm:px-6">
          <div className="mx-auto flex max-w-6xl flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-4">
              <div className="relative">
                <PersonAvatar
                  person={person}
                  sizeClass="h-20 w-20 sm:h-24 sm:w-24"
                  textClass="text-2xl"
                  ringClass="ring-2 ring-rose-400/50"
                />
                <label
                  title="更换人物头像"
                  className="absolute -right-1 -bottom-1 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-zinc-900 text-white shadow-lg transition hover:bg-rose-500"
                >
                  <Camera className="h-3.5 w-3.5" />
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleAvatarFile}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="min-w-0">
                <h2 className="truncate text-xl font-bold text-white sm:text-2xl">
                  {person.name}
                </h2>
                {person.bio && (
                  <p className="mt-1 max-w-md text-xs leading-relaxed text-zinc-300">
                    {person.bio}
                  </p>
                )}
                {person.tags.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {person.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] text-zinc-200"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}

                {/* Stats Row */}
                <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-zinc-400">
                  <span>
                    <strong className="text-sm font-bold text-white">
                      {person.totalCount}
                    </strong>{' '}
                    作品
                  </span>
                  <span>
                    <strong className="text-sm font-bold text-white">
                      {person.videoCount}
                    </strong>{' '}
                    视频
                  </span>
                  <span>
                    <strong className="text-sm font-bold text-white">
                      {person.imageCount}
                    </strong>{' '}
                    图集照片
                  </span>
                </div>
              </div>
            </div>

            {/* Play CTAs */}
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={items.length === 0}
                onClick={() => launchFeed(undefined, false)}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-rose-500 px-5 py-2.5 text-xs font-semibold text-white shadow-lg shadow-rose-500/25 transition hover:bg-rose-400 disabled:opacity-40 sm:flex-none"
              >
                <Play className="h-4 w-4 fill-white" />
                沉浸刷 Ta 的作品
              </button>
              <button
                type="button"
                disabled={items.length <= 1}
                onClick={() => launchFeed(undefined, true)}
                className="inline-flex items-center justify-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-medium text-white transition hover:bg-white/10 disabled:opacity-40"
              >
                <Shuffle className="h-3.5 w-3.5" />
                随机刷
              </button>
            </div>
          </div>
        </div>

        {/* Filter Tabs */}
        <div className="sticky top-0 z-10 border-b border-white/10 bg-[#07070a]/95 px-4 backdrop-blur-md sm:px-6">
          <div className="mx-auto flex max-w-6xl items-center gap-6 text-xs font-medium">
            {(
              [
                ['all', `全部 ${items.length}`, null],
                ['video', `视频 ${person.videoCount}`, Film],
                ['image', `图集照片 ${person.imageCount}`, ImageIcon],
              ] as const
            ).map(([key, label, Icon]) => {
              const active = tab === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`relative flex items-center gap-1.5 py-3.5 transition ${
                    active ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {Icon && <Icon className="h-3.5 w-3.5" />}
                  {label}
                  {active && (
                    <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-rose-500" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* 3:4 Douyin-style Media Grid */}
        <div className="mx-auto max-w-6xl px-2 pt-3 sm:px-6">
          {visibleItems.length === 0 ? (
            <div className="py-16 text-center text-xs text-zinc-500">
              当前分类下暂无作品，点击右上角「上传给 Ta」添加照片或视频
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 sm:gap-2.5 lg:grid-cols-5">
              {visibleItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => launchFeed(item.id, false)}
                  className="group relative aspect-[3/4] w-full overflow-hidden rounded-lg border border-white/5 bg-zinc-900 text-left transition hover:border-rose-400/50 sm:rounded-xl"
                >
                  <MediaThumb
                    item={item}
                    onDurationResolved={onDurationResolved}
                    className="h-full w-full"
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Edit Person Modal */}
      {editing && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setEditing(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl border border-white/10 bg-zinc-950 p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">编辑人物资料</h3>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/5 text-zinc-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label className="text-zinc-400">显示昵称（不改硬盘原文件夹名）</label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-rose-500"
                />
              </div>
              <div>
                <label className="text-zinc-400">简介 / 备注</label>
                <textarea
                  rows={2}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="给 Ta 写一段简介..."
                  className="mt-1.5 w-full resize-none rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-rose-500"
                />
              </div>
              <div>
                <label className="text-zinc-400">标签（空格或逗号分隔）</label>
                <input
                  type="text"
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                  placeholder="例如：旅行 胶片 夜景"
                  className="mt-1.5 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-rose-500"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="rounded-xl border border-white/10 px-4 py-2 text-zinc-300 hover:bg-white/5"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSaveProfile}
                  className="rounded-xl bg-rose-500 px-4 py-2 font-semibold text-white hover:bg-rose-400 disabled:opacity-50"
                >
                  {saving ? '保存中...' : '保存资料'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
