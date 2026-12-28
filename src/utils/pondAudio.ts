// Gentle Web Audio API ambient sound synthesizer for EntenTV player.
// Creates calm filtered water/breeze ambience and subtle distant duck-like chirps
// only after explicit user interaction (play + sound toggle).

type AudioProfile = 'pond' | 'stream' | 'night' | 'studio' | 'wind';

class PondAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;
  private chirpTimer: number | null = null;
  private running = false;

  start(profile: AudioProfile) {
    this.stop();

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.001, ctx.currentTime);
    masterGain.gain.exponentialRampToValueAtTime(0.22, ctx.currentTime + 0.8);
    masterGain.connect(ctx.destination);
    this.masterGain = masterGain;

    // Generate soft pink-ish noise buffer for water/wind/room ambience
    const bufferSize = ctx.sampleRate * 3;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (lastOut + 0.025 * white) / 1.025;
      lastOut = data[i];
      data[i] *= 2.8;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = profile === 'wind' ? 'bandpass' : 'lowpass';

    const profileFreq: Record<AudioProfile, number> = {
      pond: 420,
      stream: 760,
      night: 310,
      studio: 240,
      wind: 520,
    };
    filter.frequency.setValueAtTime(profileFreq[profile], ctx.currentTime);
    filter.Q.setValueAtTime(profile === 'wind' ? 0.9 : 0.6, ctx.currentTime);

    // Subtle slow LFO to mimic gentle lapping water or breeze
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.setValueAtTime(profile === 'stream' ? 0.25 : 0.14, ctx.currentTime);
    lfoGain.gain.setValueAtTime(profile === 'studio' ? 20 : 120, ctx.currentTime);
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start();

    noise.connect(filter);
    filter.connect(masterGain);
    noise.start();
    this.noiseSource = noise;
    this.running = true;

    // Occasional distant gentle quack/chirp on nature channels
    if (profile === 'pond' || profile === 'night' || profile === 'stream') {
      this.scheduleChirp(profile);
    }
  }

  private scheduleChirp(profile: AudioProfile) {
    if (!this.running || !this.ctx || !this.masterGain) return;
    const delayMs = 3800 + Math.random() * 5200;
    this.chirpTimer = window.setTimeout(() => {
      if (!this.running || !this.ctx || !this.masterGain) return;
      this.playSoftQuack(profile === 'night' ? 0.045 : 0.065);
      this.scheduleChirp(profile);
    }, delayMs);
  }

  private playSoftQuack(volume: number) {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const env = this.ctx.createGain();

    osc.type = 'sawtooth';
    const baseFreq = 260 + Math.random() * 70;
    osc.frequency.setValueAtTime(baseFreq * 1.15, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.82, now + 0.19);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(860, now);
    filter.Q.setValueAtTime(2.6, now);

    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(volume, now + 0.03);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

    osc.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);

    osc.start(now);
    osc.stop(now + 0.24);
  }

  stop() {
    this.running = false;
    if (this.chirpTimer !== null) {
      window.clearTimeout(this.chirpTimer);
      this.chirpTimer = null;
    }
    if (this.noiseSource) {
      try {
        this.noiseSource.stop();
      } catch {
        // Ignore already-stopped nodes
      }
      this.noiseSource = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
  }
}

export const pondAudio = new PondAudioEngine();
