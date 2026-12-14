// Web Audio API synthesizer for winter sound effects & cheerful BGM
class SoundManager {
  private ctx: AudioContext | null = null;
  public sfxEnabled = true;
  public bgmEnabled = false;
  private bgmTimer: number | null = null;
  private noteIndex = 0;

  private getContext(): AudioContext | null {
    if (!this.sfxEnabled && !this.bgmEnabled) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    volume = 0.15,
    delay = 0,
    slideTo?: number
  ) {
    if (!this.sfxEnabled) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    }

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playClick() {
    this.playTone(580, 0.08, 'sine', 0.14, 0, 760);
  }

  playJump() {
    this.playTone(320, 0.18, 'triangle', 0.18, 0, 680);
  }

  playDuck() {
    this.playTone(420, 0.16, 'sine', 0.16, 0, 210);
  }

  playHit() {
    this.playTone(180, 0.22, 'sawtooth', 0.15, 0, 90);
    this.playTone(130, 0.25, 'square', 0.1, 0.05, 70);
  }

  playCatch() {
    this.playTone(660, 0.09, 'sine', 0.16, 0);
    this.playTone(880, 0.14, 'sine', 0.16, 0.07);
  }

  playBonus() {
    this.playTone(523.25, 0.08, 'triangle', 0.18, 0);
    this.playTone(659.25, 0.08, 'triangle', 0.18, 0.07);
    this.playTone(783.99, 0.08, 'triangle', 0.18, 0.14);
    this.playTone(1046.5, 0.22, 'triangle', 0.2, 0.21);
  }

  playPop() {
    this.playTone(520, 0.08, 'sine', 0.18, 0, 920);
  }

  playFreeze() {
    this.playTone(900, 0.12, 'sine', 0.14, 0, 450);
    this.playTone(1200, 0.15, 'triangle', 0.12, 0.05, 600);
  }

  playSuccess() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => this.playTone(n, 0.18, 'triangle', 0.18, i * 0.09));
  }

  playFail() {
    const notes = [392, 349.23, 329.63, 261.63];
    notes.forEach((n, i) => this.playTone(n, 0.2, 'sawtooth', 0.1, i * 0.12));
  }

  setBgm(enabled: boolean) {
    this.bgmEnabled = enabled;
    if (enabled) {
      this.startBgm();
    } else {
      this.stopBgm();
    }
  }

  private startBgm() {
    if (this.bgmTimer !== null) return;
    // Cheerful Jingle-style winter melody (C major)
    const melody: [number, number][] = [
      [659.25, 220], [659.25, 220], [659.25, 440],
      [659.25, 220], [659.25, 220], [659.25, 440],
      [659.25, 220], [783.99, 220], [523.25, 300], [587.33, 140], [659.25, 600],
      [698.46, 220], [698.46, 220], [698.46, 300], [698.46, 140],
      [698.46, 220], [659.25, 220], [659.25, 220], [659.25, 110], [659.25, 110],
      [659.25, 220], [587.33, 220], [587.33, 220], [659.25, 220], [587.33, 440], [783.99, 440],
    ];

    const step = () => {
      if (!this.bgmEnabled) return;
      const ctx = this.getContext();
      if (ctx) {
        const [freq, dur] = melody[this.noteIndex % melody.length];
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.045, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + dur / 1000);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + dur / 1000 + 0.02);
        this.noteIndex++;
        this.bgmTimer = window.setTimeout(step, dur + 30);
      } else {
        this.bgmTimer = window.setTimeout(step, 300);
      }
    };
    step();
  }

  private stopBgm() {
    if (this.bgmTimer !== null) {
      clearTimeout(this.bgmTimer);
      this.bgmTimer = null;
    }
  }
}

export const sound = new SoundManager();
