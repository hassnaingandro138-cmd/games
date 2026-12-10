import { VEHICLES, getDefaultCustomization } from '../data/vehicles';
import {
  CarCustomization,
  GameSettings,
  PlayerProgress,
} from '../types/game';

const PROGRESS_KEY = 'extreme_horizon_progress_v2';
const SETTINGS_KEY = 'extreme_horizon_settings_v3';

export function getDefaultProgress(): PlayerProgress {
  const customizations: Record<string, CarCustomization> = {};
  for (const v of VEHICLES) {
    customizations[v.id] = getDefaultCustomization(v);
  }

  return {
    playerName: 'Horizon Driver',
    credits: 120000,
    xp: 0,
    level: 1,
    unlockedCareerLevel: 1,
    careerLevelStars: {},
    selectedVehicleId: 'nebula-760s',
    ownedVehicleIds: ['nebula-760s', 'bmw-m5', 'aetheris-v12', 'kurogane-rs', 'titan-baja'],
    customizations,
    eventRecords: {},
    discoveredBiomes: ['Modern City', 'Tropical Coast'],
    discoveredLandmarks: [],
    achievements: [],
    totalDistanceKm: 0,
    topSpeedEverKmh: 0,
    totalDriftPoints: 0,
    driverPersonaId: 'apex-pro',
    bmwM5DefaultApplied: true,
    videoHeroCarApplied: true,
  };
}

export function getDefaultSettings(): GameSettings {
  return {
    graphics: 'MEDIUM',
    weather: 'rain',
    timeOfDay: 'night',
    dynamicCycle: false,
    aiDifficulty: 'Medium',
    masterVolume: 0.75,
    engineVolume: 0.8,
    sfxVolume: 0.8,
    musicVolume: 0.45,
    muted: false,
    showTouchControls: 'auto',
    steeringSensitivity: 1.0,
    units: 'kmh',
  };
}

export function loadProgress(): PlayerProgress {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (!raw) return getDefaultProgress();
    const parsed = JSON.parse(raw) as Partial<PlayerProgress>;
    const def = getDefaultProgress();
    const baseOwned =
      parsed.ownedVehicleIds && parsed.ownedVehicleIds.length > 0
        ? parsed.ownedVehicleIds
        : def.ownedVehicleIds;
    let ownedWithHero = baseOwned.includes('bmw-m5') ? baseOwned : ['bmw-m5', ...baseOwned];
    if (!ownedWithHero.includes('nebula-760s')) {
      ownedWithHero = ['nebula-760s', ...ownedWithHero];
    }
    const applyVideoHero = !parsed.videoHeroCarApplied;
    const mergedCustomizations: Record<string, CarCustomization> = {
      ...def.customizations,
      ...(parsed.customizations || {}),
    };
    if (applyVideoHero) {
      mergedCustomizations['nebula-760s'] = def.customizations['nebula-760s'];
    }
    const next: PlayerProgress = {
      ...def,
      ...parsed,
      driverPersonaId: parsed.driverPersonaId || def.driverPersonaId,
      unlockedCareerLevel: parsed.unlockedCareerLevel ?? 1,
      careerLevelStars: parsed.careerLevelStars ?? {},
      customizations: mergedCustomizations,
      ownedVehicleIds: ownedWithHero,
      selectedVehicleId: applyVideoHero
        ? 'nebula-760s'
        : parsed.selectedVehicleId || def.selectedVehicleId,
      bmwM5DefaultApplied: true,
      videoHeroCarApplied: true,
    };
    if (applyVideoHero) {
      saveProgress(next);
    }
    return next;
  } catch {
    return getDefaultProgress();
  }
}

export function saveProgress(progress: PlayerProgress): void {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return getDefaultSettings();
    return { ...getDefaultSettings(), ...JSON.parse(raw) };
  } catch {
    return getDefaultSettings();
  }
}

export function saveSettings(settings: GameSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}

export function xpForLevel(level: number): number {
  return Math.round(500 * Math.pow(level, 1.35));
}
