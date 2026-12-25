import { useCallback, useEffect, useRef, useState } from 'react';
import { Smartphone } from 'lucide-react';
import { CASE_COST, EVENT_TIERS, MISSIONS, SKINS } from './game/data';
import { GameEngine } from './game/GameEngine';
import { LobbyEngine } from './game/LobbyEngine';
import type { ActiveMultiplayerSession } from './game/net/netTypes';
import { closeRoomAsHost, leaveRoomAsMember } from './game/net/roomService';
import { hasSkinUnlocked, incrementMissionProgress, type CaseDrop } from './game/rules';
import { soundManager } from './game/SoundPackManager';
import { loadProfile, loadSettings, saveProfile, saveSettings } from './game/storage';
import type {
  AppScreen,
  Difficulty,
  GameMode,
  GameSettings,
  HudSnapshot,
  LobbyTab,
  MapId,
  PlayerProfile,
  SkinId,
  Team,
  WeaponId,
} from './game/types';
import { LobbyScreen } from './components/LobbyScreen';
import { MatchHUD } from './components/MatchHUD';

export default function App() {
  const [screen, setScreen] = useState<AppScreen>('title');
  const [lobbyTab, setLobbyTab] = useState<LobbyTab>('play');
  const [mode, setMode] = useState<GameMode>('competitive');
  const [mapId, setMapId] = useState<MapId>('de_sandstorm');
  const [difficulty, setDifficulty] = useState<Difficulty>('normal');
  const [preferredTeam, setPreferredTeam] = useState<Team>('CT');
  const [showcaseWeapon, setShowcaseWeapon] = useState<WeaponId>('ak47');

  const [profile, setProfile] = useState<PlayerProfile>(() => loadProfile());
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [buyMenuOpen, setBuyMenuOpen] = useState(false);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [matchSession, setMatchSession] = useState(0);
  const [activeMpSession, setActiveMpSession] = useState<ActiveMultiplayerSession | null>(null);

  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const lobbyEngineRef = useRef<LobbyEngine | null>(null);
  const gameEngineRef = useRef<GameEngine | null>(null);
  const profileRef = useRef(profile);
  const settingsRef = useRef(settings);
  const activeMpSessionRef = useRef<ActiveMultiplayerSession | null>(activeMpSession);
  activeMpSessionRef.current = activeMpSession;
  const pausedRef = useRef(false);

  useEffect(() => {
    profileRef.current = profile;
    saveProfile(profile);
  }, [profile]);

  useEffect(() => {
    settingsRef.current = settings;
    saveSettings(settings);
    soundManager.setVolume(settings.volume);
    gameEngineRef.current?.updateSettings(settings);
  }, [settings]);

  // Mirror state to document.body.dataset.state for clean verification & styling
  useEffect(() => {
    document.body.dataset.state = screen;
  }, [screen]);

  // Fullscreen listener & landscape lock attempt
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    const doc = document as Document & { exitFullscreen?: () => Promise<void> };
    const el = document.documentElement as HTMLElement & {
      requestFullscreen?: () => Promise<void>;
    };
    if (!document.fullscreenElement) {
      el.requestFullscreen?.()
        .then(() => {
          const orient = screenOrientation();
          orient?.lock?.('landscape').catch(() => {});
        })
        .catch(() => {});
    } else {
      doc.exitFullscreen?.().catch(() => {});
    }
  }, []);

  // Initialize / teardown LobbyEngine vs GameEngine inside isolated canvas mount ref
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    if (screen === 'title') {
      if (gameEngineRef.current) {
        gameEngineRef.current.dispose();
        gameEngineRef.current = null;
      }
      if (!lobbyEngineRef.current) {
        lobbyEngineRef.current = new LobbyEngine(
          mount,
          showcaseWeapon,
          profileRef.current.equippedSkins[showcaseWeapon] ?? 'default'
        );
      }
      lobbyEngineRef.current.setViewMode(lobbyTab === 'loadout' ? 'armory' : 'lobby');
      lobbyEngineRef.current.setShowcaseWeapon(
        showcaseWeapon,
        profileRef.current.equippedSkins[showcaseWeapon] ?? 'default'
      );
      return;
    }

    // Active match ('playing', 'paused', 'gameover')
    if (lobbyEngineRef.current) {
      lobbyEngineRef.current.dispose();
      lobbyEngineRef.current = null;
    }
    if (!gameEngineRef.current) {
      pausedRef.current = false;
      gameEngineRef.current = new GameEngine(mount, {
        mode,
        mapId,
        difficulty,
        playerTeam: preferredTeam,
        initialRating: profileRef.current.rating,
        settings: settingsRef.current,
        equippedSkins: profileRef.current.equippedSkins,
        multiplayer: activeMpSessionRef.current ?? undefined,
        callbacks: {
          onHudUpdate: (snap) => {
            setHud(snap);
            if (snap.screen === 'gameover') {
              setScreen('gameover');
            }
          },
          onMissionEvent: (ev) => {
            setProfile((prev) => {
              if (ev === 'kill') {
                return {
                  ...prev,
                  kills: prev.kills + 1,
                  missions: incrementMissionProgress(prev.missions, 'kills', 1),
                };
              }
              if (ev === 'headshot') {
                return {
                  ...prev,
                  headshots: prev.headshots + 1,
                  missions: incrementMissionProgress(prev.missions, 'headshots', 1),
                };
              }
              if (ev === 'bomb_action') {
                return {
                  ...prev,
                  plants: prev.plants + 1,
                  missions: incrementMissionProgress(prev.missions, 'bomb_action', 1),
                };
              }
              if (ev === 'ak47_win') {
                return {
                  ...prev,
                  missions: incrementMissionProgress(prev.missions, 'ak47_wins', 1),
                };
              }
              return prev;
            });
          },
          onMatchFinish: (summary) => {
            setProfile((prev) => ({
              ...prev,
              credits: prev.credits + summary.creditsEarned,
              eventXp: prev.eventXp + summary.xpEarned,
              rating: Math.max(0, prev.rating + summary.ratingDelta),
              wins: prev.wins + (summary.result === 'WIN' ? 1 : 0),
              losses: prev.losses + (summary.result === 'LOSS' ? 1 : 0),
              deaths: prev.deaths + summary.deaths,
              defuses: prev.defuses + summary.defuses,
              matchHistory: [
                {
                  id: `match-${Date.now()}`,
                  date: new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }),
                  mode: summary.mode,
                  mapId: summary.mapId,
                  result: summary.result,
                  scoreCT: summary.scoreCT,
                  scoreT: summary.scoreT,
                  playerTeam: summary.playerTeam,
                  kills: summary.kills,
                  deaths: summary.deaths,
                  headshots: summary.headshots,
                  mvpCount: summary.mvpCount,
                },
                ...prev.matchHistory.slice(0, 19),
              ],
            }));
          },
          onPauseRequest: () => {
            setBuyMenuOpen((open) => {
              if (open) return false;
              const next = !pausedRef.current;
              pausedRef.current = next;
              gameEngineRef.current?.setPaused(next);
              setScreen(next ? 'paused' : 'playing');
              return false;
            });
          },
          onBuyToggleRequest: () => {
            setBuyMenuOpen((open) => !open);
          },
        },
      });
    }
  }, [screen, mode, mapId, difficulty, matchSession]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sync lobby camera & showcase weapon without recreating WebGLRenderer
  useEffect(() => {
    if (screen !== 'title' || !lobbyEngineRef.current) return;
    lobbyEngineRef.current.setViewMode(lobbyTab === 'loadout' ? 'armory' : 'lobby');
    lobbyEngineRef.current.setShowcaseWeapon(
      showcaseWeapon,
      profile.equippedSkins[showcaseWeapon] ?? 'default'
    );
  }, [lobbyTab, showcaseWeapon, profile.equippedSkins, screen]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      lobbyEngineRef.current?.dispose();
      gameEngineRef.current?.dispose();
    };
  }, []);

  const handleStartMatch = useCallback(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    activeMpSessionRef.current = null;
    setActiveMpSession(null);
    setBuyMenuOpen(false);
    setScreen('playing');
  }, []);

  const handleLaunchMultiplayerMatch = useCallback((session: ActiveMultiplayerSession) => {
    (document.activeElement as HTMLElement | null)?.blur?.();
    const myMember = session.members.find((m) => m.uid === session.localUid);
    const assignedTeam: Team = myMember?.team ?? 'CT';
    activeMpSessionRef.current = session;
    setActiveMpSession(session);
    setMode(session.room.mode);
    setMapId(session.room.mapId);
    setDifficulty(session.room.botDifficulty);
    setPreferredTeam(assignedTeam);
    setBuyMenuOpen(false);
    setHud(null);
    setScreen('playing');
  }, []);

  // ?autostart=1 and Enter/Space start handshake
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      handleStartMatch();
    }
  }, [handleStartMatch]);

  useEffect(() => {
    if (screen !== 'title' || lobbyTab !== 'play') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        handleStartMatch();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screen, lobbyTab, handleStartMatch]);

  const handleBuyOrEquipSkin = (wId: WeaponId, skinId: SkinId) => {
    setProfile((prev) => {
      const unlocked = hasSkinUnlocked(prev, wId, skinId);
      if (unlocked) {
        return {
          ...prev,
          equippedSkins: { ...prev.equippedSkins, [wId]: skinId },
        };
      }
      const price = SKINS[skinId].price;
      if (prev.credits < price) return prev;
      const list = prev.unlockedSkins[wId] ?? ['default'];
      return {
        ...prev,
        credits: prev.credits - price,
        unlockedSkins: { ...prev.unlockedSkins, [wId]: [...list, skinId] },
        equippedSkins: { ...prev.equippedSkins, [wId]: skinId },
      };
    });
  };

  const handleClaimMission = (missionId: string) => {
    const def = MISSIONS.find((m) => m.id === missionId);
    if (!def) return;
    setProfile((prev) => {
      const mp = prev.missions.find((m) => m.id === missionId);
      if (!mp || mp.claimed || mp.progress < def.target) return prev;
      return {
        ...prev,
        credits: prev.credits + def.creditReward,
        eventXp: prev.eventXp + def.xpReward,
        missions: prev.missions.map((m) => (m.id === missionId ? { ...m, claimed: true } : m)),
      };
    });
  };

  const handleClaimEventTier = (level: number) => {
    const tier = EVENT_TIERS.find((t) => t.level === level);
    if (!tier) return;
    setProfile((prev) => {
      if (prev.eventXp < tier.xp || prev.eventClaimedLevels.includes(level)) return prev;
      if (tier.rewardType === 'credits') {
        return {
          ...prev,
          credits: prev.credits + tier.amount,
          eventClaimedLevels: [...prev.eventClaimedLevels, level],
        };
      }
      const list = prev.unlockedSkins[tier.weaponId] ?? ['default'];
      const nextList = list.includes(tier.skinId) ? list : [...list, tier.skinId];
      return {
        ...prev,
        unlockedSkins: { ...prev.unlockedSkins, [tier.weaponId]: nextList },
        equippedSkins: { ...prev.equippedSkins, [tier.weaponId]: tier.skinId },
        eventClaimedLevels: [...prev.eventClaimedLevels, level],
      };
    });
  };

  const handleCaseOpened = (drop: CaseDrop) => {
    setProfile((prev) => {
      if (prev.credits < CASE_COST) return prev;
      const list = prev.unlockedSkins[drop.weaponId] ?? ['default'];
      const nextList = list.includes(drop.skinId) ? list : [...list, drop.skinId];
      // Duplicate skin grants partial credit refund
      const refund = list.includes(drop.skinId) ? 200 : 0;
      return {
        ...prev,
        credits: prev.credits - CASE_COST + refund,
        unlockedSkins: { ...prev.unlockedSkins, [drop.weaponId]: nextList },
        equippedSkins: { ...prev.equippedSkins, [drop.weaponId]: drop.skinId },
      };
    });
  };

  const handleResumeToggle = () => {
    const next = !pausedRef.current;
    pausedRef.current = next;
    gameEngineRef.current?.setPaused(next);
    setScreen(next ? 'paused' : 'playing');
  };

  const handleRestartMatch = () => {
    pausedRef.current = false;
    setBuyMenuOpen(false);
    setHud(null);
    if (gameEngineRef.current) {
      gameEngineRef.current.dispose();
      gameEngineRef.current = null;
    }
    setScreen('playing');
    setMatchSession((n) => n + 1);
  };

  const handleExitToLobby = () => {
    pausedRef.current = false;
    setBuyMenuOpen(false);
    setHud(null);
    if (gameEngineRef.current) {
      gameEngineRef.current.dispose();
      gameEngineRef.current = null;
    }
    const mp = activeMpSessionRef.current;
    if (mp) {
      if (mp.isHost) {
        void closeRoomAsHost(mp.room.roomId, mp.room.roomCode);
      } else {
        void leaveRoomAsMember(mp.room.roomId, mp.localUid);
      }
      activeMpSessionRef.current = null;
      setActiveMpSession(null);
    }
    setScreen('title');
  };

  return (
    <div
      className="relative w-full h-full overflow-hidden bg-[#0B0E14] game-touch-none"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Dedicated isolated WebGL canvas container (never torn down by HUD updates) */}
      <div
        ref={canvasMountRef}
        data-testid="webgl-canvas-mount"
        className="absolute inset-0 w-full h-full"
      />

      {/* Lobby Meta-Game UI */}
      {screen === 'title' && (
        <LobbyScreen
          tab={lobbyTab}
          onTabChange={setLobbyTab}
          mode={mode}
          onModeChange={setMode}
          mapId={mapId}
          onMapChange={setMapId}
          difficulty={difficulty}
          onDifficultyChange={setDifficulty}
          preferredTeam={preferredTeam}
          onTeamChange={setPreferredTeam}
          profile={profile}
          settings={settings}
          onSettingsChange={setSettings}
          onStartMatch={handleStartMatch}
          onLaunchMultiplayerMatch={handleLaunchMultiplayerMatch}
          showcaseWeapon={showcaseWeapon}
          onShowcaseWeaponChange={setShowcaseWeapon}
          onInspectSpin={() => lobbyEngineRef.current?.triggerInspectSpin()}
          onBuyOrEquipSkin={handleBuyOrEquipSkin}
          onClaimMission={handleClaimMission}
          onClaimEventTier={handleClaimEventTier}
          onCaseOpened={handleCaseOpened}
          isFullscreen={isFullscreen}
          onToggleFullscreen={toggleFullscreen}
        />
      )}

      {/* Active Tactical Match HUD */}
      {screen !== 'title' && hud && (
        <MatchHUD
          hud={hud}
          engineRef={gameEngineRef}
          settings={settings}
          onSettingsChange={setSettings}
          buyMenuOpen={buyMenuOpen}
          onToggleBuyMenu={() => setBuyMenuOpen((v) => !v)}
          onResume={handleResumeToggle}
          onRestartMatch={handleRestartMatch}
          onExitToLobby={handleExitToLobby}
          isFullscreen={isFullscreen}
          onToggleFullscreen={toggleFullscreen}
        />
      )}

      {/* Portrait Mobile Orientation Prompt (encourages Landscape like a real FPS!) */}
      <div
        className="portrait-rotate-hint fixed inset-0 z-[100] flex-col items-center justify-center p-6 text-center gap-4"
        style={{ background: 'rgba(11, 14, 20, 0.96)' }}
      >
        <div className="w-16 h-16 border-2 border-[#F5B700] flex items-center justify-center rotate-90">
          <Smartphone className="w-8 h-8 text-[#F5B700]" />
        </div>
        <h2 className="font-display text-3xl font-extrabold text-white tracking-wider uppercase">
          Putar ke Mode Landscape
        </h2>
        <p className="text-sm text-slate-300 max-w-xs">
          COUNTER PROTOCOL 2 dioptimalkan untuk layar miring (Landscape) dan mode Fullscreen.
        </p>
        <button
          type="button"
          onClick={toggleFullscreen}
          className="px-6 py-2.5 bg-[#F5B700] text-[#0B0E14] font-display text-lg font-extrabold uppercase tracking-wider cursor-pointer"
        >
          Masuk Fullscreen Landscape
        </button>
      </div>
    </div>
  );
}

function screenOrientation(): { lock?: (o: string) => Promise<void> } | null {
  if (typeof window !== 'undefined' && 'orientation' in window.screen) {
    return window.screen.orientation as unknown as { lock?: (o: string) => Promise<void> };
  }
  return null;
}
