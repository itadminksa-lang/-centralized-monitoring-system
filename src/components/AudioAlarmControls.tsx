/**
 * Central Control Plane — Audio Alarm Controls
 * Phase 4 Part 3: Realtime Telemetry, Alarms & Operations Engine
 */

import React, { useState, useEffect } from 'react';
import {
  Volume2,
  VolumeX,
  Bell,
  BellOff,
  Sliders,
  Play,
  Clock,
  CheckCircle2,
} from 'lucide-react';
import { audioAlarmService } from '../services/audioAlarmService';
import { AlarmIncident } from '../types/alarm';

interface AudioAlarmControlsProps {
  incidents: AlarmIncident[];
  onOpenAlarmCenter: () => void;
}

export const AudioAlarmControls: React.FC<AudioAlarmControlsProps> = ({
  incidents,
  onOpenAlarmCenter,
}) => {
  const [settings, setSettings] = useState(audioAlarmService.getSettings());
  const [showVolumeMenu, setShowVolumeMenu] = useState(false);
  const [snoozeSeconds, setSnoozeSeconds] = useState(audioAlarmService.getSnoozeRemainingSeconds());

  const activeIncidents = incidents.filter(i => !i.acknowledged && !i.recovered);
  const criticalCount = activeIncidents.filter(i => i.severity === 'critical').length;
  const warningCount = activeIncidents.filter(i => i.severity === 'warning').length;

  useEffect(() => {
    const timer = setInterval(() => {
      setSnoozeSeconds(audioAlarmService.getSnoozeRemainingSeconds());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const handleToggleSound = () => {
    const next = !settings.enabled;
    audioAlarmService.setEnabled(next);
    setSettings(audioAlarmService.getSettings());
    if (next) {
      audioAlarmService.playTestTone();
    }
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    audioAlarmService.setVolume(val);
    setSettings(audioAlarmService.getSettings());
  };

  const handleSnooze = (minutes: number) => {
    audioAlarmService.snooze(minutes);
    setSnoozeSeconds(audioAlarmService.getSnoozeRemainingSeconds());
    setShowVolumeMenu(false);
  };

  const handleCancelSnooze = () => {
    audioAlarmService.cancelSnooze();
    setSnoozeSeconds(0);
  };

  const formatSnoozeTime = (sec: number): string => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <div className="flex items-center gap-2 relative">
      {/* Alert Center Trigger */}
      <button
        type="button"
        onClick={onOpenAlarmCenter}
        title="Open Fleet Alarm Center"
        className={`relative flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
          criticalCount > 0
            ? 'bg-rose-50 border-rose-300 text-rose-700 dark:bg-rose-950/40 dark:border-rose-800 dark:text-rose-300 animate-pulse'
            : warningCount > 0
            ? 'bg-amber-50 border-amber-300 text-amber-700 dark:bg-amber-950/40 dark:border-amber-800 dark:text-amber-300'
            : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
        }`}
      >
        {criticalCount > 0 ? (
          <Bell className="w-4 h-4 text-rose-600 dark:text-rose-400" />
        ) : (
          <Bell className="w-4 h-4 text-slate-500 dark:text-slate-400" />
        )}
        <span>Alarms</span>
        {activeIncidents.length > 0 && (
          <span
            className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold text-white ${
              criticalCount > 0 ? 'bg-rose-600' : 'bg-amber-500'
            }`}
          >
            {activeIncidents.length}
          </span>
        )}
      </button>

      {/* Snooze Status Indicator */}
      {snoozeSeconds > 0 && (
        <button
          type="button"
          onClick={handleCancelSnooze}
          title="Click to unmute alarm snooze"
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 hover:bg-amber-200 transition-colors"
        >
          <BellOff className="w-3.5 h-3.5" />
          <span>Snoozed ({formatSnoozeTime(snoozeSeconds)})</span>
        </button>
      )}

      {/* Sound Mute / Unmute Button */}
      <button
        type="button"
        onClick={handleToggleSound}
        title={settings.enabled ? 'Mute alarm audio' : 'Enable alarm audio'}
        className={`p-1.5 rounded-lg border text-xs font-medium transition-colors ${
          settings.enabled
            ? 'bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300 hover:bg-emerald-100'
            : 'bg-slate-100 border-slate-200 text-slate-500 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-400 hover:bg-slate-200'
        }`}
      >
        {settings.enabled ? (
          <Volume2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
        ) : (
          <VolumeX className="w-4 h-4 text-slate-400" />
        )}
      </button>

      {/* Immediate Siren Test Button */}
      <button
        type="button"
        onClick={() => {
          audioAlarmService.unlockAudioContext();
          audioAlarmService.playCriticalAlarm();
        }}
        title="Play Live Hardware Alarm Siren"
        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:border-rose-800 dark:text-rose-200 text-xs font-bold transition-all shadow-sm active:scale-95"
      >
        <Play className="w-3.5 h-3.5 fill-current text-rose-600 dark:text-rose-400" />
        <span>Test Siren</span>
      </button>

      {/* Audio Options / Volume Popover Trigger */}
      <div className="relative">
        <button
          type="button"
          onClick={() => setShowVolumeMenu(!showVolumeMenu)}
          title="Sound & Snooze Settings"
          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <Sliders className="w-4 h-4" />
        </button>

        {showVolumeMenu && (
          <div className="absolute right-0 top-full mt-2 w-64 p-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl z-50 text-xs text-slate-700 dark:text-slate-200">
            <div className="flex items-center justify-between font-semibold pb-2 border-b border-slate-100 dark:border-slate-700">
              <span>Alarm Audio Synthesizer</span>
              <button
                type="button"
                onClick={() => audioAlarmService.playTestTone()}
                className="flex items-center gap-1 text-[11px] text-blue-600 dark:text-blue-400 hover:underline"
              >
                <Play className="w-3 h-3" /> Test Tone
              </button>
            </div>

            {/* Volume Range */}
            <div className="mt-3">
              <div className="flex justify-between items-center text-[11px] mb-1">
                <span className="text-slate-500">Volume</span>
                <span className="font-semibold">{Math.round(settings.volume * 100)}%</span>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={settings.volume}
                onChange={handleVolumeChange}
                className="w-full accent-blue-600 h-1.5 bg-slate-200 dark:bg-slate-700 rounded-lg cursor-pointer"
              />
            </div>

            {/* Snooze Options */}
            <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-700">
              <span className="text-[11px] text-slate-500 flex items-center gap-1 mb-1.5">
                <Clock className="w-3 h-3" /> Snooze Alarm Audio
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => handleSnooze(5)}
                  className="px-2 py-1 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 rounded text-center font-medium"
                >
                  5 min
                </button>
                <button
                  type="button"
                  onClick={() => handleSnooze(15)}
                  className="px-2 py-1 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 rounded text-center font-medium"
                >
                  15 min
                </button>
                <button
                  type="button"
                  onClick={() => handleSnooze(30)}
                  className="px-2 py-1 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 rounded text-center font-medium"
                >
                  30 min
                </button>
              </div>
              {snoozeSeconds > 0 && (
                <button
                  type="button"
                  onClick={handleCancelSnooze}
                  className="w-full mt-2 py-1 text-rose-600 dark:text-rose-400 font-semibold text-center hover:underline"
                >
                  Cancel Snooze
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
