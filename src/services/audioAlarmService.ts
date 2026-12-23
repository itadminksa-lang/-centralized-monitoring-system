/**
 * Central Control Plane — Audio Alarm Synthesizer Service
 * Phase 4 Part 3: Audio-Visual Alarm Engine
 * 
 * Uses standard browser Web Audio API to synthesize crisp, low-latency alert tones
 * without external audio asset downloads. Safely adheres to browser autoplay policies.
 */

import { AudioSettings } from '../types/alarm';

class AudioAlarmService {
  private audioCtx: AudioContext | null = null;
  private settings: AudioSettings = {
    enabled: false, // Muted by default so it does not disturb users
    volume: 0.5,
    snoozedUntil: null,
  };

  constructor() {
    this.loadSettings();
  }

  private loadSettings(): void {
    if (typeof window === 'undefined') return;
    try {
      const storedEnabled = localStorage.getItem('cpm_alarm_audio_enabled');
      if (storedEnabled !== null) {
        this.settings.enabled = storedEnabled === 'true';
      } else {
        this.settings.enabled = false;
      }
      const storedVol = localStorage.getItem('cpm_alarm_volume');
      if (storedVol !== null) {
        const parsed = parseFloat(storedVol);
        if (!isNaN(parsed) && parsed >= 0 && parsed <= 1) {
          this.settings.volume = parsed;
        }
      }
    } catch {
      // Storage access failure fallback
    }
  }

  public saveSettings(): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem('cpm_alarm_audio_enabled', String(this.settings.enabled));
      localStorage.setItem('cpm_alarm_volume', String(this.settings.volume));
    } catch {
      // Storage access failure fallback
    }
  }

  public getSettings(): AudioSettings {
    return { ...this.settings };
  }

  public setEnabled(enabled: boolean): void {
    this.settings.enabled = enabled;
    this.saveSettings();
  }

  public setVolume(volume: number): void {
    this.settings.volume = Math.max(0, Math.min(1, volume));
    this.saveSettings();
  }

  public snooze(durationMinutes: number): void {
    this.settings.snoozedUntil = Date.now() + durationMinutes * 60 * 1000;
  }

  public cancelSnooze(): void {
    this.settings.snoozedUntil = null;
  }

  public isSnoozed(): boolean {
    if (!this.settings.snoozedUntil) return false;
    if (Date.now() > this.settings.snoozedUntil) {
      this.settings.snoozedUntil = null;
      return false;
    }
    return true;
  }

  public getSnoozeRemainingSeconds(): number {
    if (!this.isSnoozed() || !this.settings.snoozedUntil) return 0;
    return Math.max(0, Math.ceil((this.settings.snoozedUntil - Date.now()) / 1000));
  }

  public unlockAudioContext(): void {
    if (typeof window === 'undefined') return;
    try {
      if (!this.audioCtx) {
        const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioContextClass) {
          this.audioCtx = new AudioContextClass();
        }
      }
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }
    } catch {}
  }

  private getAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    this.unlockAudioContext();
    return this.audioCtx;
  }

  /**
   * Critical Alarm: 2-stage urgent pulsing siren (960Hz <-> 770Hz)
   * Loud, sharp, unmistakable industrial alert tone
   */
  public playCriticalAlarm(): void {
    if (!this.settings.enabled || this.isSnoozed()) return;
    const ctx = this.getAudioContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const vol = Math.max(0.3, this.settings.volume * 0.85);

      // Create two alternating oscillators for piercing industrial alarm
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const gain = ctx.createGain();

      osc1.type = 'sawtooth';
      osc2.type = 'square';

      // 4-pulse high-urgency siren (960Hz <-> 770Hz)
      const p1 = 0.18;
      const p2 = 0.36;
      const p3 = 0.54;
      const p4 = 0.72;

      osc1.frequency.setValueAtTime(960, now);
      osc1.frequency.setValueAtTime(770, now + p1);
      osc1.frequency.setValueAtTime(960, now + p2);
      osc1.frequency.setValueAtTime(770, now + p3);

      osc2.frequency.setValueAtTime(480, now);
      osc2.frequency.setValueAtTime(385, now + p1);
      osc2.frequency.setValueAtTime(480, now + p2);
      osc2.frequency.setValueAtTime(385, now + p3);

      // Volume envelope with rapid attack and sharp decay
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(vol * 0.7, now + 0.03);
      gain.gain.setValueAtTime(vol * 0.7, now + p4);
      gain.gain.exponentialRampToValueAtTime(0.001, now + p4 + 0.15);

      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(ctx.destination);

      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + p4 + 0.16);
      osc2.stop(now + p4 + 0.16);
    } catch (e) {
      console.warn('Audio alarm playback failed', e);
    }
  }

  /**
   * Warning Chime: Soft harmonic chime (587.33 Hz - D5)
   */
  public playWarningAlarm(): void {
    if (!this.settings.enabled || this.isSnoozed()) return;
    const ctx = this.getAudioContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const vol = this.settings.volume * 0.35;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(vol, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.46);
    } catch (e) {
      console.warn('Warning chime playback failed', e);
    }
  }

  /**
   * Recovery Chime: Ascending C Major chord (C5 523Hz -> E5 659Hz -> G5 784Hz)
   */
  public playRecoveryChime(): void {
    if (!this.settings.enabled || this.isSnoozed()) return;
    const ctx = this.getAudioContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const vol = this.settings.volume * 0.25;
      const notes = [523.25, 659.25, 783.99];

      notes.forEach((freq, idx) => {
        const noteStart = now + idx * 0.12;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, noteStart);

        gain.gain.setValueAtTime(0.001, noteStart);
        gain.gain.linearRampToValueAtTime(vol, noteStart + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, noteStart + 0.3);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(noteStart);
        osc.stop(noteStart + 0.31);
      });
    } catch (e) {
      console.warn('Recovery chime playback failed', e);
    }
  }

  /**
   * Test tone: User sound testing button
   */
  public playTestTone(): void {
    const ctx = this.getAudioContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const vol = Math.max(0.1, this.settings.volume * 0.35);

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(440, now); // A4
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.2);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(vol, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + 0.36);
    } catch (e) {
      console.warn('Test tone playback failed', e);
    }
  }
}

export const audioAlarmService = new AudioAlarmService();
