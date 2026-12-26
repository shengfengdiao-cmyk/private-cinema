import { useRef } from 'react';
import {
  Film,
  FolderOpen,
  FolderSync,
  Lock,
  Plus,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

interface WelcomeConnectViewProps {
  savedFolderName: string | null;
  needsReconnect: boolean;
  isScanning: boolean;
  scanStatusText: string;
  supportsDirectoryPicker: boolean;
  onPickLocalDirectory: () => Promise<void>;
  onReconnectSavedDirectory: () => Promise<void>;
  onPickFallbackDirectory: (files: FileList) => void;
  onLoadDemoLibrary: () => Promise<void>;
  onOpenUpload: () => void;
  onLockNow: () => void;
}

export function WelcomeConnectView({
  savedFolderName,
  needsReconnect,
  isScanning,
  scanStatusText,
  supportsDirectoryPicker,
  onPickLocalDirectory,
  onReconnectSavedDirectory,
  onPickFallbackDirectory,
  onLoadDemoLibrary,
  onOpenUpload,
  onLockNow,
}: WelcomeConnectViewProps) {
  const webkitDirRef = useRef<HTMLInputElement | null>(null);

  return (
    <div className="relative flex h-full w-full flex-col overflow-y-auto bg-[#07070a] px-5 pt-6 pb-10 md:justify-center">
      {/* Ambient glows */}
      <div className="pointer-events-none fixed -top-24 left-1/3 h-80 w-80 rounded-full bg-rose-600/15 blur-[120px]" />
      <div className="pointer-events-none fixed right-1/4 bottom-0 h-80 w-80 rounded-full bg-indigo-600/10 blur-[120px]" />

      {/* Top quick lock button */}
      <div className="relative z-10 mx-auto flex w-full max-w-2xl items-center justify-between">
        <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs text-zinc-300">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
          100% 本地直读 · 零云端上传
        </div>
        <button
          type="button"
          onClick={onLockNow}
          className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-zinc-200 transition hover:border-rose-400/50 hover:bg-rose-500/20"
        >
          <Lock className="h-3.5 w-3.5 text-rose-400" />
          锁屏
        </button>
      </div>

      {/* Main Card */}
      <div className="relative z-10 mx-auto mt-8 w-full max-w-2xl rounded-3xl border border-white/10 bg-zinc-950/85 p-6 shadow-2xl backdrop-blur-xl sm:p-8">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-500 to-pink-600 shadow-lg shadow-rose-500/30">
          <Film className="h-7 w-7 text-white" />
        </div>

        <h1 className="mt-5 text-2xl font-bold tracking-tight text-white sm:text-3xl">
          欢迎进入你的私人影院
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-zinc-400">
          像刷抖音一样上下滑动浏览你收藏的视频与照片。只需选择一个本地总文件夹，程序会按
          <strong className="text-zinc-200">子文件夹名自动识别不同人物</strong>
          ，无需拷贝文件，也绝不上传到网络。
        </p>

        {/* Saved folder reconnect CTA */}
        {needsReconnect && savedFolderName && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/40 bg-rose-500/15 p-4">
            <div>
              <p className="text-sm font-semibold text-white">
                恢复上次影库：{savedFolderName}
              </p>
              <p className="mt-0.5 text-xs text-rose-100/80">
                点击一次授权即可瞬间回到上次的本地影库
              </p>
            </div>
            <button
              type="button"
              disabled={isScanning}
              onClick={onReconnectSavedDirectory}
              className="inline-flex items-center gap-2 rounded-full bg-rose-500 px-5 py-2.5 text-xs font-semibold text-white shadow-lg shadow-rose-500/30 transition hover:bg-rose-400 disabled:opacity-50"
            >
              <FolderSync className="h-4 w-4" />
              {isScanning ? '正在加载...' : '一键恢复进入'}
            </button>
          </div>
        )}

        {/* Primary Action Buttons */}
        <div className="mt-6 flex flex-wrap gap-3">
          {supportsDirectoryPicker ? (
            <button
              type="button"
              disabled={isScanning}
              onClick={onPickLocalDirectory}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-rose-500 px-5 py-3.5 text-sm font-semibold text-white shadow-lg shadow-rose-500/25 transition hover:bg-rose-400 active:scale-[0.99] disabled:opacity-50 sm:flex-none"
            >
              <FolderOpen className="h-4 w-4" />
              {isScanning
                ? scanStatusText || '正在扫描本地目录...'
                : '选择本地影库文件夹'}
            </button>
          ) : (
            <button
              type="button"
              disabled={isScanning}
              onClick={() => webkitDirRef.current?.click()}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-rose-500 px-5 py-3.5 text-sm font-semibold text-white shadow-lg shadow-rose-500/25 transition hover:bg-rose-400 sm:flex-none"
            >
              <FolderOpen className="h-4 w-4" />
              选择本地文件夹
            </button>
          )}

          {supportsDirectoryPicker && (
            <button
              type="button"
              disabled={isScanning}
              onClick={() => webkitDirRef.current?.click()}
              className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3.5 text-xs font-medium text-zinc-200 transition hover:bg-white/10"
            >
              兼容模式选目录
            </button>
          )}

          <input
            ref={webkitDirRef}
            type="file"
            multiple
            webkitdirectory=""
            onChange={(e) => {
              if (e.target.files?.length) {
                onPickFallbackDirectory(e.target.files);
              }
              e.target.value = '';
            }}
            className="hidden"
          />

          <button
            type="button"
            disabled={isScanning}
            onClick={onOpenUpload}
            className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-white/15 bg-white/5 px-4 py-3.5 text-xs font-medium text-white transition hover:bg-white/10"
          >
            <Plus className="h-4 w-4 text-rose-400" />
            手动新建人物并上传
          </button>

          <button
            type="button"
            disabled={isScanning}
            onClick={onLoadDemoLibrary}
            className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-amber-400/25 bg-amber-500/10 px-4 py-3.5 text-xs font-medium text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4 text-amber-400" />
            {isScanning ? '生成演示中...' : '先体验演示影库'}
          </button>
        </div>

        {/* Folder structure hint */}
        <div className="mt-6 rounded-2xl border border-white/10 bg-black/50 p-4 text-xs text-zinc-400">
          <div className="font-medium text-zinc-200">
            本地目录示例（直接选最外层文件夹即可自动分类）：
          </div>
          <div className="mt-2 grid gap-2 font-mono text-[11px] text-zinc-300 sm:grid-cols-2">
            <pre className="rounded-xl bg-white/[0.03] p-2.5">{`我的影库/
├── 人物A/
│   ├── avatar.jpg (可选头像)
│   ├── 01.mp4
│   └── 02.jpg`}</pre>
            <pre className="rounded-xl bg-white/[0.03] p-2.5">{`└── 人物B/
    ├── 夜景.mp4
    └── 旅拍/
        └── 03.png`}</pre>
          </div>
        </div>
      </div>
    </div>
  );
}
