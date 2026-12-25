import type { RoomId, SiteLocation } from '@thuis/shared';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { HomeLayout } from '../features/overview/layout';
import type { TKey } from '../i18n';
import type { LayoutMode } from '../lib/environment';
import type { SkyPreviewInput } from '../lib/sky';

/** A rectangle on screen, in CSS pixels (from getBoundingClientRect). */
export interface ScreenRect {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export function rectOf(el: Element | null): ScreenRect | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { top: r.top, right: r.right, bottom: r.bottom, left: r.left };
}

/** A temporary look at the 3D surroundings at another time of day or in other weather. Never stored. */
export type SkyPreview = SkyPreviewInput;

export type Section = 'overview' | 'lights' | 'climate' | 'music' | 'vacuum' | 'energy' | 'insights' | 'settings' | 'agenda';
/** Sections that take the whole screen (the home recedes behind them). */
export type FullscreenSection = 'insights' | 'settings' | 'agenda';
export type ControlSection = Exclude<Section, FullscreenSection>;

export const isFullscreen = (section: Section): section is FullscreenSection =>
  section === 'insights' || section === 'settings' || section === 'agenda';

/** The control sections, then the fullscreen ones (grouped apart in the menu). The agenda opens from the home screen instead. */
export const SECTIONS: Array<{ id: Section; labelKey: TKey }> = [
  { id: 'overview', labelKey: 'app.nav.overview' },
  { id: 'lights', labelKey: 'app.nav.lights' },
  { id: 'climate', labelKey: 'app.nav.climate' },
  { id: 'music', labelKey: 'app.nav.music' },
  { id: 'vacuum', labelKey: 'app.nav.vacuum' },
  { id: 'energy', labelKey: 'app.nav.energy' },
  { id: 'insights', labelKey: 'app.nav.insights' },
  { id: 'settings', labelKey: 'app.nav.settings' },
];

interface UiState {
  section: Section;
  /** Where "Done" in a fullscreen section (Insights, Settings) returns to. */
  previousSection: ControlSection;
  selectedRoom: RoomId | null;
  /** The floor picked with the floor switcher (null = the main floor); a selected room shows its own floor. */
  floorId: string | null;
  /** Camera: the angled 3D view, or straight down onto the same model (the "2D" button). */
  view: '3d' | 'top';
  /** bumped to ask the 3D camera to return to the overview framing */
  resetViewToken: number;
  skyPreview: SkyPreview | null;
  /** Settings group to show when Settings opens (then cleared). */
  settingsGroup: string | null;
  /** A search to continue in Settings → Devices (then cleared). */
  deviceQuery: string | null;
  /** The weather details (forecast, rain radar), opened from the outside temperature. */
  weatherOpen: boolean;
  /** The day (YYYY-MM-DD) the big agenda opens at; null = today. */
  agendaDay: string | null;
  /** Where on screen the agenda was opened from (the widget or a day in the month), so it can grow out of it. */
  agendaOrigin: ScreenRect | null;
  /** The floor plan editor (fullscreen, over everything). */
  plannerOpen: boolean;
  /** The "Omgeving testen" panel over the 3D view. */
  skyLabOpen: boolean;
  /** The home screen's widgets can be moved, resized and hidden (after a long press). */
  homeEditing: boolean;
  /** Stofzuiger: the whole home, or only the rooms picked (in the panel, or by tapping them in 3D). */
  vacuumTarget: 'all' | 'rooms';
  vacuumRooms: RoomId[];
  setSection: (section: Section) => void;
  /** Opens Settings at a group. */
  openSettings: (group: string) => void;
  clearSettingsGroup: () => void;
  setDeviceQuery: (query: string) => void;
  clearDeviceQuery: () => void;
  selectRoom: (room: RoomId | null) => void;
  /** Shows another floor in 3D (closes a room on another floor). */
  setFloor: (floorId: string | null) => void;
  setView: (view: '3d' | 'top') => void;
  resetView: () => void;
  setSkyPreview: (preview: SkyPreview | null) => void;
  /** Opening the weather closes an open room and vice versa (they share the panel). */
  setWeatherOpen: (open: boolean) => void;
  /** Opens the big agenda (fullscreen) at a day, growing out of the element tapped. */
  openAgenda: (day?: string | null, origin?: ScreenRect | null) => void;
  openPlanner: () => void;
  closePlanner: () => void;
  /** Opening shows the panel; closing it also ends the preview. */
  setSkyLabOpen: (open: boolean) => void;
  setHomeEditing: (editing: boolean) => void;
  setVacuumTarget: (target: 'all' | 'rooms') => void;
  /** Adds or removes a room to clean (and switches to rooms). */
  toggleVacuumRoom: (room: RoomId) => void;
  clearVacuumRooms: () => void;
}

export const useUi = create<UiState>((set) => ({
  section: 'overview',
  previousSection: 'overview',
  selectedRoom: null,
  floorId: null,
  view: '3d',
  resetViewToken: 0,
  skyPreview: null,
  settingsGroup: null,
  deviceQuery: null,
  weatherOpen: false,
  agendaDay: null,
  agendaOrigin: null,
  plannerOpen: false,
  skyLabOpen: false,
  homeEditing: false,
  vacuumTarget: 'all',
  vacuumRooms: [],
  setSection: (section) =>
    set((s) =>
      !isFullscreen(s.section) && isFullscreen(section)
        ? { section, previousSection: s.section, weatherOpen: false, homeEditing: false }
        : { section, weatherOpen: false, homeEditing: false },
    ),
  openSettings: (group) =>
    set((s) => ({ section: 'settings', previousSection: isFullscreen(s.section) ? s.previousSection : s.section, settingsGroup: group, weatherOpen: false })),
  clearSettingsGroup: () => set({ settingsGroup: null }),
  setDeviceQuery: (query) => set({ deviceQuery: query }),
  clearDeviceQuery: () => set({ deviceQuery: null }),
  selectRoom: (room) => set(room ? { selectedRoom: room, weatherOpen: false } : { selectedRoom: null }),
  setFloor: (floorId) => set({ floorId, selectedRoom: null }),
  setView: (view) => set({ view }),
  resetView: () => set((s) => ({ selectedRoom: null, resetViewToken: s.resetViewToken + 1 })),
  setSkyPreview: (preview) => set({ skyPreview: preview && (preview.minutes !== null || preview.condition) ? preview : null }),
  setWeatherOpen: (open) => set(open ? { weatherOpen: true, selectedRoom: null } : { weatherOpen: false }),
  openAgenda: (day = null, origin = null) =>
    set((s) => ({
      section: 'agenda',
      previousSection: isFullscreen(s.section) ? s.previousSection : s.section,
      agendaDay: day,
      agendaOrigin: origin,
      selectedRoom: null,
      weatherOpen: false,
    })),
  openPlanner: () => set({ plannerOpen: true, selectedRoom: null, weatherOpen: false, homeEditing: false }),
  closePlanner: () => set({ plannerOpen: false }),
  setSkyLabOpen: (open) => set(open ? { skyLabOpen: true } : { skyLabOpen: false, skyPreview: null }),
  setHomeEditing: (editing) => set(editing ? { homeEditing: true, selectedRoom: null, weatherOpen: false } : { homeEditing: false }),
  setVacuumTarget: (vacuumTarget) => set({ vacuumTarget }),
  toggleVacuumRoom: (room) =>
    set((s) => ({
      vacuumTarget: 'rooms',
      vacuumRooms: s.vacuumRooms.includes(room) ? s.vacuumRooms.filter((r) => r !== room) : [...s.vacuumRooms, room],
    })),
  clearVacuumRooms: () => set({ vacuumRooms: [] }),
}));

/** 'auto': light from sunrise, dark from sunset (at home, per Home Assistant's location). */
export type ThemePref = 'auto' | 'light' | 'dark';
export type QualityPref = 'auto' | 'low' | 'high';

interface PrefsState {
  theme: ThemePref;
  quality: QualityPref;
  keepAwake: boolean;
  /** Let the time of day and the weather tint the 3D surroundings (sky, light, rain, snow). */
  ambience: boolean;
  /** Developer options (Settings → Developer), switched on by tapping the version seven times. */
  devMode: boolean;
  /** Last home location from Home Assistant, kept so the theme is right before connecting. */
  site: SiteLocation | null;
  /** The home screen's widgets as arranged on this device, per layout; absent = the default. */
  homeLayouts: Partial<Record<LayoutMode, HomeLayout>>;
  /** Spotify playlists, albums and the like kept out of the music drawer on this device (content ids). */
  hiddenMusic: string[];
  setTheme: (theme: ThemePref) => void;
  setQuality: (quality: QualityPref) => void;
  setKeepAwake: (keepAwake: boolean) => void;
  setAmbience: (ambience: boolean) => void;
  setDevMode: (devMode: boolean) => void;
  setSite: (site: SiteLocation) => void;
  /** null = back to the default arrangement. */
  setHomeLayout: (mode: LayoutMode, layout: HomeLayout | null) => void;
  setMusicHidden: (id: string, hidden: boolean) => void;
}

/** Per-device display preferences (localStorage, never sent to the server). */
export const usePrefs = create<PrefsState>()(
  persist(
    (set) => ({
      theme: 'auto',
      quality: 'auto',
      keepAwake: false,
      ambience: true,
      devMode: false,
      site: null,
      homeLayouts: {},
      hiddenMusic: [],
      setTheme: (theme) => set({ theme }),
      setQuality: (quality) => set({ quality }),
      setKeepAwake: (keepAwake) => set({ keepAwake }),
      setAmbience: (ambience) => set({ ambience }),
      setDevMode: (devMode) => set({ devMode }),
      setSite: (site) =>
        set((s) => (s.site?.latitude === site.latitude && s.site?.longitude === site.longitude ? s : { site })),
      setHomeLayout: (mode, layout) =>
        set((s) => {
          const homeLayouts = { ...s.homeLayouts };
          if (layout) homeLayouts[mode] = layout;
          else delete homeLayouts[mode];
          return { homeLayouts };
        }),
      setMusicHidden: (id, hidden) =>
        set((s) => ({ hiddenMusic: hidden ? [...new Set([...s.hiddenMusic, id])] : s.hiddenMusic.filter((h) => h !== id) })),
    }),
    { name: 'thuis.prefs', version: 1 },
  ),
);
