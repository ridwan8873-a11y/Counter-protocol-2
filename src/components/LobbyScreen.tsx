import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Crosshair,
  Maximize,
  Minimize,
  PackageOpen,
  RotateCw,
  Sparkles,
  Trophy,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {
  CASE_COST,
  EVENT_TIERS,
  MISSIONS,
  OPERATION_END_TIMESTAMP,
  SKINABLE_WEAPONS,
  SKINS,
  SKIN_LIST,
  WEAPONS,
} from '../game/data';
import {
  calculateHeadshotPct,
  calculateKD,
  getNextRank,
  getRankForRating,
  hasSkinUnlocked,
  rollWeaponCase,
  type CaseDrop,
} from '../game/rules';
import { SOUND_PACK_KEYS, soundManager } from '../game/SoundPackManager';
import type { ActiveMultiplayerSession } from '../game/net/netTypes';
import type {
  Difficulty,
  GameMode,
  GameSettings,
  LobbyTab,
  MapId,
  PlayerProfile,
  SkinId,
  SoundKey,
  Team,
  WeaponId,
} from '../game/types';
import { MultiplayerPanel } from './MultiplayerPanel';

interface LobbyScreenProps {
  tab: LobbyTab;
  onTabChange: (t: LobbyTab) => void;
  mode: GameMode;
  onModeChange: (m: GameMode) => void;
  mapId: MapId;
  onMapChange: (m: MapId) => void;
  difficulty: Difficulty;
  onDifficultyChange: (d: Difficulty) => void;
  preferredTeam: Team;
  onTeamChange: (t: Team) => void;
  profile: PlayerProfile;
  settings: GameSettings;
  onSettingsChange: (s: GameSettings) => void;
  onStartMatch: () => void;
  onLaunchMultiplayerMatch: (session: ActiveMultiplayerSession) => void;
  showcaseWeapon: WeaponId;
  onShowcaseWeaponChange: (w: WeaponId) => void;
  onInspectSpin: () => void;
  onBuyOrEquipSkin: (w: WeaponId, s: SkinId) => void;
  onClaimMission: (missionId: string) => void;
  onClaimEventTier: (level: number) => void;
  onCaseOpened: (drop: CaseDrop) => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
}

export const LobbyScreen: React.FC<LobbyScreenProps> = ({
  tab,
  onTabChange,
  mode,
  onModeChange,
  mapId,
  onMapChange,
  difficulty,
  onDifficultyChange,
  preferredTeam,
  onTeamChange,
  profile,
  settings,
  onSettingsChange,
  onStartMatch,
  onLaunchMultiplayerMatch,
  showcaseWeapon,
  onShowcaseWeaponChange,
  onInspectSpin,
  onBuyOrEquipSkin,
  onClaimMission,
  onClaimEventTier,
  onCaseOpened,
  isFullscreen,
  onToggleFullscreen,
}) => {
  // Event countdown clock
  const [countdown, setCountdown] = useState('');
  useEffect(() => {
    const update = () => {
      const diff = Math.max(0, OPERATION_END_TIMESTAMP - Date.now());
      const days = Math.floor(diff / 86400000);
      const hrs = Math.floor((diff % 86400000) / 3600000);
      const mins = Math.floor((diff % 3600000) / 60000);
      setCountdown(`${days}d ${hrs}h ${mins}m`);
    };
    update();
    const id = window.setInterval(update, 30000);
    return () => clearInterval(id);
  }, []);

  // Custom WAV Sound Pack state
  const [soundPackMap, setSoundPackMap] = useState<Partial<Record<SoundKey, string>>>(() =>
    soundManager.getLoadedPackSummary()
  );
  const [wavError, setWavError] = useState<string | null>(null);

  const handleWavUpload = async (key: SoundKey, file: File | null) => {
    if (!file) return;
    setWavError(null);
    try {
      const name = await soundManager.loadCustomWav(key, file);
      setSoundPackMap((prev) => ({ ...prev, [key]: name }));
      soundManager.play(key, 0.7);
    } catch {
      setWavError(`Gagal memuat file audio untuk ${key}. Pastikan format .wav valid.`);
    }
  };

  // Case Roulette Modal state
  const [caseOpen, setCaseOpen] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [stripItems, setStripItems] = useState<CaseDrop[]>([]);
  const [stripOffset, setStripOffset] = useState(0);
  const [wonDrop, setWonDrop] = useState<CaseDrop | null>(null);
  const spinTimerRef = useRef<number>(0);

  const startCaseSpin = () => {
    if (spinning || profile.credits < CASE_COST) return;
    soundManager.play('ui_click');
    const items: CaseDrop[] = [];
    for (let i = 0; i < 36; i++) {
      items.push(rollWeaponCase());
    }
    const winIdx = 28;
    const finalDrop = items[winIdx];
    setStripItems(items);
    setWonDrop(null);
    setStripOffset(0);
    setSpinning(true);

    const itemWidth = 132;
    const targetOffset = winIdx * itemWidth - 220 + (Math.random() - 0.5) * 40;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setStripOffset(targetOffset);
      });
    });

    window.clearTimeout(spinTimerRef.current);
    spinTimerRef.current = window.setTimeout(() => {
      setSpinning(false);
      setWonDrop(finalDrop);
      soundManager.play(finalDrop.rarity === 'legendary' ? 'bomb_defused' : 'headshot', 0.85);
      onCaseOpened(finalDrop);
    }, 3400);
  };

  useEffect(() => {
    return () => window.clearTimeout(spinTimerRef.current);
  }, []);

  const rank = useMemo(() => getRankForRating(profile.rating), [profile.rating]);
  const nextRank = useMemo(() => getNextRank(profile.rating), [profile.rating]);
  const kd = useMemo(() => calculateKD(profile.kills, profile.deaths), [profile.kills, profile.deaths]);
  const hsPct = useMemo(
    () => calculateHeadshotPct(profile.headshots, profile.kills),
    [profile.headshots, profile.kills]
  );

  const equippedForShowcase = profile.equippedSkins[showcaseWeapon] ?? 'default';

  const tabs: { id: LobbyTab; label: string }[] = [
    { id: 'play', label: 'PLAY' },
    { id: 'multiplayer', label: 'MULTIPLAYER' },
    { id: 'loadout', label: 'LOADOUT' },
    { id: 'events', label: 'EVENTS' },
    { id: 'profile', label: 'PROFILE' },
    { id: 'settings', label: 'SETTINGS' },
  ];

  const completedMissions = profile.missions.filter((m) => {
    const def = MISSIONS.find((d) => d.id === m.id);
    return def ? m.progress >= def.target : false;
  }).length;
  const totalMissions = MISSIONS.length;
  const equippedSkinDef = SKINS[equippedForShowcase] ?? SKINS.default;
  const showcaseWeaponDef = WEAPONS[showcaseWeapon];

  const cycleMode = () => {
    soundManager.play('ui_click', 0.45);
    const order: GameMode[] = ['competitive', 'tdm', 'ffa', 'deathmatch', 'practice'];
    onModeChange(order[(order.indexOf(mode) + 1) % order.length]);
  };
  const cycleMap = () => {
    soundManager.play('ui_click', 0.45);
    const order: MapId[] = ['de_sandstorm', 'de_fracture'];
    onMapChange(order[(order.indexOf(mapId) + 1) % order.length]);
  };
  const cycleDifficulty = () => {
    soundManager.play('ui_click', 0.45);
    const order: Difficulty[] = ['easy', 'normal', 'hard', 'expert'];
    onDifficultyChange(order[(order.indexOf(difficulty) + 1) % order.length]);
  };
  const toggleTeam = () => {
    soundManager.play('ui_click', 0.45);
    onTeamChange(preferredTeam === 'CT' ? 'T' : 'CT');
  };
  const modeLabel =
    mode === 'competitive'
      ? '5v5 BOMB DEFUSAL'
      : mode === 'tdm'
        ? 'TEAM DEATHMATCH'
        : mode === 'ffa'
          ? 'FREE FOR ALL'
          : mode === 'deathmatch'
            ? 'DEATHMATCH'
            : 'PRACTICE RANGE';

  const quickSlots: { id: string; weaponId: WeaponId; label: string; icon: React.ReactNode }[] = [
    {
      id: 'knife',
      weaponId: 'knife',
      label: 'Knife',
      icon: (
        <svg viewBox="0 0 40 20" className="w-7 h-3.5 fill-current" aria-hidden="true">
          <path d="M2 12 L11 10 L13 7 L15 10 L38 8 L33 13 L15 13 L13 15 L11 13 L2 14 Z" />
        </svg>
      ),
    },
    {
      id: 'pistol',
      weaponId: 'usps',
      label: 'Pistol',
      icon: (
        <svg viewBox="0 0 36 22" className="w-6 h-3.5 fill-current" aria-hidden="true">
          <path d="M3 5 H26 V9 H15 L12 19 H6 L9 9 H3 Z M27 6 H34 V8 H27 Z" />
        </svg>
      ),
    },
    {
      id: 'rifle',
      weaponId: showcaseWeapon === 'knife' || showcaseWeapon === 'usps' || showcaseWeapon === 'deagle' || showcaseWeapon === 'glock18' ? 'm4a1s' : showcaseWeapon,
      label: 'Rifle',
      icon: (
        <svg viewBox="0 0 48 22" className="w-8 h-4 fill-current" aria-hidden="true">
          <path d="M2 7 H11 L14 6 H29 V8 H46 V10 H29 V12 H24 L25 18 H21 L20 12 H15 L13 17 H9 L11 12 H6 L3 15 H1 Z" />
        </svg>
      ),
    },
    {
      id: 'he',
      weaponId: 'ak47',
      label: 'HE',
      icon: (
        <svg viewBox="0 0 22 24" className="w-4 h-4 fill-current" aria-hidden="true">
          <path d="M8 2 H14 V5 H12 V7 C16 8 18 11 18 15 C18 19 15 22 11 22 C7 22 4 19 4 15 C4 11 6 8 10 7 V5 H8 Z" />
        </svg>
      ),
    },
    {
      id: 'smoke',
      weaponId: 'm4a1s',
      label: 'Smoke',
      icon: (
        <svg viewBox="0 0 20 24" className="w-4 h-4 fill-current" aria-hidden="true">
          <path d="M7 2 H13 V5 H12 V7 H15 V21 H5 V7 H8 V5 H7 Z" />
        </svg>
      ),
    },
  ];

  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between pointer-events-none">
      {/* Slim Translucent Top Navigation Bar matching CS2 reference */}
      <header
        className="flex items-center justify-between gap-2 sm:gap-3 px-3 sm:px-5 h-11 sm:h-12 border-b border-white/12 pointer-events-auto shrink-0"
        style={{
          background: 'rgba(11, 14, 20, 0.75)',
          backdropFilter: 'blur(10px)',
          WebkitBackdropFilter: 'blur(10px)',
        }}
      >
        <div className="flex items-center gap-2 shrink-0">
          <img
            src="/icons/icon-192.png"
            alt="Counter Protocol 2"
            className="w-7 h-7 sm:w-8 sm:h-8 rounded-md object-cover border border-[#F5B700]/45 shrink-0"
          />
          <span className="font-display text-xl sm:text-2xl font-extrabold tracking-wider text-white leading-none">
            CP<span className="text-[#F5B700]">2</span>
          </span>
          <div className="h-5 w-px bg-white/15 hidden sm:block" />
          <div className="hidden sm:flex flex-col text-[8px] font-mono-tech tracking-[0.18em] text-slate-300 leading-tight uppercase">
            <span>RAFKA</span>
            <span>STUDIOS</span>
          </div>
        </div>

        <nav
          className="flex items-center justify-center gap-1 sm:gap-2 flex-1 min-w-0 h-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          aria-label="Lobby navigation"
        >
          {tabs.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  soundManager.play('ui_click', 0.5);
                  onTabChange(t.id);
                }}
                className={`px-2 sm:px-3.5 h-full text-[11px] sm:text-xs font-display font-bold tracking-wider uppercase whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 ${
                  active
                    ? 'text-[#F5B700] border-[#F5B700] bg-[#F5B700]/12'
                    : 'text-slate-300 border-transparent hover:text-white hover:bg-white/5'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <div className="flex items-center gap-1.5 px-2.5 py-1 border border-[#F5B700]/40 bg-[#0B0E14]/65 text-[11px] font-mono-tech text-[#F5B700] font-bold whitespace-nowrap">
            <span className="w-3.5 h-3.5 rounded-full bg-[#F5B700] text-[#0B0E14] text-[9px] font-black flex items-center justify-center leading-none">
              C
            </span>
            {profile.credits.toLocaleString()} CR
          </div>

          {/* Rank badge shield icon */}
          <button
            type="button"
            onClick={() => onTabChange('profile')}
            title={`Rank: ${rank.name}`}
            aria-label={`Rank: ${rank.name}`}
            className="w-7 h-7 sm:w-8 sm:h-8 flex items-center justify-center cursor-pointer"
          >
            <svg viewBox="0 0 28 32" className="w-6 h-7" aria-hidden="true">
              <path d="M14 2L25 6V16C25 22.5 20.3 27.6 14 30C7.7 27.6 3 22.5 3 16V6L14 2Z" fill="#182130" stroke="#F5B700" strokeWidth="2" />
              <path d="M8 13L14 17L20 13M8 18L14 22L20 18" stroke={rank.color} strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>

          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
            title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen Landscape'}
            className="w-7 h-7 sm:w-8 sm:h-8 flex items-center justify-center border border-white/15 bg-[#0B0E14]/65 hover:border-[#F5B700] text-slate-200 hover:text-[#F5B700] transition-colors cursor-pointer shrink-0"
          >
            {isFullscreen ? <Minimize className="w-3.5 h-3.5" /> : <Maximize className="w-3.5 h-3.5" />}
          </button>
        </div>
      </header>

      {/* Main Content Area — Leaves central 3D showcase clear on PLAY & LOADOUT */}
      <main className="flex-1 relative overflow-hidden">
        {tab === 'play' && (
          <div className="h-full flex flex-col justify-between px-3 pt-2 pb-2 sm:px-5 sm:py-3">
            {/* Top-left subtle match status line */}
            <div className="text-[10px] sm:text-[11px] font-mono-tech tracking-[0.14em] text-slate-100/90 uppercase drop-shadow pointer-events-none">
              {modeLabel}
              <span className="mx-1.5 text-slate-300/60">•</span>
              {mapId === 'de_sandstorm' ? 'DE_SANDSTORM' : 'DE_FRACTURE'}
              <span className="mx-1.5 text-slate-300/60">•</span>
              <span className={preferredTeam === 'CT' ? 'text-sky-300' : 'text-[#F5B700]'}>{preferredTeam}</span>
              <span className="mx-1.5 text-slate-300/60">•</span>
              {difficulty.toUpperCase()} AI
            </div>

            {/* Middle-Left Glassmorphism Operator Card */}
            <div className="my-auto py-1 flex items-center">
              <button
                type="button"
                onClick={() => {
                  soundManager.play('ui_click', 0.45);
                  onTabChange('loadout');
                }}
                className="w-[152px] sm:w-[178px] lg:w-[214px] p-2.5 sm:p-3 border border-white/18 text-left cursor-pointer pointer-events-auto transition-colors hover:border-[#F5B700]/70"
                style={{
                  background: 'rgba(11, 14, 20, 0.70)',
                  backdropFilter: 'blur(8px)',
                  WebkitBackdropFilter: 'blur(8px)',
                }}
              >
                <div className="text-[9px] font-mono-tech text-slate-300/80 uppercase tracking-wider leading-none">
                  OPERATOR:
                </div>
                <div className="font-display text-lg sm:text-xl font-extrabold text-white tracking-wider uppercase leading-tight mt-0.5">
                  VANGUARD
                </div>
                <div className="flex items-center gap-1.5 text-[10px] font-mono-tech text-emerald-400 font-bold uppercase mt-0.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  READY
                </div>

                {/* Mini equipped weapon preview */}
                <div className="mt-2 pt-2 border-t border-white/12">
                  <div className="h-9 sm:h-11 bg-black/30 border border-white/10 flex items-center justify-center px-2">
                    <svg viewBox="0 0 88 26" className="w-full h-7 text-slate-200 fill-current opacity-85" aria-hidden="true">
                      <path d="M4 11 H17 L20 9 H48 V11 H82 V13.5 H48 V16 H40 L42 23 H36 L34 16 H25 L22 22 H16 L19 16 H10 L5 19 H2 Z M32 6 H44 V9 H32 Z" />
                    </svg>
                  </div>
                  <div className="mt-1.5 text-[9px] sm:text-[10px] font-mono-tech text-slate-200 uppercase truncate">
                    {showcaseWeaponDef.shortName} <span className="text-slate-400">|</span>{' '}
                    <span className="text-[#F5B700]">{equippedSkinDef.name.toUpperCase()}</span>
                  </div>
                </div>
              </button>
            </div>

            {/* Bottom Row: Challenges (Left) · Quick Loadout Strip (Center) · Mode Card + PLAY (Right) */}
            <div className="flex items-end justify-between gap-2 sm:gap-3 pointer-events-auto">
              {/* Bottom-Left: Challenges / Daily Missions */}
              <button
                type="button"
                onClick={() => {
                  soundManager.play('ui_click', 0.5);
                  onTabChange('events');
                }}
                className="flex items-center gap-2 sm:gap-2.5 px-2.5 sm:px-3.5 py-1.5 sm:py-2 border border-white/15 hover:border-[#F5B700]/70 text-left cursor-pointer shrink-0 transition-colors"
                style={{
                  background: 'rgba(11, 14, 20, 0.72)',
                  backdropFilter: 'blur(8px)',
                  WebkitBackdropFilter: 'blur(8px)',
                }}
              >
                <Trophy className="w-4 h-4 sm:w-5 sm:h-5 text-[#F5B700] shrink-0" />
                <div className="leading-tight">
                  <div className="text-[9px] sm:text-[10px] font-bold text-white uppercase tracking-wider whitespace-nowrap">
                    Challenges <span className="hidden sm:inline">/ Daily Missions</span>
                  </div>
                  <div className="text-[9px] font-mono-tech text-slate-300 uppercase mt-0.5">
                    {completedMissions}/{totalMissions} COMPLETED
                  </div>
                </div>
              </button>

              {/* Bottom-Center: Translucent Quick Loadout Slot Strip */}
              <div
                className="hidden sm:flex items-center gap-1 px-2 py-1 border border-white/15"
                style={{
                  background: 'rgba(11, 14, 20, 0.66)',
                  backdropFilter: 'blur(8px)',
                  WebkitBackdropFilter: 'blur(8px)',
                }}
              >
                {quickSlots.map((slot) => (
                  <button
                    key={slot.id}
                    type="button"
                    title={`Loadout: ${slot.label}`}
                    aria-label={`Open ${slot.label} in Loadout`}
                    onClick={() => {
                      soundManager.play('ui_click', 0.45);
                      onShowcaseWeaponChange(slot.weaponId);
                      onTabChange('loadout');
                    }}
                    className="w-9 lg:w-12 h-6 flex items-center justify-center text-slate-200/80 hover:text-[#F5B700] hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    {slot.icon}
                  </button>
                ))}
              </div>

              {/* Bottom-Right: Clickable Match Card stacked right above gold PLAY button */}
              <div className="flex flex-col items-stretch gap-1.5 sm:gap-2 shrink-0 w-[186px] sm:w-[218px] lg:w-[244px]">
                <div
                  className="p-2 sm:p-2.5 border border-[#F5B700]/45 flex flex-col gap-0.5 text-[10px] font-mono-tech uppercase"
                  style={{
                    background:
                      mapId === 'de_sandstorm'
                        ? 'linear-gradient(105deg, rgba(11,14,20,0.92) 56%, rgba(168,128,74,0.48) 100%)'
                        : 'linear-gradient(105deg, rgba(11,14,20,0.92) 56%, rgba(120,130,140,0.52) 100%)',
                    backdropFilter: 'blur(8px)',
                    WebkitBackdropFilter: 'blur(8px)',
                  }}
                >
                  <button
                    type="button"
                    onClick={cycleMode}
                    className="text-left text-slate-300 hover:text-white cursor-pointer truncate"
                    title="Klik untuk ganti Mode"
                  >
                    MODE: <span className="text-white font-bold">{modeLabel}</span>
                  </button>
                  <button
                    type="button"
                    onClick={cycleMap}
                    className="text-left text-slate-300 hover:text-white cursor-pointer truncate"
                    title="Klik untuk ganti Map"
                  >
                    MAP:{' '}
                    <span className="text-[#F5B700] font-bold">
                      {mapId === 'de_sandstorm' ? 'DE_SANDSTORM' : 'DE_FRACTURE'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={cycleDifficulty}
                    className="text-left text-slate-300 hover:text-white cursor-pointer truncate"
                    title="Klik untuk ganti AI Bot"
                  >
                    BOTS: <span className="text-white font-bold">{difficulty.toUpperCase()}</span>
                  </button>
                  <button
                    type="button"
                    onClick={toggleTeam}
                    className="text-left text-slate-300 hover:text-white cursor-pointer truncate"
                    title="Klik untuk ganti Tim Awal (CT / T)"
                  >
                    TEAM:{' '}
                    <span className={`font-bold ${preferredTeam === 'CT' ? 'text-sky-400' : 'text-[#F5B700]'}`}>
                      {preferredTeam === 'CT' ? 'COUNTER-TERRORIST' : 'TERRORIST'}
                    </span>
                  </button>
                </div>

                <button
                  type="button"
                  data-start="true"
                  onClick={() => {
                    soundManager.unlock();
                    soundManager.play('ui_click');
                    onStartMatch();
                  }}
                  className="h-10 sm:h-11 lg:h-12 px-4 bg-[#F5B700] hover:bg-[#ffc928] text-[#0B0E14] font-display text-xl lg:text-2xl font-extrabold tracking-[0.14em] uppercase cursor-pointer transition-colors flex items-center justify-between"
                >
                  <span className="w-4" aria-hidden="true" />
                  <span>&#9654; PLAY</span>
                  <Crosshair className="w-4 h-4 sm:w-5 sm:h-5 opacity-85" />
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === 'multiplayer' && (
          <MultiplayerPanel
            profile={profile}
            settings={settings}
            onSettingsChange={onSettingsChange}
            defaultMode={mode}
            defaultMapId={mapId}
            defaultDifficulty={difficulty}
            onLaunchMultiplayerMatch={onLaunchMultiplayerMatch}
            onBackToOffline={() => onTabChange('play')}
          />
        )}

        {tab === 'loadout' && (
          <div className="h-full flex flex-col justify-between p-4 sm:p-5">
            {/* Top-left compact weapon selector list */}
            <div className="flex justify-between items-start gap-4">
              <div
                className="w-52 sm:w-60 p-3 border border-white/12 pointer-events-auto max-h-[calc(100vh-180px)] overflow-y-auto cp2-scroll"
                style={{ background: 'rgba(11, 14, 20, 0.90)' }}
              >
                <div className="text-[11px] font-mono-tech text-slate-400 uppercase tracking-wider mb-2">
                  Armory Weapons
                </div>
                <div className="flex flex-col gap-1 max-h-[42vh] overflow-y-auto cp2-scroll pr-1">
                  {SKINABLE_WEAPONS.map((wId) => {
                    const w = WEAPONS[wId];
                    const active = showcaseWeapon === wId;
                    const eqSkin = SKINS[profile.equippedSkins[wId] ?? 'default'];
                    return (
                      <button
                        key={wId}
                        type="button"
                        onClick={() => {
                          soundManager.play('ui_click', 0.45);
                          onShowcaseWeaponChange(wId);
                        }}
                        className={`flex items-center justify-between px-3 py-2 text-left border cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#F5B700]/15 border-[#F5B700] text-white'
                            : 'bg-[#121722] border-white/5 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        <div>
                          <div className="text-sm font-bold leading-tight">{w.name}</div>
                          <div className="text-[10px] text-slate-400">{eqSkin.name}</div>
                        </div>
                        <span
                          className="w-2.5 h-2.5 shrink-0"
                          style={{ backgroundColor: eqSkin.accentHex }}
                          aria-hidden="true"
                        />
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    soundManager.play('ui_click', 0.5);
                    onInspectSpin();
                  }}
                  className="mt-3 w-full py-2 border border-white/15 bg-[#121722] hover:border-[#F5B700] text-xs font-semibold text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  Inspect Spin
                </button>
                <div className="mt-2 text-[10px] text-slate-400 text-center">
                  Drag layar 3D untuk memutar senjata
                </div>
              </div>

              {/* Right compact weapon info readout */}
              <div
                className="hidden sm:block p-3 border border-white/12 pointer-events-auto text-right max-w-xs"
                style={{ background: 'rgba(11, 14, 20, 0.88)' }}
              >
                <div className="font-display text-2xl font-extrabold text-white tracking-wide">
                  {WEAPONS[showcaseWeapon].name}
                </div>
                <div className="text-xs text-slate-300 mt-0.5">{WEAPONS[showcaseWeapon].description}</div>
                <div className="mt-2 flex items-center justify-end gap-3 text-[11px] font-mono-tech text-slate-300">
                  <span>DMG {WEAPONS[showcaseWeapon].damage}</span>
                  <span>·</span>
                  <span>MAG {WEAPONS[showcaseWeapon].magSize}</span>
                  <span>·</span>
                  <span>${WEAPONS[showcaseWeapon].cost}</span>
                </div>
              </div>
            </div>

            {/* Bottom Skin Finishes Strip */}
            <div
              className="flex items-center gap-2 p-2.5 border border-white/12 pointer-events-auto overflow-x-auto cp2-scroll"
              style={{ background: 'rgba(11, 14, 20, 0.92)' }}
            >
              {SKIN_LIST.map((skin) => {
                const unlocked = hasSkinUnlocked(profile, showcaseWeapon, skin.id);
                const equipped = equippedForShowcase === skin.id;
                const canAfford = profile.credits >= skin.price;
                return (
                  <button
                    key={skin.id}
                    type="button"
                    onClick={() => {
                      soundManager.play('ui_click');
                      onBuyOrEquipSkin(showcaseWeapon, skin.id);
                    }}
                    disabled={!unlocked && !canAfford}
                    className={`min-w-[148px] p-2.5 border text-left transition-colors shrink-0 cursor-pointer disabled:opacity-50 ${
                      equipped
                        ? 'border-[#F5B700] bg-[#F5B700]/15'
                        : 'border-white/10 bg-[#121722] hover:border-white/30'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="w-6 h-3 border border-white/20"
                        style={{
                          background: `linear-gradient(120deg, ${skin.primaryHex} 45%, ${skin.accentHex} 100%)`,
                        }}
                      />
                      <span className="text-[10px] font-mono-tech uppercase" style={{ color: skin.rarityColor }}>
                        {skin.rarity}
                      </span>
                    </div>
                    <div className="text-xs font-bold text-white mt-1.5">{skin.name}</div>
                    <div className="text-[11px] font-mono-tech mt-0.5 text-slate-300">
                      {equipped ? 'EQUIPPED' : unlocked ? 'EQUIP' : `${skin.price} CR`}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'events' && (
          <div
            className="h-full overflow-y-auto cp2-scroll p-4 sm:p-6 pointer-events-auto"
            style={{ background: 'rgba(11, 14, 20, 0.94)' }}
          >
            <div className="max-w-5xl mx-auto flex flex-col gap-5">
              {/* Seasonal Event Banner */}
              <div className="p-5 border border-[#F5B700]/40 bg-[#121722] flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <div className="text-xs font-mono-tech text-[#F5B700] tracking-widest uppercase">
                    Seasonal Event · Berakhir dalam {countdown}
                  </div>
                  <h2 className="font-display text-3xl sm:text-4xl font-extrabold text-white tracking-wide mt-0.5">
                    OPERATION GOLDEN SANDS
                  </h2>
                  <p className="text-xs text-slate-300 mt-1">
                    Selesaikan misi gameplay asli untuk mendapatkan Kredit, Event XP, dan skin eksklusif.
                  </p>
                  {/* XP Progress Bar */}
                  <div className="mt-3 max-w-md">
                    <div className="flex justify-between text-[11px] font-mono-tech text-slate-300 mb-1">
                      <span>Event XP</span>
                      <span>{profile.eventXp} / 1500 XP</span>
                    </div>
                    <div className="h-2 bg-[#0B0E14] overflow-hidden border border-white/10">
                      <div
                        className="h-full bg-[#F5B700] transition-all"
                        style={{ width: `${Math.min(100, (profile.eventXp / 1500) * 100)}%` }}
                      />
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    soundManager.play('ui_click');
                    setCaseOpen(true);
                  }}
                  className="px-5 py-3 bg-[#F5B700] hover:bg-[#ffc928] text-[#0B0E14] font-display text-xl font-extrabold tracking-wider uppercase flex items-center gap-2 cursor-pointer shrink-0"
                >
                  <PackageOpen className="w-5 h-5" />
                  Buka Weapon Case ({CASE_COST} CR)
                </button>
              </div>

              {/* Event Reward Tiers */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {EVENT_TIERS.map((tier) => {
                  const unlocked = profile.eventXp >= tier.xp;
                  const claimed = profile.eventClaimedLevels.includes(tier.level);
                  return (
                    <div key={tier.level} className="p-3 border border-white/10 bg-[#121722] flex flex-col justify-between gap-2">
                      <div>
                        <div className="text-[10px] font-mono-tech text-slate-400">
                          Tier {tier.level} · {tier.xp} XP
                        </div>
                        <div className="text-sm font-bold text-white mt-0.5">{tier.label}</div>
                      </div>
                      <button
                        type="button"
                        disabled={!unlocked || claimed}
                        onClick={() => {
                          soundManager.play('bomb_defused', 0.6);
                          onClaimEventTier(tier.level);
                        }}
                        className={`py-1.5 text-xs font-bold uppercase cursor-pointer transition-colors ${
                          claimed
                            ? 'bg-emerald-950/50 text-emerald-400 border border-emerald-500/30'
                            : unlocked
                              ? 'bg-[#F5B700] text-[#0B0E14]'
                              : 'bg-[#0B0E14] text-slate-500 border border-white/10'
                        }`}
                      >
                        {claimed ? 'CLAIMED' : unlocked ? 'CLAIM' : 'LOCKED'}
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Daily / Weekly Missions */}
              <div>
                <h3 className="font-display text-xl font-bold text-white tracking-wider uppercase mb-2.5">
                  Misi Aktif
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {MISSIONS.map((m) => {
                    const prog = profile.missions.find((pm) => pm.id === m.id) ?? {
                      id: m.id,
                      progress: 0,
                      claimed: false,
                    };
                    const done = prog.progress >= m.target;
                    return (
                      <div key={m.id} className="p-4 border border-white/10 bg-[#121722] flex items-center justify-between gap-3">
                        <div className="flex-1 min-w-0">
                          <div className="text-[10px] font-mono-tech text-[#F5B700] uppercase">
                            {m.cadence} · +{m.creditReward} CR · +{m.xpReward} XP
                          </div>
                          <div className="text-sm font-bold text-white mt-0.5">{m.title}</div>
                          <div className="text-xs text-slate-400 mt-0.5">{m.description}</div>
                          <div className="mt-2 flex items-center gap-2">
                            <div className="flex-1 h-1.5 bg-[#0B0E14] border border-white/10 overflow-hidden">
                              <div
                                className="h-full bg-[#F5B700]"
                                style={{ width: `${Math.min(100, (prog.progress / m.target) * 100)}%` }}
                              />
                            </div>
                            <span className="text-[11px] font-mono-tech text-slate-300">
                              {prog.progress}/{m.target}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={!done || prog.claimed}
                          onClick={() => {
                            soundManager.play('round_win', 0.6);
                            onClaimMission(m.id);
                          }}
                          className={`px-3.5 py-2 text-xs font-bold uppercase shrink-0 cursor-pointer ${
                            prog.claimed
                              ? 'bg-emerald-950/50 text-emerald-400 border border-emerald-500/30'
                              : done
                                ? 'bg-[#F5B700] text-[#0B0E14]'
                                : 'bg-[#0B0E14] text-slate-500 border border-white/10'
                          }`}
                        >
                          {prog.claimed ? 'CLAIMED' : 'CLAIM'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'profile' && (
          <div
            className="h-full overflow-y-auto cp2-scroll p-4 sm:p-6 pointer-events-auto"
            style={{ background: 'rgba(11, 14, 20, 0.94)' }}
          >
            <div className="max-w-5xl mx-auto flex flex-col gap-5">
              {/* Rank & Stats Header */}
              <div className="p-5 border border-white/12 bg-[#121722] flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div
                    className="w-16 h-16 overflow-hidden border-2 shrink-0 rounded-md"
                    style={{ borderColor: rank.color, background: 'rgba(11,14,20,0.9)' }}
                  >
                    <img
                      src="/icons/icon-192.png"
                      alt="Player Profile"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div>
                    <div className="text-[11px] font-mono-tech text-slate-400 uppercase">Competitive Rank</div>
                    <div className="font-display text-3xl font-extrabold text-white tracking-wide" style={{ color: rank.color }}>
                      {rank.name}
                    </div>
                    <div className="text-xs font-mono-tech text-slate-300">
                      {profile.rating} ELO {nextRank ? `· Target ${nextRank.name} (${nextRank.minRating})` : '· Max Rank'}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-4 text-center">
                  <div>
                    <div className="font-display text-2xl font-bold text-[#F5B700] tabular-nums">{kd}</div>
                    <div className="text-[10px] font-mono-tech text-slate-400 uppercase">K/D Ratio</div>
                  </div>
                  <div>
                    <div className="font-display text-2xl font-bold text-white tabular-nums">{hsPct}%</div>
                    <div className="text-[10px] font-mono-tech text-slate-400 uppercase">Headshot</div>
                  </div>
                  <div>
                    <div className="font-display text-2xl font-bold text-white tabular-nums">{profile.wins}</div>
                    <div className="text-[10px] font-mono-tech text-slate-400 uppercase">Wins</div>
                  </div>
                  <div>
                    <div className="font-display text-2xl font-bold text-white tabular-nums">{profile.kills}</div>
                    <div className="text-[10px] font-mono-tech text-slate-400 uppercase">Total Kills</div>
                  </div>
                </div>
              </div>

              {/* Match History */}
              <div>
                <h3 className="font-display text-xl font-bold text-white tracking-wider uppercase mb-2.5 flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-[#F5B700]" />
                  Riwayat Pertandingan
                </h3>
                <div className="border border-white/10 bg-[#121722] overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-white/10 text-[10px] font-mono-tech text-slate-400 uppercase">
                        <th className="py-2.5 px-3">Hasil</th>
                        <th className="py-2.5 px-3">Map</th>
                        <th className="py-2.5 px-3">Skor</th>
                        <th className="py-2.5 px-3">K / D</th>
                        <th className="py-2.5 px-3">HS</th>
                        <th className="py-2.5 px-3">Tanggal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5 font-mono-tech">
                      {profile.matchHistory.map((mh) => (
                        <tr key={mh.id} className="hover:bg-white/5">
                          <td className="py-2.5 px-3 font-bold">
                            <span
                              className={
                                mh.result === 'WIN'
                                  ? 'text-emerald-400'
                                  : mh.result === 'LOSS'
                                    ? 'text-rose-400'
                                    : 'text-slate-300'
                              }
                            >
                              {mh.result}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-white uppercase">{mh.mapId}</td>
                          <td className="py-2.5 px-3 text-slate-200 tabular-nums">
                            {mh.scoreCT} : {mh.scoreT}
                          </td>
                          <td className="py-2.5 px-3 text-slate-200 tabular-nums">
                            {mh.kills}/{mh.deaths}
                          </td>
                          <td className="py-2.5 px-3 text-slate-300 tabular-nums">{mh.headshots}</td>
                          <td className="py-2.5 px-3 text-slate-400">{mh.date}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'settings' && (
          <div
            className="h-full overflow-y-auto cp2-scroll p-4 sm:p-6 pointer-events-auto"
            style={{ background: 'rgba(11, 14, 20, 0.94)' }}
          >
            <div className="max-w-4xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* General / Controls Settings */}
              <div className="p-5 border border-white/12 bg-[#121722] flex flex-col gap-4">
                <h2 className="font-display text-2xl font-bold text-white uppercase tracking-wide">
                  Gameplay & Grafis
                </h2>

                <label className="flex flex-col gap-1.5 text-xs text-slate-300">
                  <div className="flex justify-between">
                    <span>Sensitivitas Aim (Touch / Mouse)</span>
                    <span className="font-mono-tech text-[#F5B700]">{settings.touchSensitivity.toFixed(1)}x</span>
                  </div>
                  <input
                    type="range"
                    min="0.3"
                    max="2.5"
                    step="0.1"
                    value={settings.touchSensitivity}
                    onChange={(e) => onSettingsChange({ ...settings, touchSensitivity: parseFloat(e.target.value) })}
                    className="cp2-slider"
                  />
                </label>

                <label className="flex flex-col gap-1.5 text-xs text-slate-300">
                  <div className="flex justify-between">
                    <span>Sensitivitas ADS / Scope</span>
                    <span className="font-mono-tech text-[#F5B700]">{settings.adsSensitivity.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min="0.2"
                    max="1.2"
                    step="0.05"
                    value={settings.adsSensitivity}
                    onChange={(e) => onSettingsChange({ ...settings, adsSensitivity: parseFloat(e.target.value) })}
                    className="cp2-slider"
                  />
                </label>

                <label className="flex flex-col gap-1.5 text-xs text-slate-300">
                  <div className="flex justify-between">
                    <span>Sensitivitas Gyroscope</span>
                    <span className="font-mono-tech text-[#F5B700]">{settings.gyroSensitivity.toFixed(1)}x</span>
                  </div>
                  <input
                    type="range"
                    min="0.2"
                    max="2.5"
                    step="0.1"
                    value={settings.gyroSensitivity}
                    onChange={(e) => onSettingsChange({ ...settings, gyroSensitivity: parseFloat(e.target.value) })}
                    className="cp2-slider"
                  />
                </label>

                <label className="flex flex-col gap-1.5 text-xs text-slate-300">
                  <div className="flex justify-between">
                    <span>Volume Suara</span>
                    <span className="font-mono-tech text-[#F5B700]">{Math.round(settings.volume * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={settings.volume}
                    onChange={(e) => onSettingsChange({ ...settings, volume: parseFloat(e.target.value) })}
                    className="cp2-slider"
                  />
                </label>

                <label className="flex flex-col gap-1.5 text-xs text-slate-300">
                  <div className="flex justify-between">
                    <span>Opasitas HUD</span>
                    <span className="font-mono-tech text-[#F5B700]">{Math.round(settings.hudOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0.35"
                    max="1"
                    step="0.05"
                    value={settings.hudOpacity}
                    onChange={(e) => onSettingsChange({ ...settings, hudOpacity: parseFloat(e.target.value) })}
                    className="cp2-slider"
                  />
                </label>

                <div className="flex flex-col gap-1.5 text-xs text-slate-300">
                  <span>Kualitas Grafis (Mobile Target 60 FPS)</span>
                  <div className="flex gap-2">
                    {(['low', 'med'] as const).map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => onSettingsChange({ ...settings, graphics: g })}
                        className={`flex-1 py-2 uppercase font-bold border cursor-pointer ${
                          settings.graphics === g
                            ? 'bg-[#F5B700]/15 border-[#F5B700] text-[#F5B700]'
                            : 'bg-[#0B0E14] border-white/10 text-slate-400'
                        }`}
                      >
                        {g === 'low' ? 'Low (Max FPS)' : 'Medium (Shadows)'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5 text-xs text-slate-300">
                  <span>Kontrol Sentuh Mobile</span>
                  <div className="flex gap-2">
                    {(['auto', 'always', 'off'] as const).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => onSettingsChange({ ...settings, showTouchControls: opt })}
                        className={`flex-1 py-2 uppercase font-bold border cursor-pointer ${
                          settings.showTouchControls === opt
                            ? 'bg-[#F5B700]/15 border-[#F5B700] text-[#F5B700]'
                            : 'bg-[#0B0E14] border-white/10 text-slate-400'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex flex-col gap-1.5 text-xs text-slate-300">
                  <div className="flex justify-between">
                    <span>Ukuran Tombol Touch</span>
                    <span className="font-mono-tech text-[#F5B700]">{Math.round(settings.buttonScale * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0.8"
                    max="1.3"
                    step="0.05"
                    value={settings.buttonScale}
                    onChange={(e) => onSettingsChange({ ...settings, buttonScale: parseFloat(e.target.value) })}
                    className="cp2-slider"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => onSettingsChange({ ...settings, leftFireButton: !settings.leftFireButton })}
                    className={`py-2 uppercase font-bold border cursor-pointer ${
                      settings.leftFireButton ? 'bg-[#F5B700]/15 border-[#F5B700] text-[#F5B700]' : 'bg-[#0B0E14] border-white/10 text-slate-400'
                    }`}
                  >
                    Fire Kiri: {settings.leftFireButton ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onSettingsChange({ ...settings, aimAssist: !settings.aimAssist })}
                    className={`py-2 uppercase font-bold border cursor-pointer ${
                      settings.aimAssist ? 'bg-[#F5B700]/15 border-[#F5B700] text-[#F5B700]' : 'bg-[#0B0E14] border-white/10 text-slate-400'
                    }`}
                  >
                    Aim Assist: {settings.aimAssist ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const next = !settings.gyroEnabled;
                      if (next && typeof DeviceOrientationEvent !== 'undefined') {
                        const doe = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
                        if (typeof doe.requestPermission === 'function') {
                          await doe.requestPermission().catch(() => {});
                        }
                      }
                      onSettingsChange({ ...settings, gyroEnabled: next });
                    }}
                    className={`py-2 uppercase font-bold border cursor-pointer ${
                      settings.gyroEnabled ? 'bg-[#F5B700]/15 border-[#F5B700] text-[#F5B700]' : 'bg-[#0B0E14] border-white/10 text-slate-400'
                    }`}
                  >
                    Gyroscope: {settings.gyroEnabled ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onSettingsChange({ ...settings, showDevTools: !settings.showDevTools })}
                    className={`py-2 uppercase font-bold border cursor-pointer ${
                      settings.showDevTools ? 'bg-[#F5B700]/15 border-[#F5B700] text-[#F5B700]' : 'bg-[#0B0E14] border-white/10 text-slate-400'
                    }`}
                  >
                    Tombol DEV: {settings.showDevTools ? 'ON' : 'OFF'}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={onToggleFullscreen}
                  className="py-2.5 bg-[#0B0E14] border border-[#F5B700]/60 text-[#F5B700] font-bold text-xs uppercase flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
                  {isFullscreen ? 'Keluar Fullscreen' : 'Mode Fullscreen Landscape'}
                </button>

                {/* Multiplayer Network Tick Rate & TURN Relay shortcut */}
                <div className="pt-3 mt-1 border-t border-white/10 flex flex-col gap-2 text-xs text-slate-300">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white uppercase">Network Tick Rate (Online)</span>
                    <button
                      type="button"
                      onClick={() => onTabChange('multiplayer')}
                      className="text-[10px] font-mono-tech text-[#F5B700] uppercase cursor-pointer"
                    >
                      Buka TURN Config →
                    </button>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {([10, 15, 20, 30] as const).map((hz) => (
                      <button
                        key={hz}
                        type="button"
                        onClick={() => onSettingsChange({ ...settings, networkTickRate: hz })}
                        className={`py-1.5 font-mono-tech font-bold border cursor-pointer ${
                          settings.networkTickRate === hz
                            ? 'bg-[#F5B700]/15 border-[#F5B700] text-[#F5B700]'
                            : 'bg-[#0B0E14] border-white/10 text-slate-400'
                        }`}
                      >
                        {hz}Hz
                      </button>
                    ))}
                  </div>
                </div>

                {/* Crosshair Customizer */}
                <div className="pt-3 mt-1 border-t border-white/10 flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <span className="font-display text-lg font-bold text-white uppercase tracking-wide flex items-center gap-1.5">
                      <Crosshair className="w-4 h-4 text-[#F5B700]" />
                      Crosshair Customizer
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onSettingsChange({
                          ...settings,
                          crosshair: { color: '#F5B700', size: 10, gap: 5, thickness: 2, dot: true, dynamic: true },
                        })
                      }
                      className="text-[10px] font-mono-tech text-slate-400 hover:text-[#F5B700] uppercase cursor-pointer"
                    >
                      Reset
                    </button>
                  </div>

                  {/* Live Crosshair Preview Box */}
                  <div
                    className="h-24 border border-white/12 relative flex items-center justify-center overflow-hidden"
                    style={{
                      background:
                        'radial-gradient(circle at center, rgba(46,56,74,0.45) 0%, rgba(11,14,20,0.98) 85%)',
                    }}
                  >
                    <div className="relative flex items-center justify-center">
                      {settings.crosshair.dot && (
                        <div
                          style={{
                            width: `${settings.crosshair.thickness + 1}px`,
                            height: `${settings.crosshair.thickness + 1}px`,
                            backgroundColor: settings.crosshair.color,
                            borderRadius: '9999px',
                          }}
                        />
                      )}
                      <div
                        className="absolute left-1/2 -translate-x-1/2"
                        style={{
                          bottom: `${settings.crosshair.gap}px`,
                          width: `${settings.crosshair.thickness}px`,
                          height: `${settings.crosshair.size}px`,
                          backgroundColor: settings.crosshair.color,
                        }}
                      />
                      <div
                        className="absolute left-1/2 -translate-x-1/2"
                        style={{
                          top: `${settings.crosshair.gap}px`,
                          width: `${settings.crosshair.thickness}px`,
                          height: `${settings.crosshair.size}px`,
                          backgroundColor: settings.crosshair.color,
                        }}
                      />
                      <div
                        className="absolute top-1/2 -translate-y-1/2"
                        style={{
                          right: `${settings.crosshair.gap}px`,
                          height: `${settings.crosshair.thickness}px`,
                          width: `${settings.crosshair.size}px`,
                          backgroundColor: settings.crosshair.color,
                        }}
                      />
                      <div
                        className="absolute top-1/2 -translate-y-1/2"
                        style={{
                          left: `${settings.crosshair.gap}px`,
                          height: `${settings.crosshair.thickness}px`,
                          width: `${settings.crosshair.size}px`,
                          backgroundColor: settings.crosshair.color,
                        }}
                      />
                    </div>
                  </div>

                  {/* Color swatches */}
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-300">
                    <span>Warna</span>
                    <div className="flex items-center gap-1.5">
                      {['#F5B700', '#22C55E', '#38BDF8', '#FFFFFF', '#FB7185'].map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          aria-label={`Crosshair color ${hex}`}
                          onClick={() =>
                            onSettingsChange({ ...settings, crosshair: { ...settings.crosshair, color: hex } })
                          }
                          className={`w-6 h-6 border cursor-pointer ${
                            settings.crosshair.color === hex ? 'border-white scale-110' : 'border-white/25 opacity-80'
                          }`}
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  </div>

                  <label className="flex flex-col gap-1 text-xs text-slate-300">
                    <div className="flex justify-between">
                      <span>Panjang Garis</span>
                      <span className="font-mono-tech text-[#F5B700]">{settings.crosshair.size}px</span>
                    </div>
                    <input
                      type="range"
                      min="4"
                      max="18"
                      step="1"
                      value={settings.crosshair.size}
                      onChange={(e) =>
                        onSettingsChange({
                          ...settings,
                          crosshair: { ...settings.crosshair, size: parseInt(e.target.value, 10) },
                        })
                      }
                      className="cp2-slider"
                    />
                  </label>

                  <label className="flex flex-col gap-1 text-xs text-slate-300">
                    <div className="flex justify-between">
                      <span>Jarak Tengah (Gap)</span>
                      <span className="font-mono-tech text-[#F5B700]">{settings.crosshair.gap}px</span>
                    </div>
                    <input
                      type="range"
                      min="2"
                      max="12"
                      step="1"
                      value={settings.crosshair.gap}
                      onChange={(e) =>
                        onSettingsChange({
                          ...settings,
                          crosshair: { ...settings.crosshair, gap: parseInt(e.target.value, 10) },
                        })
                      }
                      className="cp2-slider"
                    />
                  </label>

                  <label className="flex flex-col gap-1 text-xs text-slate-300">
                    <div className="flex justify-between">
                      <span>Ketebalan</span>
                      <span className="font-mono-tech text-[#F5B700]">{settings.crosshair.thickness}px</span>
                    </div>
                    <input
                      type="range"
                      min="1"
                      max="4"
                      step="1"
                      value={settings.crosshair.thickness}
                      onChange={(e) =>
                        onSettingsChange({
                          ...settings,
                          crosshair: { ...settings.crosshair, thickness: parseInt(e.target.value, 10) },
                        })
                      }
                      className="cp2-slider"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() =>
                        onSettingsChange({
                          ...settings,
                          crosshair: { ...settings.crosshair, dot: !settings.crosshair.dot },
                        })
                      }
                      className={`py-1.5 uppercase font-bold border cursor-pointer ${
                        settings.crosshair.dot
                          ? 'bg-[#F5B700]/15 border-[#F5B700] text-[#F5B700]'
                          : 'bg-[#0B0E14] border-white/10 text-slate-400'
                      }`}
                    >
                      Center Dot: {settings.crosshair.dot ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onSettingsChange({
                          ...settings,
                          crosshair: { ...settings.crosshair, dynamic: !settings.crosshair.dynamic },
                        })
                      }
                      className={`py-1.5 uppercase font-bold border cursor-pointer ${
                        settings.crosshair.dynamic
                          ? 'bg-[#F5B700]/15 border-[#F5B700] text-[#F5B700]'
                          : 'bg-[#0B0E14] border-white/10 text-slate-400'
                      }`}
                    >
                      Dynamic Spread: {settings.crosshair.dynamic ? 'ON' : 'OFF'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Custom .wav Sound Pack Manager */}
              <div className="p-5 border border-white/12 bg-[#121722] flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-2xl font-bold text-white uppercase tracking-wide flex items-center gap-2">
                    <Volume2 className="w-5 h-5 text-[#F5B700]" />
                    SoundPackManager (.WAV)
                  </h2>
                </div>
                <p className="text-xs text-slate-400">
                  Ganti efek suara prosedural bawaan dengan file `.wav` CS asli dari perangkat Anda (tersimpan di memori sesi).
                </p>
                {wavError && <div className="text-xs text-rose-400">{wavError}</div>}
                <div className="max-h-72 overflow-y-auto cp2-scroll flex flex-col gap-1.5 pr-1">
                  {SOUND_PACK_KEYS.map(({ key, label }) => {
                    const loaded = soundPackMap[key];
                    return (
                      <div key={key} className="flex items-center justify-between gap-2 px-3 py-2 bg-[#0B0E14] border border-white/5 text-xs">
                        <div className="min-w-0">
                          <div className="text-white font-semibold">{label}</div>
                          <div className="text-[10px] text-slate-400 truncate">
                            {loaded ?? 'Procedural Web Audio'}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => soundManager.play(key, 0.7)}
                            className="px-2 py-1 border border-white/15 text-slate-300 hover:text-white cursor-pointer"
                          >
                            Test
                          </button>
                          <label className="px-2 py-1 bg-[#F5B700]/15 border border-[#F5B700]/50 text-[#F5B700] cursor-pointer flex items-center gap-1">
                            <Upload className="w-3 h-3" />
                            WAV
                            <input
                              type="file"
                              accept=".wav,audio/wav,audio/x-wav"
                              className="hidden"
                              onChange={(e) => handleWavUpload(key, e.target.files?.[0] ?? null)}
                            />
                          </label>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Case Roulette Modal */}
      {caseOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-auto"
          style={{ background: 'rgba(11, 14, 20, 0.88)' }}
        >
          <div className="w-full max-w-2xl border border-[#F5B700]/40 bg-[#121722] p-5">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-[#F5B700]" />
                <h3 className="font-display text-2xl font-extrabold text-white uppercase tracking-wide">
                  Golden Sands Weapon Case
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close case dialog"
                onClick={() => !spinning && setCaseOpen(false)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Roulette Viewport */}
            <div className="relative h-28 bg-[#0B0E14] border border-white/15 overflow-hidden flex items-center">
              {/* Center Gold Indicator Line */}
              <div className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-0.5 bg-[#F5B700] z-10 pointer-events-none" />
              <div
                className="flex gap-2 px-4"
                style={{
                  transform: `translateX(${-stripOffset}px)`,
                  transition: spinning ? 'transform 3.2s cubic-bezier(0.12, 0.82, 0.16, 1)' : 'none',
                }}
              >
                {(stripItems.length > 0
                  ? stripItems
                  : Array.from({ length: 12 }, () => rollWeaponCase())
                ).map((item, idx) => {
                  const sk = SKINS[item.skinId];
                  return (
                    <div
                      key={idx}
                      className="w-[124px] h-20 shrink-0 border bg-[#121722] p-2 flex flex-col justify-between"
                      style={{ borderColor: sk.rarityColor }}
                    >
                      <div className="text-[10px] font-mono-tech uppercase" style={{ color: sk.rarityColor }}>
                        {item.rarity}
                      </div>
                      <div className="text-xs font-bold text-white truncate">{WEAPONS[item.weaponId].name}</div>
                      <div className="text-[10px] text-slate-300 truncate">{sk.name}</div>
                    </div>
                  );
                })}
              </div>
            </div>

            {wonDrop && (
              <div className="mt-4 p-3 border border-[#F5B700] bg-[#F5B700]/10 text-center">
                <div className="text-xs font-mono-tech text-[#F5B700] uppercase">Skin Diperoleh!</div>
                <div className="font-display text-2xl font-extrabold text-white">
                  {WEAPONS[wonDrop.weaponId].name} — {SKINS[wonDrop.skinId].name}
                </div>
              </div>
            )}

            <div className="mt-4 flex items-center justify-between gap-3">
              <div className="text-xs font-mono-tech text-slate-300">
                Saldo: <span className="text-[#F5B700] font-bold">{profile.credits} CR</span>
              </div>
              <button
                type="button"
                disabled={spinning || profile.credits < CASE_COST}
                onClick={startCaseSpin}
                className="px-6 py-2.5 bg-[#F5B700] hover:bg-[#ffc928] disabled:opacity-40 text-[#0B0E14] font-display text-lg font-extrabold uppercase tracking-wider cursor-pointer"
              >
                {spinning ? 'MEMBUKA...' : `SPIN (${CASE_COST} CR)`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
