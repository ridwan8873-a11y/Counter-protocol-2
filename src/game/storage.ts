import { DEFAULT_PROFILE, DEFAULT_SETTINGS, MISSIONS } from './data';
import type { GameSettings, PlayerProfile } from './types';

const PROFILE_KEY = 'cp2_profile_v1';
const SETTINGS_KEY = 'cp2_settings_v1';

export function loadProfile(): PlayerProfile {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return structuredClone(DEFAULT_PROFILE);
    const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
    const existingMissions = Array.isArray(parsed.missions) ? parsed.missions : [];
    const mergedMissions = MISSIONS.map((def) => {
      const found = existingMissions.find((m) => m.id === def.id);
      return found ?? { id: def.id, progress: 0, claimed: false };
    });
    return {
      ...structuredClone(DEFAULT_PROFILE),
      ...parsed,
      unlockedSkins: {
        ...DEFAULT_PROFILE.unlockedSkins,
        ...(parsed.unlockedSkins ?? {}),
      },
      equippedSkins: {
        ...DEFAULT_PROFILE.equippedSkins,
        ...(parsed.equippedSkins ?? {}),
      },
      missions: mergedMissions,
      matchHistory: Array.isArray(parsed.matchHistory)
        ? parsed.matchHistory.slice(0, 25)
        : structuredClone(DEFAULT_PROFILE.matchHistory),
      eventClaimedLevels: Array.isArray(parsed.eventClaimedLevels)
        ? parsed.eventClaimedLevels
        : [],
    };
  } catch {
    return structuredClone(DEFAULT_PROFILE);
  }
}

export function saveProfile(profile: PlayerProfile): void {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return structuredClone(DEFAULT_SETTINGS);
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    return {
      ...structuredClone(DEFAULT_SETTINGS),
      ...parsed,
      adsSensitivity:
        typeof parsed.adsSensitivity === 'number' && Number.isFinite(parsed.adsSensitivity)
          ? parsed.adsSensitivity
          : DEFAULT_SETTINGS.adsSensitivity,
      gyroSensitivity:
        typeof parsed.gyroSensitivity === 'number' && Number.isFinite(parsed.gyroSensitivity)
          ? parsed.gyroSensitivity
          : DEFAULT_SETTINGS.gyroSensitivity,
      networkTickRate:
        parsed.networkTickRate === 10 ||
        parsed.networkTickRate === 15 ||
        parsed.networkTickRate === 20 ||
        parsed.networkTickRate === 30
          ? parsed.networkTickRate
          : DEFAULT_SETTINGS.networkTickRate,
      backendUrl: typeof parsed.backendUrl === 'string' ? parsed.backendUrl : '',
      turnUrl: typeof parsed.turnUrl === 'string' ? parsed.turnUrl : '',
      turnUsername: typeof parsed.turnUsername === 'string' ? parsed.turnUsername : '',
      turnCredential: typeof parsed.turnCredential === 'string' ? parsed.turnCredential : '',
      forceTurnRelay: Boolean(parsed.forceTurnRelay),
      crosshair: {
        ...DEFAULT_SETTINGS.crosshair,
        ...(parsed.crosshair ?? {}),
      },
    };
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

export function saveSettings(settings: GameSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}
