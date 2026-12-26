import type { PrivacyConfig } from '../types/cinema';
import { isMediaGateEnabled } from './mediaGate';

const STORAGE_KEY = 'pc_vault_security_v2';

export const DEFAULT_PRIVACY_CONFIG: PrivacyConfig = {
  enabled: isMediaGateEnabled(),
  pinHash: '',
  salt: '',
  pinLength: 4,
  autoLockMinutes: 5,
  lockOnTabHide: false,
  disguiseTitle: '新标签页',
  hasCompletedSetup: true,
};

export function loadPrivacyConfig(): PrivacyConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PRIVACY_CONFIG };
    const parsed = JSON.parse(raw) as Partial<PrivacyConfig>;
    return {
      ...DEFAULT_PRIVACY_CONFIG,
      ...parsed,
    };
  } catch {
    return { ...DEFAULT_PRIVACY_CONFIG };
  }
}

export function savePrivacyConfig(config: PrivacyConfig): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
}

export function generateSalt(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// Pure-JS standard SHA-256 fallback so PIN verification matches identically
// even on non-HTTPS LAN origins where Web Crypto subtle API is unavailable.
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Bytes(msg: Uint8Array): Uint8Array {
  const len = msg.length;
  const bitLen = len * 8;
  const paddedLen = Math.ceil((len + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(msg);
  padded[len] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 =
        ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^
        ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^
        (w[i - 15] >>> 3);
      const s1 =
        ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^
        ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^
        (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 =
        ((e >>> 6) | (e << 26)) ^
        ((e >>> 11) | (e << 21)) ^
        ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 =
        ((a >>> 2) | (a << 30)) ^
        ((a >>> 13) | (a << 19)) ^
        ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false);
  outView.setUint32(28, h7, false);
  return out;
}

export async function hashPin(pin: string, salt: string): Promise<string> {
  const payload = `private-cinema::${salt}::${pin}`;
  const data = new TextEncoder().encode(payload);

  if (typeof crypto !== 'undefined' && crypto.subtle) {
    let digest = await crypto.subtle.digest('SHA-256', data);
    for (let i = 0; i < 1000; i++) {
      digest = await crypto.subtle.digest('SHA-256', digest);
    }
    const hashBytes = new Uint8Array(digest);
    return Array.from(hashBytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  let bytes = sha256Bytes(data);
  for (let i = 0; i < 1000; i++) {
    bytes = sha256Bytes(bytes);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function createPinConfig(
  pin: string,
  prev: PrivacyConfig,
): Promise<PrivacyConfig> {
  const salt = generateSalt();
  const pinHash = await hashPin(pin, salt);
  const next: PrivacyConfig = {
    ...prev,
    enabled: true,
    salt,
    pinHash,
    pinLength: pin.length,
    hasCompletedSetup: true,
  };
  savePrivacyConfig(next);
  return next;
}

export async function verifyPin(
  pin: string,
  config: PrivacyConfig,
): Promise<boolean> {
  if (!config.enabled || !config.pinHash || !config.salt) return true;
  const candidate = await hashPin(pin, config.salt);
  return candidate === config.pinHash;
}

export function pauseAllMediaElements(): void {
  const videos = document.querySelectorAll('video');
  videos.forEach((video) => {
    try {
      video.pause();
    } catch {
      // ignore
    }
  });
  const audios = document.querySelectorAll('audio');
  audios.forEach((audio) => {
    try {
      audio.pause();
    } catch {
      // ignore
    }
  });
}
