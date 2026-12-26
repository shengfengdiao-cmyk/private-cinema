import { useMemo, useState } from 'react';
import {
  Film,
  FolderOpen,
  Image as ImageIcon,
  Lock,
  Pin,
  Play,
  Plus,
  Search,
  Users,
} from 'lucide-react';
import type { PersonSummary } from '../types/cinema';
import { MediaThumb } from './MediaThumb';
import { PersonAvatar } from './PersonAvatar';

interface PeopleViewProps {
  people: PersonSummary[];
  onSelectPerson: (personId: string) => void;
  onPlayPersonFeed: (personId: string, shuffled?: boolean) => void;
  onOpenUpload: (personId?: string) => void;
  onOpenLibrarySetup: () => void;
  onLockNow: () => void;
}

type SortKey = 'count' | 'recent' | 'name';

export function PeopleView({
  people,
  onSelectPerson,
  onPlayPersonFeed,
  onOpenUpload,
  onOpenLibrarySetup,
  onLockNow,
}: PeopleViewProps) {
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('count');

  const filteredPeople = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? people.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            p.bio.toLowerCase().includes(q) ||
            p.tags.some((t) => t.toLowerCase().includes(q)),
        )
      : [...people];

    list.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (sortBy === 'recent') return b.latestModified - a.latestModified;
      if (sortBy === 'name') return a.name.localeCompare(b.name, 'zh-CN');
      return b.totalCount - a.totalCount;
    });
    return list;
  }, [people, query, sortBy]);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#07070a]">
      {/* Sticky Top Header */}
      <header className="shrink-0 border-b border-white/10 bg-[#07070a]/90 px-4 pt-4 pb-3.5 backdrop-blur-xl sm:px-6">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold tracking-tight text-white sm:text-xl">
              <Users className="h-5 w-5 text-rose-400" />
              人物影集
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs font-medium text-zinc-300">
                {people.length}
              </span>
            </h1>
            <p className="mt-0.5 text-xs text-zinc-400">
              按本地子文件夹自动归档，点击人物查看主页或直接沉浸刷屏
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenUpload()}
              className="inline-flex items-center gap-1.5 rounded-full bg-rose-500 px-3.5 py-2 text-xs font-semibold text-white shadow-lg shadow-rose-500/20 transition hover:bg-rose-400"
            >
              <Plus className="h-3.5 w-3.5" />
              上传 / 新建
            </button>
            <button
              type="button"
              onClick={onLockNow}
              title="一键锁屏 (L)"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-white/5 text-zinc-200 transition hover:border-rose-400/50 hover:bg-rose-500/20"
            >
              <Lock className="h-4 w-4 text-rose-400" />
            </button>
          </div>
        </div>

        {/* Search + Sort Bar */}
        {people.length > 0 && (
          <div className="mx-auto mt-3 flex max-w-6xl flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索人物名称、备注或标签..."
                className="w-full rounded-xl border border-white/10 bg-white/[0.05] py-2 pr-3 pl-9 text-xs text-white placeholder-zinc-500 outline-none transition focus:border-rose-500/70"
              />
            </div>

            <div className="inline-flex rounded-xl border border-white/10 bg-white/[0.04] p-0.5 text-xs">
              {(
                [
                  ['count', '作品最多'],
                  ['recent', '最近更新'],
                  ['name', '名称'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSortBy(key)}
                  className={`rounded-lg px-2.5 py-1.5 font-medium transition ${
                    sortBy === key
                      ? 'bg-white/15 text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
      </header>

      {/* Main Scrollable Content */}
      <div className="flex-1 overflow-y-auto px-4 pt-4 pb-8 sm:px-6">
        <div className="mx-auto max-w-6xl">
          {people.length === 0 ? (
            <div className="mt-12 flex flex-col items-center justify-center rounded-3xl border border-dashed border-white/10 bg-white/[0.02] px-6 py-14 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-500/15 text-rose-400">
                <FolderOpen className="h-8 w-8" />
              </div>
              <h2 className="mt-4 text-base font-semibold text-white">
                还没有任何人物影集
              </h2>
              <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-zinc-400">
                选择你电脑上的照片/视频总文件夹（例如每个人物一个子文件夹），应用会自动识别所有人物并直接播放，无需拷贝文件。
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  onClick={onOpenLibrarySetup}
                  className="inline-flex items-center gap-1.5 rounded-full bg-rose-500 px-5 py-2.5 text-xs font-semibold text-white shadow-lg shadow-rose-500/25 hover:bg-rose-400"
                >
                  <FolderOpen className="h-4 w-4" />
                  连接本地影库文件夹
                </button>
                <button
                  type="button"
                  onClick={() => onOpenUpload()}
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-5 py-2.5 text-xs font-medium text-white hover:bg-white/10"
                >
                  <Plus className="h-4 w-4" />
                  手动新建人物并上传
                </button>
              </div>
            </div>
          ) : filteredPeople.length === 0 ? (
            <div className="py-16 text-center text-sm text-zinc-400">
              未找到匹配「{query}」的人物
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredPeople.map((person) => (
                <div
                  key={person.id}
                  onClick={() => onSelectPerson(person.id)}
                  className="group relative flex cursor-pointer flex-col overflow-hidden rounded-2xl border border-white/10 bg-zinc-950/90 transition duration-300 hover:border-rose-500/40 hover:bg-zinc-900/90"
                >
                  {/* 3-slot visual preview strip */}
                  <div className="grid h-36 grid-cols-3 gap-0.5 bg-zinc-900">
                    {[0, 1, 2].map((slotIdx) => {
                      const preview = person.previewItems[slotIdx];
                      if (!preview) {
                        return (
                          <div
                            key={slotIdx}
                            className="h-full w-full bg-gradient-to-br from-zinc-900 to-zinc-950"
                          />
                        );
                      }
                      return (
                        <MediaThumb
                          key={preview.id}
                          item={preview}
                          showBadges={false}
                          className="h-full w-full"
                        />
                      );
                    })}
                    <div className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-gradient-to-t from-zinc-950 via-zinc-950/20 to-black/25" />
                  </div>

                  {/* Pin badge */}
                  {person.pinned && (
                    <span className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-full bg-rose-500/85 px-2 py-0.5 text-[10px] font-medium text-white shadow backdrop-blur-sm">
                      <Pin className="h-2.5 w-2.5" />
                      置顶
                    </span>
                  )}

                  {/* Body */}
                  <div className="relative -mt-8 flex flex-1 flex-col px-4 pb-4">
                    <div className="flex items-end justify-between gap-2">
                      <PersonAvatar
                        person={person}
                        sizeClass="h-14 w-14"
                        textClass="text-lg"
                        ringClass="ring-4 ring-zinc-950"
                      />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onPlayPersonFeed(person.id, false);
                        }}
                        disabled={person.totalCount === 0}
                        className="inline-flex items-center gap-1.5 rounded-full bg-rose-500 px-3.5 py-1.5 text-xs font-semibold text-white shadow-md shadow-rose-500/20 transition hover:bg-rose-400 active:scale-95 disabled:opacity-40"
                      >
                        <Play className="h-3 w-3 fill-white" />
                        刷 Ta
                      </button>
                    </div>

                    <div className="mt-2.5 flex items-baseline justify-between gap-2">
                      <h3 className="truncate text-base font-bold text-white transition group-hover:text-rose-300">
                        {person.name}
                      </h3>
                      <span className="shrink-0 text-xs font-medium text-zinc-400">
                        {person.totalCount} 项
                      </span>
                    </div>

                    {person.bio ? (
                      <p className="mt-1 line-clamp-1 text-xs text-zinc-400">
                        {person.bio}
                      </p>
                    ) : (
                      <p className="mt-1 text-xs text-zinc-500">
                        点击进入个人主页浏览全部照片与视频
                      </p>
                    )}

                    <div className="mt-3 flex items-center gap-3 text-[11px] text-zinc-400">
                      <span className="inline-flex items-center gap-1">
                        <Film className="h-3 w-3 text-rose-400/80" />
                        {person.videoCount} 视频
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <ImageIcon className="h-3 w-3 text-sky-400/80" />
                        {person.imageCount} 图集照片
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
