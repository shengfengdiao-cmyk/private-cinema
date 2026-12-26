const DEFAULT_MEDIA_GATE_URL =
  'https://private-cinema-media-gate.shengfengdiao.workers.dev';

const GATE_SESSION_STORAGE_KEY = 'pc_media_gate_session_v1';
const TOKEN_REFRESH_MARGIN_MS = 60_000;

export interface GateSession {
  token: string;
  expiresAt: number;
}

export type GateAuthResult =
  | { ok: true; token: string; expiresAt: number }
  | { ok: false; reason: 'invalid' }
  | { ok: false; reason: 'network'; message: string };

const rawEnvUrl: string | undefined = import.meta.env.VITE_MEDIA_GATE_URL;

export const MEDIA_GATE_URL: string = (
  rawEnvUrl !== undefined ? rawEnvUrl : DEFAULT_MEDIA_GATE_URL
)
  .trim()
  .replace(/\/+$/, '');

export function isMediaGateEnabled(): boolean {
  return MEDIA_GATE_URL.length > 0;
}

let memorySession: GateSession | null = null;

function isSessionValid(session: GateSession | null): session is GateSession {
  return Boolean(
    session &&
      typeof session.token === 'string' &&
      session.token.length > 0 &&
      typeof session.expiresAt === 'number' &&
      Number.isFinite(session.expiresAt) &&
      session.expiresAt > Date.now() + TOKEN_REFRESH_MARGIN_MS,
  );
}

export function getStoredGateSession(): GateSession | null {
  if (isSessionValid(memorySession)) {
    return memorySession;
  }
  try {
    const raw = sessionStorage.getItem(GATE_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<GateSession>;
    const candidate: GateSession = {
      token: typeof parsed.token === 'string' ? parsed.token : '',
      expiresAt: typeof parsed.expiresAt === 'number' ? parsed.expiresAt : 0,
    };
    if (!isSessionValid(candidate)) {
      clearGateSession();
      return null;
    }
    memorySession = candidate;
    return candidate;
  } catch {
    return null;
  }
}

export function saveGateSession(session: GateSession): void {
  memorySession = session;
  try {
    sessionStorage.setItem(GATE_SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota / private browsing restrictions
  }
}

export function clearGateSession(): void {
  memorySession = null;
  try {
    sessionStorage.removeItem(GATE_SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export async function authenticateWithGate(
  password: string,
): Promise<GateAuthResult> {
  if (!isMediaGateEnabled()) {
    return {
      ok: false,
      reason: 'network',
      message: '未配置云端媒体门禁地址',
    };
  }

  try {
    const response = await fetch(`${MEDIA_GATE_URL}/api/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
      cache: 'no-store',
    });

    if (response.status === 401) {
      return { ok: false, reason: 'invalid' };
    }

    if (!response.ok) {
      return {
        ok: false,
        reason: 'network',
        message: '媒体服务暂时不可用，请稍后重试',
      };
    }

    const data = (await response.json()) as {
      ok?: boolean;
      token?: string;
      expiresAt?: number;
    };
    if (
      !data?.ok ||
      typeof data.token !== 'string' ||
      !data.token ||
      typeof data.expiresAt !== 'number'
    ) {
      return {
        ok: false,
        reason: 'network',
        message: '媒体服务返回异常，请重试',
      };
    }

    const session: GateSession = {
      token: data.token,
      expiresAt: data.expiresAt,
    };
    saveGateSession(session);
    return { ok: true, token: session.token, expiresAt: session.expiresAt };
  } catch {
    return {
      ok: false,
      reason: 'network',
      message: '无法连接媒体服务，请检查网络后重试',
    };
  }
}

function encodeMediaKey(rawKey: string): string {
  return rawKey
    .split('/')
    .filter((seg) => seg.length > 0)
    .map((seg) => {
      try {
        return encodeURIComponent(decodeURIComponent(seg));
      } catch {
        return encodeURIComponent(seg);
      }
    })
    .join('/');
}

export function buildGateMediaUrl(rawPath: string, token: string): string {
  const trimmed = rawPath.trim();
  if (
    !trimmed ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('data:')
  ) {
    return trimmed;
  }

  let key = trimmed.replace(/^(\.\/)+/, '').replace(/^\/+/, '');
  if (key.startsWith('media/')) {
    key = key.slice('media/'.length);
  }
  const encodedKey = encodeMediaKey(key);
  return `${MEDIA_GATE_URL}/media/${encodedKey}?token=${encodeURIComponent(token)}`;
}
