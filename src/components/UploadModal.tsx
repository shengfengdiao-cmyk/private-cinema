import { useRef, useState } from 'react';
import {
  CheckCircle2,
  Film,
  HardDrive,
  Image as ImageIcon,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import type { PersonSummary } from '../types/cinema';
import {
  detectMediaKind,
  formatBytes,
  sanitizeFolderName,
} from '../services/mediaScanner';

interface UploadModalProps {
  isOpen: boolean;
  initialPersonId?: string;
  people: PersonSummary[];
  canWriteLocalFolder: boolean;
  localFolderName?: string;
  onClose: () => void;
  onSubmitUpload: (payload: {
    personId: string;
    isNewPerson: boolean;
    bio?: string;
    files: File[];
  }) => Promise<{ count: number; personId: string }>;
}

export function UploadModal({
  isOpen,
  initialPersonId,
  people,
  canWriteLocalFolder,
  localFolderName,
  onClose,
  onSubmitUpload,
}: UploadModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [mode, setMode] = useState<'existing' | 'new'>(
    initialPersonId || people.length > 0 ? 'existing' : 'new',
  );
  const [selectedPersonId, setSelectedPersonId] = useState<string>(
    initialPersonId || people[0]?.id || '',
  );
  const [newPersonName, setNewPersonName] = useState('');
  const [newPersonBio, setNewPersonBio] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  if (!isOpen) return null;

  const appendFiles = (incoming: FileList | File[]) => {
    const valid: File[] = [];
    for (const f of Array.from(incoming)) {
      if (detectMediaKind(f.name, f.type)) {
        valid.push(f);
      }
    }
    if (valid.length === 0) {
      setErrorMsg('请选择常见的视频（MP4/WebM/MOV）或图片（JPG/PNG/WebP/GIF）文件');
      return;
    }
    setErrorMsg('');
    setFiles((prev) => [...prev, ...valid]);
  };

  const handleSubmit = async () => {
    setErrorMsg('');
    const isNew = mode === 'new' || people.length === 0;
    const targetPerson = isNew
      ? sanitizeFolderName(newPersonName)
      : selectedPersonId || people[0]?.id || '';

    if (!targetPerson) {
      setErrorMsg(isNew ? '请先输入人物名称' : '请选择归属人物');
      return;
    }
    if (files.length === 0) {
      setErrorMsg('请至少选择一个照片或视频文件');
      return;
    }

    setUploading(true);
    try {
      await onSubmitUpload({
        personId: targetPerson,
        isNewPerson: isNew,
        bio: isNew ? newPersonBio.trim() : undefined,
        files,
      });
      setFiles([]);
      setNewPersonName('');
      setNewPersonBio('');
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : '保存文件时出错，请检查权限后重试',
      );
    } finally {
      setUploading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={() => {
        if (!uploading) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-white/10 bg-zinc-950 shadow-2xl sm:rounded-3xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2">
            <Upload className="h-5 w-5 text-rose-400" />
            <h2 className="text-base font-semibold text-white">
              上传照片或视频到人物
            </h2>
          </div>
          <button
            type="button"
            disabled={uploading}
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white/5 text-zinc-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-xs">
          {/* Storage target badge */}
          <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-emerald-200">
            <HardDrive className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            <div className="leading-relaxed">
              {canWriteLocalFolder ? (
                <>
                  已获得本地写入权限：文件将直接保存到你的本地文件夹{' '}
                  <strong className="font-mono text-white">
                    {localFolderName}/&lt;人物名&gt;/
                  </strong>
                  ，绝不上传云端。
                </>
              ) : (
                <>
                  文件将保存在你<strong>本机浏览器的私人存储</strong>中，不上传任何服务器（若先连接本地桌面文件夹，还可直接写入硬盘子目录）。
                </>
              )}
            </div>
          </div>

          {/* Existing vs New Person Selector */}
          {people.length > 0 && (
            <div className="inline-flex w-full rounded-xl border border-white/10 bg-white/[0.04] p-1">
              <button
                type="button"
                onClick={() => setMode('existing')}
                className={`flex-1 rounded-lg py-2 font-medium transition ${
                  mode === 'existing'
                    ? 'bg-white/15 text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                选择已有人物
              </button>
              <button
                type="button"
                onClick={() => setMode('new')}
                className={`flex flex-1 items-center justify-center gap-1 rounded-lg py-2 font-medium transition ${
                  mode === 'new'
                    ? 'bg-rose-500 text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <UserPlus className="h-3.5 w-3.5" />
                新建人物
              </button>
            </div>
          )}

          {mode === 'existing' && people.length > 0 ? (
            <div>
              <label className="block text-zinc-400">归属人物</label>
              <div className="mt-2 flex flex-wrap gap-2">
                {people.map((p) => {
                  const active = (selectedPersonId || people[0]?.id) === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedPersonId(p.id)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                        active
                          ? 'border-rose-400 bg-rose-500/20 text-white'
                          : 'border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10'
                      }`}
                    >
                      {active && <CheckCircle2 className="h-3.5 w-3.5 text-rose-400" />}
                      {p.name}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label className="block text-zinc-400">新人物名称 *</label>
                <input
                  type="text"
                  value={newPersonName}
                  onChange={(e) => setNewPersonName(e.target.value)}
                  placeholder="例如：林夕、旅行合集、闺蜜..."
                  className="mt-1.5 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-sm text-white outline-none focus:border-rose-500"
                />
              </div>
              <div>
                <label className="block text-zinc-400">人物简介（可选）</label>
                <input
                  type="text"
                  value={newPersonBio}
                  onChange={(e) => setNewPersonBio(e.target.value)}
                  placeholder="例如：胶片与生活记录"
                  className="mt-1.5 w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-rose-500"
                />
              </div>
            </div>
          )}

          {/* Drag & Drop Picker */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              if (e.dataTransfer.files?.length) {
                appendFiles(e.dataTransfer.files);
              }
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 text-center transition ${
              isDragging
                ? 'border-rose-400 bg-rose-500/10'
                : 'border-white/15 bg-white/[0.02] hover:border-white/30 hover:bg-white/[0.04]'
            }`}
          >
            <Upload className="h-7 w-7 text-rose-400" />
            <p className="mt-2 text-sm font-medium text-white">
              点击选择或拖拽照片 / 视频到这里
            </p>
            <p className="mt-1 text-[11px] text-zinc-400">
              支持 MP4、WebM、MOV、JPG、PNG、WebP、GIF 等批量导入
            </p>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="video/*,image/*"
              onChange={(e) => {
                if (e.target.files?.length) appendFiles(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
            />
          </div>

          {/* Selected Files Queue */}
          {files.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-zinc-400">
                <span>已选择 {files.length} 个文件</span>
                <button
                  type="button"
                  onClick={() => setFiles([])}
                  className="text-rose-400 hover:underline"
                >
                  清空列表
                </button>
              </div>
              <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                {files.map((file, idx) => {
                  const kind = detectMediaKind(file.name, file.type);
                  return (
                    <div
                      key={`${file.name}-${file.size}-${idx}`}
                      className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2"
                    >
                      {kind === 'video' ? (
                        <Film className="h-4 w-4 shrink-0 text-rose-400" />
                      ) : (
                        <ImageIcon className="h-4 w-4 shrink-0 text-sky-400" />
                      )}
                      <span className="min-w-0 flex-1 truncate text-zinc-200">
                        {file.name}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-zinc-500">
                        {formatBytes(file.size)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setFiles((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="text-zinc-500 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {errorMsg && (
            <p className="rounded-xl bg-rose-500/15 px-3 py-2 text-xs text-rose-300">
              {errorMsg}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 border-t border-white/10 px-5 py-3.5">
          <button
            type="button"
            disabled={uploading}
            onClick={onClose}
            className="rounded-xl border border-white/10 px-4 py-2 text-xs text-zinc-300 hover:bg-white/5"
          >
            取消
          </button>
          <button
            type="button"
            disabled={uploading || files.length === 0}
            onClick={handleSubmit}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500 px-5 py-2 text-xs font-semibold text-white shadow-lg shadow-rose-500/20 hover:bg-rose-400 disabled:opacity-45"
          >
            {uploading ? '正在保存...' : `添加到影库 (${files.length})`}
          </button>
        </div>
      </div>
    </div>
  );
}
