import { useSyncExternalStore } from 'react';
import { readPref, writePref } from './preferences';

/** What a finished video does when Studio shows it: one remembered choice, shared live (Quick Settings, both experiences). */
export const videoStarts = ['sound', 'muted', 'off'] as const;
export type VideoStart = typeof videoStarts[number];
const KEY = 'studio.videoStart';
const valid = (v: unknown): v is VideoStart => videoStarts.includes(v as VideoStart);
const listeners = new Set<() => void>();
const current = () => readPref<VideoStart>(KEY, 'sound', valid);
export function setVideoStart(next: VideoStart) { writePref(KEY, next); listeners.forEach(l => l()); }
export function useVideoStart() {
  return useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, current, current);
}
