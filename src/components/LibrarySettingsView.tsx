import { useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  EyeOff,
  FolderOpen,
  FolderSync,
  Globe,
  HardDrive,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { LibraryStats, PrivacyConfig } from '../types/cinema';
import { formatBytes } from '../services/mediaScanner';

interface LibrarySettingsViewProps {
  stats: LibraryStats;
  privacyConfig: PrivacyConfig;
  savedFolderName: string | null;
  needsReconnect: boolean;
  isScanning: boolean;
  scanStatusText: string;
  supportsDirectoryPicker: boolean;
  isDemoMode: boolean;
  hasHostedLibrary: boolean;
  isRemoteMediaGate?: boolean;
  hostedCount: number;
  uploadedCount: number;
  onPickLocalDirectory: () => Promise<void>;
  onReconnectSavedDirectory: () => Promise<void>;
  onPickFallbackDirectory: (files: FileList) => void;
  onRescanDirectory: () => Promise<void>;
  onSwitchToHostedLibrary: () => void;
  onLoadDemoLibrary: () => Promise<void>;
  onClearDemoLibrary: () => void;
  onUpdatePrivacyConfig: (patch: Partial<PrivacyConfig>) => void;
  onOpenPinSetup: () => void;
  onDisablePin: () => void;
  onLockNow: () => void;
  onClearThumbCache: () => Promise<void>;
  onClearBrowserUploads: () => Promise<void>;
}

export function LibrarySettingsView({
  stats,
  privacyConfig,
  savedFolderName,
  needsReconnect,
  isScanning,
  scanStatusText,
  supportsDirectoryPicker,
  isDemoMode,
  hasHostedLibrary,
  isRemoteMediaGate = false,
  hostedCount,
  uploadedCount,
  onPickLocalDirectory,
  onReconnectSavedDirectory,
  onPickFallbackDirectory,
  onRescanDirectory,
  onSwitchToHostedLibrary,
  onLoadDemoLibrary,
  onClearDemoLibrary,
  onUpdatePrivacyConfig,
  onOpenPinSetup,
  onDisablePin,
  onLockNow,
  onClearThumbCache,
  onClearBrowserUploads,
}: LibrarySettingsViewProps) {
  const webkitDirInputRef = useRef<HTMLInputElement | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const flashNotice = (text: string) => {
    setStatusNotice(text);
    window.setTimeout(() => {
      setStatusNotice((curr) => (curr === text ? null : curr));
    }, 2600);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[#07070a]">
      <header className="shrink-0 border-b border-white/10 bg-[#07070a]/90 px-4 pt-4 pb-3.5 backdrop-blur-xl sm:px-6">
        <div className="mx-auto flex max-w-4xl items-center justify-between">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-bold text-white sm:text-xl">
              <HardDrive className="h-5 w-5 text-rose-400" />
              影库与隐私安全
            </h1>
            <p className="mt-0.5 text-xs text-zinc-400">
              内置线上影库与本地直读切换 · 管理隐私密码锁 · 托管与缓存说明
            </p>
          </div>
          <button
            type="button"
            onClick={onLockNow}
            className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-500/15 px-3.5 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/25"
          >
            <Lock className="h-3.5 w-3.5" />
            立即锁屏
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-4 pt-5 pb-10 sm:px-6">
        <div className="mx-auto max-w-4xl space-y-5">
          {statusNotice && (
            <div className="flex items-center gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/15 px-4 py-2.5 text-xs text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              {statusNotice}
            </div>
          )}

          {/* SECTION 1: LOCAL MEDIA FOLDER */}
          <section className="rounded-3xl border border-white/10 bg-zinc-950/90 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-base font-semibold text-white">
                  <FolderOpen className="h-5 w-5 text-rose-400" />
                  本地影库文件夹（直读不拷贝）
                </h2>
                <p className="mt-1 text-xs text-zinc-400">
                  自动把每个一级子文件夹识别为一个「人物」，直接读取硬盘原片播放，不占双倍空间。
                </p>
              </div>
              <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11px] font-medium text-zinc-300">
                {stats.sourceLabel}
              </span>
            </div>

            {/* Saved Folder 1-click Reconnect Banner */}
            {needsReconnect && savedFolderName && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/35 bg-rose-500/10 p-3.5">
                <div className="text-xs">
                  <p className="font-semibold text-white">
                    检测到上次连接的本地影库：{savedFolderName}
                  </p>
                  <p className="mt-0.5 text-zinc-300">
                    浏览器重启后需点击一次授权即可恢复读取
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isScanning}
                  onClick={onReconnectSavedDirectory}
                  className="inline-flex items-center gap-1.5 rounded-full bg-rose-500 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-400 disabled:opacity-50"
                >
                  <FolderSync className="h-3.5 w-3.5" />
                  一键恢复文件夹
                </button>
              </div>
            )}

            {/* Stats grid */}
            <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-2xl border border-white/5 bg-white/[0.03] p-3">
                <div className="text-[11px] text-zinc-400">识别人物</div>
                <div className="mt-1 text-lg font-bold text-white">
                  {stats.totalPeople}
                </div>
              </div>
              <div className="rounded-2xl border border-white/5 bg-white/[0.03] p-3">
                <div className="text-[11px] text-zinc-400">视频数量</div>
                <div className="mt-1 text-lg font-bold text-rose-400">
                  {stats.totalVideos}
                </div>
              </div>
              <div className="rounded-2xl border border-white/5 bg-white/[0.03] p-3">
                <div className="text-[11px] text-zinc-400">图集 / 照片</div>
                <div className="mt-1 text-lg font-bold text-sky-400">
                  {stats.totalImages}
                </div>
              </div>
              <div className="rounded-2xl border border-white/5 bg-white/[0.03] p-3">
                <div className="text-[11px] text-zinc-400">影库体积</div>
                <div className="mt-1 text-lg font-bold text-zinc-100">
                  {formatBytes(stats.totalSize)}
                </div>
              </div>
            </div>

            {isScanning && (
              <div className="mt-3 flex items-center gap-2 text-xs text-rose-300">
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                {scanStatusText || '正在扫描本地文件夹...'}
              </div>
            )}

            {/* Action Buttons */}
            <div className="mt-4 flex flex-wrap gap-2.5">
              {supportsDirectoryPicker && (
                <button
                  type="button"
                  disabled={isScanning}
                  onClick={onPickLocalDirectory}
                  className="inline-flex items-center gap-2 rounded-xl bg-rose-500 px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-rose-500/20 transition hover:bg-rose-400 disabled:opacity-50"
                >
                  <FolderOpen className="h-4 w-4" />
                  {stats.folderName ? '切换本地影库文件夹' : '选择本地影库文件夹'}
                </button>
              )}

              <button
                type="button"
                disabled={isScanning}
                onClick={() => webkitDirInputRef.current?.click()}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-medium transition ${
                  supportsDirectoryPicker
                    ? 'border border-white/15 bg-white/5 text-zinc-200 hover:bg-white/10'
                    : 'bg-rose-500 font-semibold text-white hover:bg-rose-400'
                }`}
              >
                <FolderOpen className="h-4 w-4" />
                {supportsDirectoryPicker
                  ? '兼容模式选择文件夹'
                  : '选择本地文件夹（Safari/移动端）'}
              </button>
              <input
                ref={webkitDirInputRef}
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

              {(stats.sourceMode === 'fs-readwrite' ||
                stats.sourceMode === 'fs-read') && (
                <button
                  type="button"
                  disabled={isScanning}
                  onClick={onRescanDirectory}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-xs text-zinc-200 hover:bg-white/10 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isScanning ? 'animate-spin' : ''}`} />
                  重新扫描
                </button>
              )}

              {stats.sourceMode === 'hosted' && (
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-medium text-emerald-200">
                  <Globe className="h-3.5 w-3.5 text-emerald-400" />
                  当前已启用内置线上影库 ({hostedCount})
                </span>
              )}

              {hasHostedLibrary && stats.sourceMode !== 'hosted' && (
                <button
                  type="button"
                  disabled={isScanning}
                  onClick={onSwitchToHostedLibrary}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/15 px-4 py-2.5 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/25 disabled:opacity-50"
                >
                  <Globe className="h-3.5 w-3.5 text-emerald-400" />
                  切回内置线上影库 ({hostedCount})
                </button>
              )}

              {isDemoMode ? (
                <button
                  type="button"
                  onClick={onClearDemoLibrary}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200 hover:bg-amber-500/20"
                >
                  退出演示数据
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isScanning}
                  onClick={onLoadDemoLibrary}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-xs text-zinc-300 hover:bg-white/10"
                >
                  <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                  体验演示影库
                </button>
              )}
            </div>

            {/* Recommended Directory Structure Diagram */}
            <div className="mt-4 rounded-2xl border border-white/10 bg-black/50 p-3.5 font-mono text-[11px] leading-relaxed text-zinc-300">
              <div className="mb-1.5 font-sans text-xs font-medium text-zinc-400">
                推荐的本地文件夹结构（放入后直接选择外层目录即可）：
              </div>
              <pre className="overflow-x-auto text-zinc-300">{`我的私人影院/
├── 人物A/               ← 自动识别为「人物A」
│   ├── avatar.jpg       ← 可选：自动设为人物头像
│   ├── 01.mp4
│   └── 合照.jpg
└── 人物B/               ← 自动识别为「人物B」
    └── 旅拍短片.mp4`}</pre>
            </div>
          </section>

          {/* SECTION 2: PRIVACY LOCK SETTINGS */}
          <section className="rounded-3xl border border-white/10 bg-zinc-950/90 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-base font-semibold text-white">
                  <ShieldCheck className="h-5 w-5 text-rose-400" />
                  隐私密码锁
                </h2>
                <p className="mt-1 text-xs text-zinc-400">
                  每次打开页面都需要输入密码，观影时可点击右上角或按键盘 <kbd className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-white">L</kbd> 瞬间锁屏并暂停声音。
                </p>
              </div>

              <span
                className={`rounded-full px-3 py-1 text-xs font-medium ${
                  privacyConfig.enabled
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-zinc-800 text-zinc-400'
                }`}
              >
                {isRemoteMediaGate
                  ? '已启用（云端门禁验证）'
                  : privacyConfig.enabled
                    ? `已开启（${privacyConfig.pinLength} 位密码）`
                    : '未开启'}
              </span>
            </div>

            <div className="mt-4 flex flex-wrap gap-2.5">
              {!isRemoteMediaGate && (
                <button
                  type="button"
                  onClick={onOpenPinSetup}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-4 py-2 text-xs font-medium text-white hover:bg-white/15"
                >
                  <KeyRound className="h-3.5 w-3.5 text-rose-400" />
                  {privacyConfig.enabled ? '修改密码' : '立即设置密码锁'}
                </button>
              )}

              {(isRemoteMediaGate || privacyConfig.enabled) && (
                <>
                  <button
                    type="button"
                    onClick={onLockNow}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500/20 px-4 py-2 text-xs font-medium text-rose-200 hover:bg-rose-500/30"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    一键锁屏
                  </button>
                  {!isRemoteMediaGate && (
                    <button
                      type="button"
                      onClick={() => {
                        onDisablePin();
                        flashNotice('已关闭隐私密码锁');
                      }}
                      className="rounded-xl border border-white/10 px-4 py-2 text-xs text-zinc-400 hover:bg-white/5 hover:text-zinc-200"
                    >
                      关闭密码锁
                    </button>
                  )}
                </>
              )}
            </div>

            {(isRemoteMediaGate || privacyConfig.enabled) && (
              <div className="mt-4 space-y-3 border-t border-white/10 pt-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-zinc-300">
                    <Clock className="h-4 w-4 text-zinc-400" />
                    无操作自动锁屏
                  </div>
                  <div className="inline-flex rounded-xl border border-white/10 bg-white/[0.04] p-0.5">
                    {[
                      [0, '关闭'],
                      [1, '1分钟'],
                      [5, '5分钟'],
                      [15, '15分钟'],
                    ].map(([mins, label]) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() =>
                          onUpdatePrivacyConfig({ autoLockMinutes: Number(mins) })
                        }
                        className={`rounded-lg px-2.5 py-1 transition ${
                          privacyConfig.autoLockMinutes === mins
                            ? 'bg-rose-500 text-white'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex cursor-pointer items-center justify-between gap-3">
                  <span className="flex items-center gap-2 text-zinc-300">
                    <EyeOff className="h-4 w-4 text-zinc-400" />
                    切换浏览器标签页或最小化时自动锁屏
                  </span>
                  <input
                    type="checkbox"
                    checked={privacyConfig.lockOnTabHide}
                    onChange={(e) =>
                      onUpdatePrivacyConfig({ lockOnTabHide: e.target.checked })
                    }
                    className="h-4 w-4 accent-rose-500"
                  />
                </label>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-zinc-300">锁屏时浏览器标签页伪装标题</span>
                  <input
                    type="text"
                    value={privacyConfig.disguiseTitle}
                    onChange={(e) =>
                      onUpdatePrivacyConfig({ disguiseTitle: e.target.value })
                    }
                    placeholder="新标签页"
                    className="w-40 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-white outline-none focus:border-rose-500"
                  />
                </div>
              </div>
            )}
          </section>

          {/* SECTION 3: HOSTING, PRIVACY & CACHE */}
          <section className="rounded-3xl border border-white/10 bg-zinc-950/90 p-5">
            <h2 className="flex items-center gap-2 text-base font-semibold text-white">
              <Globe className="h-5 w-5 text-zinc-200" />
              {isRemoteMediaGate
                ? '云端私密影库与隐私说明'
                : '线上影库与隐私说明'}
            </h2>
            {hasHostedLibrary ? (
              <>
                <p className="mt-2 text-xs leading-relaxed text-zinc-300">
                  {isRemoteMediaGate ? (
                    <>
                      当前站点已启用<strong>私密云端影库（Cloudflare R2 + 门禁验证）</strong>，同时完整保留<strong>本地硬盘文件夹直读</strong>与浏览器本地上传能力：
                    </>
                  ) : (
                    <>
                      当前站点已启用<strong>内置线上影库</strong>，同时完整保留<strong>本地硬盘文件夹直读</strong>与浏览器本地上传能力：
                    </>
                  )}
                </p>
                <ul className="mt-2.5 space-y-1.5 text-xs text-zinc-400">
                  <li>
                    {isRemoteMediaGate ? (
                      <>
                        • <strong>云端私密存储</strong>：所有媒体与清单均存放在私有 Cloudflare R2 存储桶中，需通过密码向服务端门禁换取 24 小时临时签名令牌方可读取；一键锁屏或过期后立即清空令牌与内存状态。
                      </>
                    ) : (
                      <>
                        • <strong>内置线上影库</strong>：静态媒体作品可跨设备直接打开浏览。
                      </>
                    )}
                  </li>
                  <li>
                    • <strong>本地硬盘直读 / 本机上传</strong>：通过上方按钮连接的本地文件夹或手动上传的文件，均仅留在当前设备并由浏览器本地解码播放，<strong>绝不会上传到网络或仓库</strong>。
                  </li>
                  <li>
                    • <strong>个人记录</strong>：人物自定义资料与备注均仅保存在本机浏览器存储中。
                  </li>
                </ul>
              </>
            ) : (
              <>
                <p className="mt-2 text-xs leading-relaxed text-zinc-300">
                  当前未启用内置线上影库，处于<strong>纯本地运行模式</strong>：
                </p>
                <ul className="mt-2.5 space-y-1.5 text-xs text-zinc-400">
                  <li>
                    • 你的本地文件夹与浏览器内上传的照片、视频均仅留在当前设备，由浏览器本地直接解码播放，<strong>零上传、零流量消耗</strong>。
                  </li>
                  <li>
                    • 隐私密码摘要、人物自定义资料与备注均仅保存在本机浏览器存储中。
                  </li>
                </ul>
              </>
            )}

            <div className="mt-4 flex flex-wrap gap-2.5 border-t border-white/10 pt-4">
              <button
                type="button"
                onClick={async () => {
                  await onClearThumbCache();
                  flashNotice('已清理封面缩略图缓存（不影响本地原文件）');
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2 text-xs text-zinc-300 hover:bg-white/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
                清理缩略图缓存
              </button>

              {uploadedCount > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    await onClearBrowserUploads();
                    flashNotice('已清空浏览器内保存的上传文件');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/25 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-300 hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  清空浏览器本地上传库 ({uploadedCount})
                </button>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
