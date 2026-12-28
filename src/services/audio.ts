type SoundType = 'move' | 'capture' | 'castle' | 'check' | 'end' | 'correct' | 'wrong';

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    audioCtx = new Ctor();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(
  ctx: AudioContext,
  freqStart: number,
  freqEnd: number,
  duration: number,
  type: OscillatorType,
  gainPeak: number,
  delay = 0,
): void {
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(gainPeak, now + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

function playWoodClick(ctx: AudioContext, baseFreq: number, volume: number, delay = 0): void {
  const now = ctx.currentTime + delay;
  const bufferSize = Math.floor(ctx.sampleRate * 0.045);
  const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.18));
  }
  const noise = ctx.createBufferSource();
  noise.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(baseFreq, now);
  filter.Q.setValueAtTime(2.5, now);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

  noise.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  noise.start(now);
}

/**
 * Synthesizes chess move sounds via Web Audio API (no external audio assets required).
 */
export function playChessSound(type: SoundType, enabled: boolean): void {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    switch (type) {
      case 'move':
        playWoodClick(ctx, 540, 0.28);
        playTone(ctx, 190, 120, 0.055, 'triangle', 0.14);
        break;
      case 'capture':
        playWoodClick(ctx, 900, 0.36);
        playTone(ctx, 260, 95, 0.08, 'triangle', 0.22);
        break;
      case 'castle':
        playWoodClick(ctx, 500, 0.25, 0);
        playWoodClick(ctx, 640, 0.26, 0.08);
        playTone(ctx, 180, 130, 0.05, 'triangle', 0.12, 0.08);
        break;
      case 'check':
        playWoodClick(ctx, 760, 0.26);
        playTone(ctx, 520, 440, 0.12, 'sine', 0.16);
        playTone(ctx, 660, 580, 0.14, 'sine', 0.12, 0.05);
        break;
      case 'end':
        playTone(ctx, 392, 392, 0.16, 'triangle', 0.16, 0);
        playTone(ctx, 494, 494, 0.16, 'triangle', 0.16, 0.12);
        playTone(ctx, 587, 587, 0.28, 'triangle', 0.18, 0.24);
        break;
      case 'correct':
        playTone(ctx, 523.25, 523.25, 0.11, 'sine', 0.15, 0);
        playTone(ctx, 659.25, 659.25, 0.18, 'sine', 0.16, 0.09);
        break;
      case 'wrong':
        playTone(ctx, 240, 180, 0.16, 'sawtooth', 0.09, 0);
        playTone(ctx, 190, 130, 0.2, 'sawtooth', 0.08, 0.1);
        break;
    }
  } catch {
    // Ignore autoplay or audio context issues silently
  }
}

export function soundForSan(san: string, captured?: string): SoundType {
  if (san.includes('#')) return 'end';
  if (san.includes('+')) return 'check';
  if (san.startsWith('O-O')) return 'castle';
  if (captured || san.includes('x')) return 'capture';
  return 'move';
}
