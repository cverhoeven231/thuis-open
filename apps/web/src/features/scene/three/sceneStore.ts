import { create } from 'zustand';

/** Screen space covered by floating glass (rail, panel, top bar, sheet), in CSS pixels. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

interface SceneState {
  /** The model has loaded and is on screen (until then the scene shows a spinner). */
  modelReady: boolean;
  /** Camera azimuth in whole degrees (camera-controls' convention), for the sky glow. */
  cameraAzimuth: number;
  hoveredRoom: string | null;
  insets: Insets;
  setModelReady: (ready: boolean) => void;
  setCameraAzimuth: (degrees: number) => void;
  setHovered: (room: string | null) => void;
  setInsets: (insets: Insets) => void;
}

const sameInsets = (a: Insets, b: Insets) =>
  Math.abs(a.top - b.top) < 1 && Math.abs(a.right - b.right) < 1 && Math.abs(a.bottom - b.bottom) < 1 && Math.abs(a.left - b.left) < 1;

/** State shared between the shell, the camera rig and the model inside the canvas. */
export const useScene = create<SceneState>((set) => ({
  modelReady: false,
  cameraAzimuth: -64,
  hoveredRoom: null,
  insets: { top: 0, right: 0, bottom: 0, left: 0 },
  setModelReady: (modelReady) => set({ modelReady }),
  setCameraAzimuth: (degrees) => set((s) => (s.cameraAzimuth === degrees ? s : { cameraAzimuth: degrees })),
  setHovered: (hoveredRoom) => set({ hoveredRoom }),
  setInsets: (insets) => set((s) => (sameInsets(s.insets, insets) ? s : { insets })),
}));

/**
 * The camera's angles (degrees) on every camera frame, outside React: the far
 * sky layer shifts with it (a compositor-only transform) without re-rendering.
 */
export type CameraAngles = { azimuth: number; polar: number };
const cameraListeners = new Set<(angles: CameraAngles) => void>();
let lastAngles: CameraAngles = { azimuth: -64, polar: 42 };

export function publishCameraAngles(angles: CameraAngles): void {
  lastAngles = angles;
  for (const listener of cameraListeners) listener(angles);
}

export function onCameraAngles(listener: (angles: CameraAngles) => void): () => void {
  cameraListeners.add(listener);
  listener(lastAngles);
  return () => cameraListeners.delete(listener);
}
