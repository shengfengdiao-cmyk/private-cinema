import { useCallback, useEffect, useState } from 'react';
import {
  Delete,
  Lock,
  ShieldCheck,
  Sparkles,
  Unlock,
} from 'lucide-react';
import type { PrivacyConfig } from '../types/cinema';
import { createPinConfig, verifyPin } from '../services/privacyLock';

interface LockScreenProps {
  mode: 'unlock' | 'setup';
  config: PrivacyConfig;
  useRemoteGate?: boolean;
  onRemoteUnlock?: (
    pin: string,
  ) => Promise<{ ok: true } | { ok: false; message: string }>;
  onUnlocked: () => void;
  onConfigUpdated: (next: PrivacyConfig) => void;
  onSkipSetup?: () => void;
}

const KEYPAD = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'];

export function LockScreen({
  mode,
  config,
  useRemoteGate = false,
  onRemoteUnlock,
  onUnlocked,
  onConfigUpdated,
  onSkipSetup,
}: LockScreenProps) {
  const effectiveMode = useRemoteGate ? 'unlock' : mode;
  const [setupLength, setSetupLength] = useState<4 | 6>(
    config.pinLength === 6 ? 6 : 4,
  );
  const targetLength =
    effectiveMode === 'setup'
      ? setupLength
      : useRemoteGate
        ? 4
        : config.pinLength || 4;

  const [step, setStep] = useState<'enter' | 'confirm'>('enter');
  const [firstPin, setFirstPin] = useState('');
  const [input, setInput] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [shaking, setShaking] = useState(false);
  const [busy, setBusy] = useState(false);

  const triggerError = useCallback((msg: string) => {
    setErrorMsg(msg);
    setShaking(true);
    setInput('');
    window.setTimeout(() => setShaking(false), 450);
  }, []);

  const submitPin = useCallback(
    async (pinValue: string) => {
      if (!pinValue) return;
      setBusy(true);
      try {
        if (effectiveMode === 'unlock') {
          if (useRemoteGate && onRemoteUnlock) {
            const res = await onRemoteUnlock(pinValue);
            if (res.ok) {
              setErrorMsg('');
              setInput('');
              onUnlocked();
            } else {
              triggerError(res.message);
            }
            return;
          }

          const ok = await verifyPin(pinValue, config);
          if (ok) {
            setErrorMsg('');
            setInput('');
            onUnlocked();
          } else {
            triggerError('密码不正确，请重试');
          }
          return;
        }

        // setup mode
        if (step === 'enter') {
          setFirstPin(pinValue);
          setInput('');
          setErrorMsg('');
          setStep('confirm');
        } else {
          if (pinValue !== firstPin) {
            setStep('enter');
            setFirstPin('');
            triggerError('两次输入的密码不一致，请重新设置');
            return;
          }
          const next = await createPinConfig(pinValue, config);
          onConfigUpdated(next);
          onUnlocked();
        }
      } finally {
        setBusy(false);
      }
    },
    [
      effectiveMode,
      useRemoteGate,
      onRemoteUnlock,
      config,
      step,
      firstPin,
      onUnlocked,
      onConfigUpdated,
      triggerError,
    ],
  );

  const handleDigit = useCallback(
    (digit: string) => {
      if (busy) return;
      setErrorMsg('');
      setInput((prev) => {
        if (prev.length >= targetLength) return prev;
        const next = prev + digit;
        if (next.length === targetLength) {
          void submitPin(next);
        }
        return next;
      });
    },
    [busy, targetLength, submitPin],
  );

  const handleDelete = useCallback(() => {
    if (busy) return;
    setInput((prev) => prev.slice(0, -1));
  }, [busy]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleDelete();
      } else if (e.key === 'Enter' && input.length > 0 && !busy) {
        e.preventDefault();
        void submitPin(input);
      } else if (
        e.key === 'Escape' &&
        effectiveMode === 'setup' &&
        step === 'confirm'
      ) {
        setStep('enter');
        setFirstPin('');
        setInput('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleDigit, handleDelete, effectiveMode, step, input, busy, submitPin]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-[#060609] px-5 text-white select-none">
      {/* Ambient subtle cinema glow */}
      <div className="pointer-events-none absolute -top-32 left-1/2 h-96 w-96 -translate-x-1/2 rounded-full bg-rose-600/15 blur-[120px]" />
      <div className="pointer-events-none absolute -bottom-40 right-1/4 h-80 w-80 rounded-full bg-indigo-600/12 blur-[120px]" />

      <div className="relative z-10 flex w-full max-w-sm flex-col items-center">
        {/* Icon badge */}
        <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] shadow-2xl backdrop-blur-xl">
          {effectiveMode === 'unlock' ? (
            <Lock className="h-7 w-7 text-rose-400" />
          ) : (
            <ShieldCheck className="h-7 w-7 text-rose-400" />
          )}
        </div>

        <h1 className="text-xl font-semibold tracking-tight text-white">
          {effectiveMode === 'unlock'
            ? '私人影院已锁定'
            : step === 'enter'
              ? '设置隐私密码锁'
              : '请再次输入以确认'}
        </h1>
        <p className="mt-1.5 text-center text-xs leading-relaxed text-zinc-400">
          {effectiveMode === 'unlock'
            ? `请输入 ${targetLength} 位隐私密码（支持键盘直接输入）`
            : step === 'enter'
              ? '密码仅以加密摘要保存在本机浏览器，每次打开需解锁，支持一键锁屏'
              : '再次输入相同数字完成加密设置'}
        </p>

        {/* PIN length switch during initial setup */}
        {effectiveMode === 'setup' && step === 'enter' && (
          <div className="mt-4 inline-flex rounded-full border border-white/10 bg-white/[0.04] p-1 text-xs">
            {([4, 6] as const).map((len) => (
              <button
                key={len}
                type="button"
                onClick={() => {
                  setSetupLength(len);
                  setInput('');
                  setErrorMsg('');
                }}
                className={`rounded-full px-3.5 py-1 font-medium transition ${
                  setupLength === len
                    ? 'bg-rose-500 text-white shadow'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {len} 位密码
              </button>
            ))}
          </div>
        )}

        {/* PIN Dots */}
        <div
          className={`mt-7 flex items-center gap-4 ${shaking ? 'animate-shake' : ''}`}
        >
          {Array.from({ length: targetLength }).map((_, idx) => {
            const filled = idx < input.length;
            return (
              <div
                key={idx}
                className={`h-3.5 w-3.5 rounded-full border transition-all duration-150 ${
                  filled
                    ? 'scale-110 border-rose-400 bg-rose-500 shadow-[0_0_12px_rgba(244,63,94,0.65)]'
                    : 'border-white/25 bg-white/5'
                }`}
              />
            );
          })}
        </div>

        {/* Status / Error message */}
        <div className="mt-3 flex h-5 items-center justify-center">
          {errorMsg ? (
            <span className="text-xs font-medium text-rose-400">{errorMsg}</span>
          ) : busy ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
              <Unlock className="h-3.5 w-3.5 animate-pulse" />
              正在验证...
            </span>
          ) : (
            <span className="text-[11px] text-zinc-500">
              {useRemoteGate
                ? '云端私密媒体门禁验证 · 解锁后发放 24 小时临时访问令牌'
                : '隐私密码锁用于保护界面访问，密码摘要保存在本机浏览器'}
            </span>
          )}
        </div>

        {/* Numeric Keypad */}
        <div className="mt-5 grid w-full max-w-[276px] grid-cols-3 gap-3.5">
          {KEYPAD.map((key, idx) => {
            if (key === '') {
              return <div key={`empty-${idx}`} />;
            }
            if (key === 'del') {
              return (
                <button
                  key="del"
                  type="button"
                  onClick={handleDelete}
                  disabled={busy || input.length === 0}
                  aria-label="删除一位"
                  className="flex h-16 items-center justify-center rounded-full border border-white/5 bg-white/[0.03] text-zinc-300 transition hover:bg-white/10 active:scale-95 disabled:opacity-30"
                >
                  <Delete className="h-5 w-5" />
                </button>
              );
            }
            return (
              <button
                key={key}
                type="button"
                onClick={() => handleDigit(key)}
                disabled={busy}
                className="flex h-16 items-center justify-center rounded-full border border-white/10 bg-white/[0.06] text-2xl font-medium text-white transition hover:border-white/20 hover:bg-white/[0.12] active:scale-95 active:bg-rose-500/25"
              >
                {key}
              </button>
            );
          })}
        </div>

        {/* Bottom actions */}
        <div className="mt-7 flex items-center gap-5 text-xs text-zinc-500">
          {effectiveMode === 'setup' && step === 'confirm' && (
            <button
              type="button"
              onClick={() => {
                setStep('enter');
                setFirstPin('');
                setInput('');
                setErrorMsg('');
              }}
              className="text-zinc-400 transition hover:text-white"
            >
              返回重新输入
            </button>
          )}
          {effectiveMode === 'setup' && onSkipSetup && (
            <button
              type="button"
              onClick={onSkipSetup}
              className="inline-flex items-center gap-1 text-zinc-400 transition hover:text-white"
            >
              <Sparkles className="h-3.5 w-3.5" />
              取消修改
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
