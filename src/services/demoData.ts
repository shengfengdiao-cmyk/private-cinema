import type { MediaItem, PersonMeta } from '../types/cinema';

interface PosterSpec {
  id: string;
  personId: string;
  title: string;
  subtitle: string;
  tag: string;
  colors: [string, string, string];
  accent: string;
  kind: 'image' | 'video';
}

const DEMO_PEOPLE_META: PersonMeta[] = [
  {
    personId: '林夕',
    displayName: '林夕',
    bio: '胶片质感与午后光影 · 私人收藏演示人物',
    tags: ['胶片', '人像', '午后'],
    pinned: true,
  },
  {
    personId: '苏禾',
    displayName: '苏禾',
    bio: '霓虹夜景与城市漫游 · 短片演示合集',
    tags: ['夜景', '霓虹', '短片'],
  },
  {
    personId: '陈屿',
    displayName: '陈屿',
    bio: '海岸日落与旅拍日常 · 静态与动态混排',
    tags: ['旅行', '海边', '日落'],
  },
];

const DEMO_SPECS: PosterSpec[] = [
  {
    id: 'demo:linxi-video-1',
    personId: '林夕',
    title: '午后窗边的风（演示短片）',
    subtitle: '35mm Film Look · 01',
    tag: '动态短片',
    colors: ['#1f1024', '#5c2142', '#e07a5f'],
    accent: '#ffd166',
    kind: 'video',
  },
  {
    id: 'demo:suhe-video-1',
    personId: '苏禾',
    title: '雨夜霓虹漫步（演示短片）',
    subtitle: 'Midnight Neon · 02',
    tag: '夜色短片',
    colors: ['#070b1e', '#1a2456', '#7b2cbf'],
    accent: '#ff4d8d',
    kind: 'video',
  },
  {
    id: 'demo:linxi-photo-1',
    personId: '林夕',
    title: '金色斜阳 · 胶片抓拍',
    subtitle: 'Golden Hour · Portra 400',
    tag: '写真照片',
    colors: ['#1b130f', '#6b3e26', '#d99b66'],
    accent: '#ffe5b4',
    kind: 'image',
  },
  {
    id: 'demo:chenyu-video-1',
    personId: '陈屿',
    title: '海岸线黄昏（演示短片）',
    subtitle: 'Ocean Sunset · 03',
    tag: '旅拍短片',
    colors: ['#081c2b', '#1b4965', '#ee6c4d'],
    accent: '#ffd6a5',
    kind: 'video',
  },
  {
    id: 'demo:suhe-photo-1',
    personId: '苏禾',
    title: '天台微风与城市星火',
    subtitle: 'Rooftop Bokeh · 50mm f/1.4',
    tag: '夜色写真',
    colors: ['#0a0d18', '#1f2d5a', '#c9184a'],
    accent: '#ff758f',
    kind: 'image',
  },
  {
    id: 'demo:chenyu-photo-1',
    personId: '陈屿',
    title: '蓝调时刻的灯塔',
    subtitle: 'Blue Hour · Coastline',
    tag: '旅拍照片',
    colors: ['#061326', '#163a5f', '#457b9d'],
    accent: '#a8dadc',
    kind: 'image',
  },
  {
    id: 'demo:linxi-photo-2',
    personId: '林夕',
    title: '旧书店角落的剪影',
    subtitle: 'Quiet Afternoon · 04',
    tag: '胶片照片',
    colors: ['#151218', '#3c2a4d', '#8e5572'],
    accent: '#f4acb7',
    kind: 'image',
  },
  {
    id: 'demo:suhe-photo-2',
    personId: '苏禾',
    title: '便利店暖光与雨滴',
    subtitle: 'Late Night Cinema · 05',
    tag: '电影感',
    colors: ['#0d131a', '#1b4332', '#2d6a4f'],
    accent: '#95d5b2',
    kind: 'image',
  },
];

function drawCinemaFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  spec: PosterSpec,
  t: number,
): void {
  const grad = ctx.createLinearGradient(0, 0, width * 0.6, height);
  grad.addColorStop(0, spec.colors[0]);
  grad.addColorStop(0.55, spec.colors[1]);
  grad.addColorStop(1, spec.colors[2]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Soft glowing bokeh orbs
  for (let i = 0; i < 6; i++) {
    const phase = t * Math.PI * 2 + i * 1.15;
    const cx = width * (0.2 + 0.6 * ((Math.sin(phase * 0.7 + i) + 1) / 2));
    const cy = height * (0.18 + 0.56 * ((Math.cos(phase * 0.5 + i * 1.7) + 1) / 2));
    const r = width * (0.14 + (i % 3) * 0.08);
    const orb = ctx.createRadialGradient(cx, cy, 4, cx, cy, r);
    orb.addColorStop(0, `${spec.accent}66`);
    orb.addColorStop(0.5, `${spec.accent}22`);
    orb.addColorStop(1, `${spec.accent}00`);
    ctx.fillStyle = orb;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Stylized minimalist cinema silhouette / horizon arcs
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 2;
  const ringR = width * 0.34;
  ctx.beginPath();
  ctx.arc(width * 0.5, height * 0.42, ringR + Math.sin(t * Math.PI * 2) * 10, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = `${spec.accent}55`;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(width * 0.5, height * 0.42, ringR * 0.72 - Math.cos(t * Math.PI * 2) * 8, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Subtle top film frame label
  ctx.fillStyle = 'rgba(255,255,255,0.72)';
  ctx.font = '600 22px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`PRIVATE CINEMA · DEMO`, width / 2, height * 0.14);

  // Center stylized person monogram
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = '700 84px system-ui, -apple-system, sans-serif';
  ctx.fillText(spec.personId, width / 2, height * 0.44);

  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = '500 26px system-ui, -apple-system, sans-serif';
  ctx.fillText(spec.subtitle, width / 2, height * 0.50);

  // Subtle animated waveform bar if video
  if (spec.kind === 'video') {
    const barCount = 18;
    const totalW = width * 0.46;
    const startX = (width - totalW) / 2;
    const baseY = height * 0.60;
    for (let i = 0; i < barCount; i++) {
      const h = 12 + Math.abs(Math.sin(t * Math.PI * 4 + i * 0.55)) * 42;
      ctx.fillStyle = `${spec.accent}aa`;
      ctx.fillRect(startX + i * (totalW / barCount), baseY - h / 2, 7, h);
    }
  }

  // Vignette overlay for crisp UI readability
  const vig = ctx.createLinearGradient(0, height * 0.62, 0, height);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.68)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, height * 0.62, width, height * 0.38);
}

async function createPosterBlob(spec: PosterSpec): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 1280;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    drawCinemaFrame(ctx, canvas.width, canvas.height, spec, 0.25);
  }
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.88),
  );
  if (!blob) throw new Error('Failed to render demo poster');
  return blob;
}

async function createAnimatedVideoBlob(spec: PosterSpec): Promise<Blob | null> {
  if (
    typeof MediaRecorder === 'undefined' ||
    typeof HTMLCanvasElement.prototype.captureStream !== 'function'
  ) {
    return null;
  }

  const mimeCandidates = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m));
  if (!mimeType) return null;

  const canvas = document.createElement('canvas');
  canvas.width = 540;
  canvas.height = 960;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const stream = canvas.captureStream(24);
  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: 1_200_000,
  });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const durationMs = 2600;
  const start = performance.now();

  const finished = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: mimeType }));
    };
    recorder.onerror = () => reject(new Error('MediaRecorder error'));
  });

  recorder.start();

  await new Promise<void>((resolve) => {
    const tick = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / durationMs);
      drawCinemaFrame(ctx, canvas.width, canvas.height, spec, t);
      if (elapsed < durationMs) {
        requestAnimationFrame(tick);
      } else {
        recorder.stop();
        stream.getTracks().forEach((track) => track.stop());
        resolve();
      }
    };
    requestAnimationFrame(tick);
  });

  try {
    return await finished;
  } catch {
    return null;
  }
}

export async function generateDemoLibrary(): Promise<{
  items: MediaItem[];
  peopleMeta: PersonMeta[];
}> {
  const now = Date.now();
  const items: MediaItem[] = [];

  for (let i = 0; i < DEMO_SPECS.length; i++) {
    const spec = DEMO_SPECS[i];
    if (spec.kind === 'video') {
      const videoBlob = await createAnimatedVideoBlob(spec);
      if (videoBlob && videoBlob.size > 1000) {
        items.push({
          id: spec.id,
          personId: spec.personId,
          personName: spec.personId,
          fileName: `${spec.title}.webm`,
          title: spec.title,
          relativePath: `${spec.personId}/${spec.title}.webm`,
          kind: 'video',
          mimeType: videoBlob.type || 'video/webm',
          size: videoBlob.size,
          lastModified: now - i * 3600_000,
          source: 'demo',
          file: videoBlob,
          duration: 2.6,
        });
        continue;
      }
    }

    const posterBlob = await createPosterBlob(spec);
    items.push({
      id: spec.id,
      personId: spec.personId,
      personName: spec.personId,
      fileName: `${spec.title}.jpg`,
      title: spec.title,
      relativePath: `${spec.personId}/${spec.title}.jpg`,
      kind: 'image',
      mimeType: 'image/jpeg',
      size: posterBlob.size,
      lastModified: now - i * 3600_000,
      source: 'demo',
      file: posterBlob,
    });
  }

  return {
    items,
    peopleMeta: DEMO_PEOPLE_META,
  };
}
