import type { SoundKey, SurfaceType, WeaponId } from './types';

export const SOUND_PACK_KEYS: { key: SoundKey; label: string }[] = [
  { key: 'ak47', label: 'AK-47 Shot' },
  { key: 'm4a1s', label: 'M4A1-S Shot' },
  { key: 'galil', label: 'Galil AR Shot' },
  { key: 'famas', label: 'FAMAS Shot' },
  { key: 'mp9', label: 'MP9 Shot' },
  { key: 'mac10', label: 'MAC-10 Shot' },
  { key: 'nova', label: 'Nova Shotgun' },
  { key: 'awp', label: 'AWP Shot' },
  { key: 'deagle', label: 'Deagle Shot' },
  { key: 'usps', label: 'USP-S Shot' },
  { key: 'glock18', label: 'Glock-18 Shot' },
  { key: 'knife', label: 'Knife Slash' },
  { key: 'reload', label: 'Reload Click' },
  { key: 'footstep', label: 'Footstep' },
  { key: 'c4_beep', label: 'C4 Beep' },
  { key: 'bomb_planted', label: 'Bomb Planted' },
  { key: 'bomb_defused', label: 'Bomb Defused' },
  { key: 'bomb_explode', label: 'Bomb Explosion' },
  { key: 'headshot', label: 'Headshot Dink' },
  { key: 'radio_beep', label: 'Radio Callout' },
  { key: 'round_start', label: 'Round Start Horn' },
  { key: 'rank_up', label: 'Rank-Up Fanfare' },
  { key: 'molotov', label: 'Molotov / Fire' },
  { key: 'ui_click', label: 'UI Click' },
];

export class SoundPackManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private customBuffers = new Map<SoundKey, { buffer: AudioBuffer; filename: string }>();
  private volume = 0.75;
  private muted = false;

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      try {
        const AC =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : this.volume;
        this.masterGain.connect(this.ctx.destination);
        this.noiseBuffer = this.createNoiseBuffer(this.ctx);
      } catch {
        return;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * 1.5);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  public setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public async loadCustomWav(key: SoundKey, file: File): Promise<string> {
    this.unlock();
    if (!this.ctx) throw new Error('AudioContext unavailable');
    const arr = await file.arrayBuffer();
    const buffer = await this.ctx.decodeAudioData(arr);
    this.customBuffers.set(key, { buffer, filename: file.name });
    return file.name;
  }

  public removeCustomWav(key: SoundKey): void {
    this.customBuffers.delete(key);
  }

  public getLoadedPackSummary(): Partial<Record<SoundKey, string>> {
    const out: Partial<Record<SoundKey, string>> = {};
    for (const [k, v] of this.customBuffers.entries()) {
      out[k] = v.filename;
    }
    return out;
  }

  private routeOutput(node: AudioNode, pan = 0): void {
    if (!this.ctx || !this.masterGain) return;
    if (Math.abs(pan) > 0.04 && typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      node.connect(panner);
      panner.connect(this.masterGain);
    } else {
      node.connect(this.masterGain);
    }
  }

  public play(key: SoundKey, gainScale = 1, pitchVar = 0.06, pan = 0): void {
    if (this.muted || this.volume <= 0.001 || gainScale <= 0.01) return;
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') {
      this.unlock();
      if (!this.ctx || !this.masterGain) return;
    }

    const custom = this.customBuffers.get(key);
    if (custom) {
      const src = this.ctx.createBufferSource();
      const gain = this.ctx.createGain();
      src.buffer = custom.buffer;
      src.playbackRate.value = 1 + (Math.random() * 2 - 1) * pitchVar * 0.5;
      gain.gain.value = Math.min(1.4, gainScale);
      src.connect(gain);
      this.routeOutput(gain, pan);
      src.start();
      return;
    }

    this.playProcedural(key, gainScale, 1 + (Math.random() * 2 - 1) * pitchVar, pan);
  }

  public playFootstep(surface: SurfaceType, gainScale = 0.42, pan = 0): void {
    if (this.muted || this.volume <= 0.001 || gainScale <= 0.01) return;
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    const p = 1 + (Math.random() * 2 - 1) * 0.1;
    switch (surface) {
      case 'sand':
        this.playNoiseBurst(0.085, 920 * p, 'bandpass', 0.85, 0.16 * gainScale, 320, pan);
        this.playNoiseBurst(0.055, 2200 * p, 'highpass', 0.7, 0.06 * gainScale, 900, pan);
        break;
      case 'metal':
        this.playNoiseBurst(0.05, 2600 * p, 'bandpass', 2.6, 0.16 * gainScale, 1100, pan);
        this.playTone(420 * p, 240, 0.065, 'triangle', 0.08 * gainScale, 0, pan);
        break;
      case 'wood':
        this.playNoiseBurst(0.045, 760 * p, 'bandpass', 1.4, 0.15 * gainScale, 260, pan);
        this.playTone(165 * p, 88, 0.055, 'sine', 0.12 * gainScale, 0, pan);
        break;
      default: // concrete
        this.playNoiseBurst(0.05, 640 * p, 'lowpass', 1.0, 0.17 * gainScale, 190, pan);
        this.playTone(125 * p, 62, 0.035, 'triangle', 0.06 * gainScale, 0, pan);
        break;
    }
  }

  public playJump(surface: SurfaceType): void {
    if (this.muted || this.volume <= 0.001) return;
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    this.playFootstep(surface, 0.52, 0);
    this.playNoiseBurst(0.08, 1200, 'bandpass', 1.0, 0.05, 2400, 0);
  }

  public playLand(surface: SurfaceType, impact = 0.7): void {
    if (this.muted || this.volume <= 0.001) return;
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    const s = Math.max(0.35, Math.min(1.15, impact));
    this.playFootstep(surface, s * 0.9, 0);
    this.playTone(95, 42, 0.085, 'sine', 0.12 * s, 0, 0);
  }

  public playReloadPhase(phase: 'mag_out' | 'mag_in' | 'bolt'): void {
    if (this.muted || this.volume <= 0.001) return;
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    if (phase === 'mag_out') {
      this.playTone(760, 420, 0.045, 'square', 0.06);
      this.playNoiseBurst(0.05, 1800, 'bandpass', 1.6, 0.07, 700);
    } else if (phase === 'mag_in') {
      this.playTone(540, 920, 0.055, 'triangle', 0.09);
      this.playNoiseBurst(0.045, 2400, 'bandpass', 2.0, 0.09, 900);
    } else {
      this.playTone(1080, 620, 0.05, 'square', 0.08);
      this.playTone(1420, 880, 0.055, 'square', 0.07, 0.065);
    }
  }

  public playBoltCycle(weaponId: WeaponId): void {
    if (this.muted || this.volume <= 0.001) return;
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') return;
    if (weaponId === 'awp') {
      this.playTone(1120, 640, 0.06, 'square', 0.08, 0.16);
      this.playNoiseBurst(0.065, 2200, 'bandpass', 1.8, 0.08, 900);
      this.playTone(960, 1280, 0.055, 'square', 0.075, 0.34);
    } else if (weaponId === 'nova') {
      this.playTone(880, 520, 0.05, 'square', 0.08, 0.18);
      this.playTone(1240, 740, 0.05, 'square', 0.08, 0.28);
    }
  }

  private playNoiseBurst(
    duration: number,
    filterFreq: number,
    filterType: BiquadFilterType,
    q: number,
    gainPeak: number,
    endFreq?: number,
    pan = 0
  ): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, now);
    if (endFreq !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    }
    filter.Q.value = q;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    this.routeOutput(gain, pan);
    src.start(now, Math.random() * 0.5, duration + 0.02);
  }

  private playTone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    gainPeak: number,
    delay = 0,
    pan = 0
  ): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(25, endFreq), now + duration);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    this.routeOutput(gain, pan);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private playProcedural(key: SoundKey, s: number, p: number, pan = 0): void {
    switch (key) {
      case 'ak47':
        this.playNoiseBurst(0.16, 1750 * p, 'bandpass', 0.9, 0.72 * s, 260, pan);
        this.playNoiseBurst(0.08, 4200 * p, 'highpass', 1.0, 0.28 * s, 1200, pan);
        this.playTone(155 * p, 48, 0.12, 'sawtooth', 0.34 * s, 0, pan);
        break;
      case 'm4a1s':
        // Suppressed crisp punch
        this.playNoiseBurst(0.09, 2400 * p, 'bandpass', 1.6, 0.32 * s, 500, pan);
        this.playTone(190 * p, 65, 0.065, 'triangle', 0.24 * s, 0, pan);
        break;
      case 'awp':
        // Massive thunderous crack + echo
        this.playNoiseBurst(0.42, 1100 * p, 'lowpass', 0.7, 0.95 * s, 140, pan);
        this.playNoiseBurst(0.22, 3200 * p, 'bandpass', 1.1, 0.55 * s, 400, pan);
        this.playTone(120 * p, 34, 0.32, 'sawtooth', 0.52 * s, 0, pan);
        break;
      case 'deagle':
        this.playNoiseBurst(0.22, 1600 * p, 'bandpass', 1.0, 0.75 * s, 210, pan);
        this.playTone(210 * p, 52, 0.16, 'square', 0.22 * s, 0, pan);
        break;
      case 'usps':
        this.playNoiseBurst(0.075, 2900 * p, 'bandpass', 2.0, 0.26 * s, 700, pan);
        this.playTone(260 * p, 90, 0.05, 'sine', 0.2 * s, 0, pan);
        break;
      case 'knife':
        this.playNoiseBurst(0.11, 2200 * p, 'bandpass', 2.8, 0.25 * s, 600, pan);
        break;
      case 'reload':
        this.playTone(900 * p, 520, 0.045, 'square', 0.09 * s, 0, pan);
        this.playTone(1250 * p, 680, 0.05, 'square', 0.08 * s, 0.08, pan);
        break;
      case 'footstep':
        this.playNoiseBurst(0.055, 520 * p, 'lowpass', 0.9, 0.14 * s, 180, pan);
        break;
      case 'c4_beep':
        this.playTone(2650, 2620, 0.075, 'sine', 0.24 * s, 0, pan);
        this.playTone(3980, 3960, 0.045, 'sine', 0.06 * s, 0, pan);
        break;
      case 'bomb_planted':
        this.playTone(520, 520, 0.1, 'triangle', 0.22 * s);
        this.playTone(780, 780, 0.12, 'triangle', 0.22 * s, 0.12);
        this.playTone(1040, 1040, 0.22, 'triangle', 0.26 * s, 0.24);
        break;
      case 'bomb_defused':
        this.playTone(660, 660, 0.12, 'sine', 0.22 * s);
        this.playTone(880, 880, 0.14, 'sine', 0.24 * s, 0.12);
        this.playTone(1320, 1320, 0.28, 'sine', 0.26 * s, 0.26);
        break;
      case 'bomb_explode':
      case 'he':
        this.playNoiseBurst(key === 'bomb_explode' ? 1.15 : 0.55, 620, 'lowpass', 0.6, 0.95 * s, 60, pan);
        this.playTone(95, 28, key === 'bomb_explode' ? 0.9 : 0.42, 'sawtooth', 0.5 * s, 0, pan);
        break;
      case 'headshot':
        // Metallic CS2 "dink"
        this.playTone(2150 * p, 1480, 0.08, 'triangle', 0.34 * s, 0, pan);
        this.playTone(3420 * p, 2400, 0.065, 'sine', 0.28 * s, 0, pan);
        this.playNoiseBurst(0.05, 4800, 'highpass', 1.5, 0.24 * s, undefined, pan);
        break;
      case 'hit':
        this.playTone(340 * p, 140, 0.045, 'triangle', 0.2 * s);
        break;
      case 'round_start':
        this.playTone(220, 220, 0.25, 'sawtooth', 0.14 * s);
        this.playTone(330, 330, 0.35, 'sawtooth', 0.14 * s, 0.16);
        break;
      case 'round_win':
        this.playTone(523, 523, 0.16, 'triangle', 0.2 * s);
        this.playTone(659, 659, 0.18, 'triangle', 0.22 * s, 0.14);
        this.playTone(784, 784, 0.32, 'triangle', 0.24 * s, 0.28);
        break;
      case 'round_loss':
        this.playTone(330, 310, 0.22, 'sawtooth', 0.16 * s);
        this.playTone(247, 220, 0.38, 'sawtooth', 0.16 * s, 0.2);
        break;
      case 'ui_click':
        this.playTone(880 * p, 520, 0.03, 'triangle', 0.08 * s);
        break;
      case 'galil':
        this.playNoiseBurst(0.14, 1950 * p, 'bandpass', 1.0, 0.6 * s, 300, pan);
        this.playTone(170 * p, 52, 0.1, 'sawtooth', 0.28 * s, 0, pan);
        break;
      case 'famas':
        this.playNoiseBurst(0.12, 2250 * p, 'bandpass', 1.2, 0.56 * s, 360, pan);
        this.playTone(205 * p, 62, 0.085, 'triangle', 0.25 * s, 0, pan);
        break;
      case 'mp9':
        this.playNoiseBurst(0.08, 2800 * p, 'bandpass', 1.4, 0.36 * s, 600, pan);
        this.playTone(290 * p, 95, 0.05, 'triangle', 0.18 * s, 0, pan);
        break;
      case 'mac10':
        this.playNoiseBurst(0.095, 2100 * p, 'bandpass', 1.2, 0.42 * s, 450, pan);
        this.playTone(240 * p, 78, 0.055, 'sawtooth', 0.18 * s, 0, pan);
        break;
      case 'glock18':
        this.playNoiseBurst(0.1, 2350 * p, 'bandpass', 1.3, 0.44 * s, 480, pan);
        this.playTone(255 * p, 82, 0.065, 'triangle', 0.2 * s, 0, pan);
        break;
      case 'radio_beep':
        this.playTone(1580, 1520, 0.04, 'sine', 0.12 * s);
        this.playTone(1960, 1880, 0.045, 'sine', 0.1 * s, 0.045);
        break;
      case 'pickup':
        this.playTone(620, 920, 0.06, 'triangle', 0.14 * s);
        break;
      case 'drop':
        this.playTone(380, 180, 0.075, 'triangle', 0.13 * s);
        break;
      case 'smoke':
        this.playNoiseBurst(0.85, 1600, 'bandpass', 0.7, 0.26 * s, 900, pan);
        break;
      case 'flash':
        // High-pitched tinnitus ring
        this.playNoiseBurst(0.14, 3400, 'bandpass', 1.0, 0.55 * s, 600, pan);
        this.playTone(4200, 3900, 1.45, 'sine', 0.14 * s, 0.04, pan);
        break;
      case 'nova':
        // Heavy 12-gauge pump blast + mechanical rack
        this.playNoiseBurst(0.24, 1150 * p, 'lowpass', 0.85, 0.88 * s, 140, pan);
        this.playTone(135 * p, 38, 0.16, 'sawtooth', 0.44 * s, 0, pan);
        this.playTone(920, 620, 0.045, 'square', 0.09 * s, 0.22, pan);
        this.playTone(1180, 740, 0.045, 'square', 0.09 * s, 0.3, pan);
        break;
      case 'molotov':
      case 'incendiary':
        // Glass / canister burst + roaring ignition whoosh
        this.playNoiseBurst(0.12, 5200, 'highpass', 1.4, 0.38 * s, undefined, pan);
        this.playNoiseBurst(0.95, 1150, 'bandpass', 0.75, 0.42 * s, 260, pan);
        this.playTone(210, 80, 0.28, 'sawtooth', 0.22 * s, 0.05, pan);
        break;
      case 'rank_up':
        // Golden ascending brass/synth fanfare chord
        this.playTone(523.25, 523.25, 0.16, 'triangle', 0.22 * s, 0);
        this.playTone(659.25, 659.25, 0.18, 'triangle', 0.24 * s, 0.11);
        this.playTone(783.99, 783.99, 0.22, 'triangle', 0.26 * s, 0.22);
        this.playTone(1046.5, 1046.5, 0.55, 'triangle', 0.3 * s, 0.34);
        this.playTone(523.25, 523.25, 0.55, 'sine', 0.16 * s, 0.34);
        break;
    }
  }
}

export const soundManager = new SoundPackManager();
