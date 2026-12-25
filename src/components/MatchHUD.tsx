import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Maximize, Minimize, Pause, Shield, ShoppingCart } from 'lucide-react';
import { WEAPONS } from '../game/data';
import { formatClock, getNextRank, getRankForRating } from '../game/rules';
import { soundManager } from '../game/SoundPackManager';
import type { GameEngine } from '../game/GameEngine';
import type { GameSettings, HudSnapshot } from '../game/types';
import { BuyMenu } from './BuyMenu';
import { DevPanel } from './DevPanel';
import { TouchControls } from './TouchControls';

interface MatchHUDProps {
  hud: HudSnapshot;
  engineRef: React.RefObject<GameEngine | null>;
  settings: GameSettings;
  onSettingsChange: (s: GameSettings) => void;
  buyMenuOpen: boolean;
  onToggleBuyMenu: () => void;
  onResume: () => void;
  onRestartMatch: () => void;
  onExitToLobby: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
}

export const MatchHUD: React.FC<MatchHUDProps> = ({
  hud,
  engineRef,
  settings,
  onSettingsChange,
  buyMenuOpen,
  onToggleBuyMenu,
  onResume,
  onRestartMatch,
  onExitToLobby,
  isFullscreen,
  onToggleFullscreen,
}) => {
  const hudOpacity = settings.hudOpacity;
  const showTouchControls = settings.showTouchControls;
  const [hideHud, setHideHud] = useState(false);
  const [showScoreboard, setShowScoreboard] = useState(false);
  const [eloAnimValue, setEloAnimValue] = useState<number | null>(null);
  const [rankRevealReady, setRankRevealReady] = useState(false);
  const rankSoundPlayedRef = useRef(false);
  const radarRef = useRef<HTMLCanvasElement | null>(null);

  // Animate ELO bar count-up and rank-up reveal when match ends
  const matchOverStats = hud.screen === 'gameover' ? hud.matchStats : null;
  useEffect(() => {
    if (!matchOverStats) {
      setEloAnimValue(null);
      setRankRevealReady(false);
      rankSoundPlayedRef.current = false;
      return;
    }
    const startVal = matchOverStats.ratingBefore;
    const endVal = matchOverStats.ratingAfter;
    setEloAnimValue(startVal);
    setRankRevealReady(false);

    let raf = 0;
    const startTime = performance.now() + 260;
    const duration = 1150;
    const step = (now: number) => {
      const t = Math.max(0, Math.min(1, (now - startTime) / duration));
      const eased = 1 - Math.pow(1 - t, 3);
      setEloAnimValue(Math.round(startVal + (endVal - startVal) * eased));
      if (t < 1) {
        raf = requestAnimationFrame(step);
      } else {
        setRankRevealReady(true);
        if (matchOverStats.rankTransition === 'up' && !rankSoundPlayedRef.current) {
          rankSoundPlayedRef.current = true;
          soundManager.play('rank_up', 0.9);
        }
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [matchOverStats]);

  const isTouchDevice =
    typeof window !== 'undefined' &&
    (window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window);
  const renderTouch =
    showTouchControls === 'always' || (showTouchControls === 'auto' && isTouchDevice);

  // Tab scoreboard listener
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Tab') {
        e.preventDefault();
        setShowScoreboard(true);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Tab') setShowScoreboard(false);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  // Draw tactical minimap radar onto canvas
  useEffect(() => {
    const canvas = radarRef.current;
    if (!canvas || hideHud) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = canvas.width;
    const half = size / 2;
    const bounds = hud.radarBounds ?? 46;
    const scale = (size / 2 - 6) / bounds;

    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = 'rgba(11, 14, 20, 0.88)';
    ctx.fillRect(0, 0, size, size);

    // Subtle map lane boxes (3-lane grid reference)
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.lineWidth = 1;
    ctx.strokeRect(4, 4, size - 8, size - 8);

    // Optional blueprint-accurate walkable floor silhouettes (DE_SANDSTORM)
    if (hud.radarFloors && hud.radarFloors.length > 0) {
      for (const f of hud.radarFloors) {
        const minX = Math.min(f.x1, f.x2);
        const maxX = Math.max(f.x1, f.x2);
        const minZ = Math.min(f.z1, f.z2);
        const maxZ = Math.max(f.z1, f.z2);
        ctx.fillStyle =
          f.tone === 'spawnT'
            ? 'rgba(217, 130, 54, 0.72)'
            : f.tone === 'spawnCT'
              ? 'rgba(56, 138, 196, 0.68)'
              : f.tone === 'slate'
                ? 'rgba(130, 145, 160, 0.68)'
                : f.tone === 'tunnel'
                  ? 'rgba(128, 114, 92, 0.72)'
                  : f.tone === 'limestone'
                    ? 'rgba(196, 180, 146, 0.78)'
                    : 'rgba(186, 158, 116, 0.78)';
        ctx.fillRect(
          half + minX * scale,
          half + minZ * scale,
          Math.max(1, (maxX - minX) * scale),
          Math.max(1, (maxZ - minZ) * scale)
        );
      }
    }

    if (hud.radarPolys && hud.radarPolys.length > 0) {
      for (const p of hud.radarPolys) {
        if (p.points.length < 3) continue;
        ctx.fillStyle =
          p.tone === 'wall'
            ? 'rgba(30, 38, 48, 0.94)'
            : p.tone === 'slate'
              ? 'rgba(130, 145, 160, 0.68)'
              : p.tone === 'tunnel'
                ? 'rgba(128, 114, 92, 0.72)'
                : p.tone === 'limestone'
                  ? 'rgba(196, 180, 146, 0.78)'
                  : 'rgba(186, 158, 116, 0.78)';
        ctx.beginPath();
        p.points.forEach(([px, pz], idx) => {
          const cx = half + px * scale;
          const cy = half + pz * scale;
          if (idx === 0) ctx.moveTo(cx, cy);
          else ctx.lineTo(cx, cy);
        });
        ctx.closePath();
        ctx.fill();
      }
    }

    // Map walls from live geometry
    for (const w of hud.radarWalls) {
      ctx.fillStyle = w.penetrable
        ? 'rgba(180, 130, 70, 0.85)'
        : hud.radarFloors
          ? 'rgba(226, 232, 240, 0.45)'
          : 'rgba(148, 163, 184, 0.34)';
      ctx.fillRect(
        half + (w.x - w.w / 2) * scale,
        half + (w.z - w.d / 2) * scale,
        Math.max(1.2, w.w * scale),
        Math.max(1.2, w.d * scale)
      );
    }

    // Site A & B markers + dashed yellow bomb zone boundaries
    const siteA = hud.radarSiteA ?? { x: 28, z: -18 };
    const siteB = hud.radarSiteB ?? { x: -28, z: -18 };
    const boxHalf = Math.max(4, 5.2 * scale);
    ctx.save();
    ctx.strokeStyle = 'rgba(245, 183, 0, 0.9)';
    ctx.lineWidth = 1.25;
    ctx.setLineDash([2, 2]);
    ctx.strokeRect(half + siteA.x * scale - boxHalf, half + siteA.z * scale - boxHalf, boxHalf * 2, boxHalf * 2);
    ctx.strokeRect(half + siteB.x * scale - boxHalf, half + siteB.z * scale - boxHalf, boxHalf * 2, boxHalf * 2);
    ctx.restore();

    ctx.fillStyle = '#F5B700';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('A', half + siteA.x * scale, half + siteA.z * scale);
    ctx.fillText('B', half + siteB.x * scale, half + siteB.z * scale);

    // Active smokes
    for (const s of hud.radarSmokes) {
      ctx.fillStyle = 'rgba(203, 213, 225, 0.55)';
      ctx.beginPath();
      ctx.arc(half + s.x * scale, half + s.z * scale, s.radius * scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // Planted C4
    if (hud.bombPos) {
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(half + hud.bombPos.x * scale - 3, half + hud.bombPos.z * scale - 3, 6, 6);
    }

    // Teammates & spotted enemies
    for (const a of hud.radarActors) {
      if (!a.alive) continue;
      if (a.team !== hud.playerTeam && !a.spotted) continue;
      const rx = half + a.x * scale;
      const ry = half + a.z * scale;
      if (a.isPlayer) {
        ctx.save();
        ctx.translate(rx, ry);
        ctx.rotate(-a.yaw);
        ctx.fillStyle = '#F5B700';
        ctx.beginPath();
        ctx.moveTo(0, -5);
        ctx.lineTo(4, 4);
        ctx.lineTo(-4, 4);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      } else {
        ctx.fillStyle = a.team === hud.playerTeam ? '#38bdf8' : '#ef4444';
        ctx.beginPath();
        ctx.arc(rx, ry, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }, [
    hud.radarActors,
    hud.radarSmokes,
    hud.radarWalls,
    hud.radarFloors,
    hud.radarPolys,
    hud.radarBounds,
    hud.radarSiteA,
    hud.radarSiteB,
    hud.bombPos,
    hud.playerTeam,
    hideHud,
  ]);

  const ch = settings.crosshair ?? {
    color: '#F5B700',
    size: 10,
    gap: 5,
    thickness: 2,
    dot: true,
    dynamic: true,
  };
  const dynGap = ch.dynamic
    ? Math.max(ch.gap, Math.min(28, ch.gap + Math.max(0, hud.spreadPx - 5)))
    : ch.gap;
  const timerStr = hud.bombPlanted ? `${Math.ceil(hud.bombTimer)}s` : formatClock(hud.roundTimer);
  const timerColor = hud.bombPlanted ? 'text-rose-400' : hud.phase === 'freeze' ? 'text-[#F5B700]' : 'text-white';
  const activeDef = WEAPONS[hud.activeWeapon];
  const isLowAmmo = activeDef.magSize > 1 && hud.ammoInMag <= Math.ceil(activeDef.magSize * 0.25);
  const isLowHp = hud.hp <= 30;
  const aliveCT = hud.radarActors.filter((a) => a.team === 'CT' && a.alive).length;
  const aliveT = hud.radarActors.filter((a) => a.team === 'T' && a.alive).length;

  return (
    <div className="fixed inset-0 z-20 pointer-events-none">
      {/* Screen-Space Flashbang Whiteout */}
      {hud.flashAlpha > 0.01 && (
        <div
          className="fixed inset-0 bg-white pointer-events-none z-30"
          style={{ opacity: Math.min(1, hud.flashAlpha) }}
        />
      )}

      {/* Damage Vignette */}
      {hud.damageFlash > 0.02 && (
        <div
          className="fixed inset-0 pointer-events-none z-10"
          style={{
            boxShadow: `inset 0 0 110px rgba(220, 38, 38, ${hud.damageFlash})`,
          }}
        />
      )}

      {/* Subtle Kill Confirmation Edge Vignette */}
      {(hud.killFlash ?? 0) > 0.02 && (
        <div
          className="fixed inset-0 pointer-events-none z-10"
          style={{
            boxShadow: `inset 0 0 85px rgba(245, 183, 0, ${(hud.killFlash ?? 0) * 0.65})`,
          }}
        />
      )}

      {/* AWP Dual-Zoom Scope Overlay */}
      {hud.scopeLevel > 0 && hud.playerAlive && (
        <div className="fixed inset-0 z-10 pointer-events-none flex items-center justify-center">
          <div
            className="w-full h-full relative"
            style={{
              background:
                'radial-gradient(circle, transparent 36%, rgba(5, 7, 11, 0.98) 38%)',
            }}
          >
            <div className="absolute left-0 right-0 top-1/2 h-px bg-black/90" />
            <div className="absolute top-0 bottom-0 left-1/2 w-px bg-black/90" />
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full bg-rose-500" />
            <div className="absolute bottom-24 left-1/2 -translate-x-1/2 font-mono-tech text-xs text-[#F5B700]">
              {hud.scopeLevel === 2 ? 'ZOOM 2X' : 'ZOOM 1X'}
            </div>
          </div>
        </div>
      )}

      {/* Customizable Dynamic Center Crosshair + Hitmarker */}
      {hud.playerAlive && hud.scopeLevel === 0 && !buyMenuOpen && hud.screen === 'playing' && (
        <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none z-20">
          <div className="relative flex items-center justify-center">
            {ch.dot && (
              <div
                className="rounded-full"
                style={{
                  width: `${ch.thickness + 1}px`,
                  height: `${ch.thickness + 1}px`,
                  backgroundColor: ch.color,
                }}
              />
            )}
            <div
              className="absolute left-1/2 -translate-x-1/2"
              style={{
                bottom: `${dynGap}px`,
                width: `${ch.thickness}px`,
                height: `${ch.size}px`,
                backgroundColor: ch.color,
              }}
            />
            <div
              className="absolute left-1/2 -translate-x-1/2"
              style={{
                top: `${dynGap}px`,
                width: `${ch.thickness}px`,
                height: `${ch.size}px`,
                backgroundColor: ch.color,
              }}
            />
            <div
              className="absolute top-1/2 -translate-y-1/2"
              style={{
                right: `${dynGap}px`,
                height: `${ch.thickness}px`,
                width: `${ch.size}px`,
                backgroundColor: ch.color,
              }}
            />
            <div
              className="absolute top-1/2 -translate-y-1/2"
              style={{
                left: `${dynGap}px`,
                height: `${ch.thickness}px`,
                width: `${ch.size}px`,
                backgroundColor: ch.color,
              }}
            />
            {hud.hitMarker === 'body' && (
              <svg
                width="26"
                height="26"
                viewBox="0 0 26 26"
                className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
              >
                <path
                  d="M4 4L9.5 9.5M22 4L16.5 9.5M4 22L9.5 16.5M22 22L16.5 16.5"
                  stroke="#FFFFFF"
                  strokeWidth="2.2"
                  strokeLinecap="square"
                />
              </svg>
            )}
            {hud.hitMarker === 'head' && (
              <svg
                width="32"
                height="32"
                viewBox="0 0 32 32"
                className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
              >
                <path
                  d="M4 4L11 11M28 4L21 11M4 28L11 21M28 28L21 21"
                  stroke="#F5B700"
                  strokeWidth="2.8"
                  strokeLinecap="square"
                />
                <path
                  d="M16 1L16 5M16 27L16 31M1 16L5 16M27 16L31 16"
                  stroke="#FDE68A"
                  strokeWidth="1.8"
                  strokeLinecap="square"
                />
              </svg>
            )}
            {hud.hitMarker === 'kill' && (
              <svg
                width="36"
                height="36"
                viewBox="0 0 36 36"
                className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
              >
                <path
                  d="M4 4L12.5 12.5M32 4L23.5 12.5M4 32L12.5 23.5M32 32L23.5 23.5"
                  stroke="#EF4444"
                  strokeWidth="3.2"
                  strokeLinecap="square"
                />
                <path
                  d="M7 7L11 11M29 7L25 11M7 29L11 25M29 29L25 25"
                  stroke="#F5B700"
                  strokeWidth="1.4"
                  strokeLinecap="square"
                />
              </svg>
            )}
            {hud.reloading && (
              <div className="absolute top-[22px] left-1/2 -translate-x-1/2 w-12 h-[3px] bg-[#0B0E14]/85 border border-white/20 overflow-hidden">
                <div
                  className="h-full bg-[#F5B700]"
                  style={{ width: `${Math.min(100, Math.max(0, hud.reloadProgress * 100))}%` }}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Damage Direction Indicator Arcs */}
      {!hideHud && hud.damageIndicators.length > 0 && (
        <div className="fixed inset-0 flex items-center justify-center pointer-events-none">
          <svg width="220" height="220" viewBox="-110 -110 220 220">
            {hud.damageIndicators.map((ind) => (
              <g
                key={ind.id}
                transform={`rotate(${(ind.angleRad * 180) / Math.PI})`}
                opacity={Math.max(0, Math.min(1, ind.alpha))}
              >
                <path
                  d="M -32 -78 A 84 84 0 0 1 32 -78"
                  fill="none"
                  stroke="#EF4444"
                  strokeWidth="7"
                  strokeLinecap="round"
                />
              </g>
            ))}
          </svg>
        </div>
      )}

      {/* Always-available Hide HUD & Fullscreen buttons top-right */}
      <div className="fixed top-2 right-3 z-30 flex items-center gap-1.5 pointer-events-auto">
        {hud.inBuyZone && hud.screen === 'playing' && (
          <button
            type="button"
            onClick={onToggleBuyMenu}
            className="h-8 px-2.5 bg-[#F5B700] text-[#0B0E14] font-display font-extrabold text-sm tracking-wider uppercase flex items-center gap-1 cursor-pointer"
          >
            <ShoppingCart className="w-3.5 h-3.5" />
            BUY
          </button>
        )}
        <button
          type="button"
          onClick={() => setHideHud((v) => !v)}
          aria-label={hideHud ? 'Show HUD' : 'Hide HUD'}
          className="w-8 h-8 border border-white/20 bg-[#0B0E14]/80 text-slate-200 hover:border-[#F5B700] flex items-center justify-center cursor-pointer"
        >
          {hideHud ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={onToggleFullscreen}
          aria-label="Toggle Fullscreen"
          className="w-8 h-8 border border-white/20 bg-[#0B0E14]/80 text-slate-200 hover:border-[#F5B700] flex items-center justify-center cursor-pointer"
        >
          {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={() => engineRef.current && onResume()}
          aria-label="Pause"
          className="w-8 h-8 border border-white/20 bg-[#0B0E14]/80 text-slate-200 hover:border-[#F5B700] flex items-center justify-center cursor-pointer"
        >
          <Pause className="w-4 h-4" />
        </button>
      </div>

      {/* Collapsible gold DEV button (hidden by default; toggleable in Settings/Pause) */}
      {!hideHud && settings.showDevTools && <DevPanel engineRef={engineRef} hud={hud} />}

      {!hideHud && (
        <div style={{ opacity: hudOpacity }}>
          {/* Top-Left Radar Minimap (compact for short landscape phones) */}
          <div className="fixed top-2 left-2 border border-white/20 p-0.5 bg-[#0B0E14]/70">
            <canvas ref={radarRef} width={88} height={88} className="block" />
            <div className="text-[8px] font-mono-tech text-[#F5B700] text-center uppercase tracking-wider bg-[#0B0E14]/90 py-0.5 leading-none">
              {hud.mapId === 'de_sandstorm' ? 'DE_SANDSTORM' : 'DE_FRACTURE'}
            </div>
          </div>

          {/* Touch Scoreboard button cleanly parked under minimap (alive or spectating) */}
          {renderTouch && hud.screen === 'playing' && !buyMenuOpen && (
            <button
              type="button"
              aria-label="Scoreboard"
              onClick={() => setShowScoreboard((v) => !v)}
              className="fixed left-2 top-[118px] px-2.5 py-1 border border-white/25 bg-[#0B0E14]/75 text-white text-[10px] font-bold uppercase pointer-events-auto cursor-pointer"
            >
              SCORE
            </button>
          )}

          {/* Top-Center Score, Alive Counts & Timer Cluster */}
          <div className="fixed top-2 left-1/2 -translate-x-1/2 flex flex-col items-center gap-0.5">
            <div className="flex items-center border border-white/15 bg-[#0B0E14]/88">
              <div className="px-2.5 py-1 bg-[#1e3a5f]/70 font-display text-xl font-extrabold text-sky-300 tabular-nums leading-none">
                {hud.scoreCT}
              </div>
              <div className="px-3 py-1 text-center min-w-[74px]">
                <div className={`font-mono-tech text-sm font-bold leading-none ${timerColor}`}>
                  {timerStr}
                </div>
                <div className="text-[9px] font-mono-tech text-slate-400 uppercase mt-0.5 leading-none">
                  {hud.bombPlanted ? `C4 · ${hud.bombSite}` : hud.phase === 'freeze' ? 'BUY TIME' : `RD ${hud.roundNumber}`}
                </div>
              </div>
              <div className="px-2.5 py-1 bg-[#5e471a]/70 font-display text-xl font-extrabold text-[#F5B700] tabular-nums leading-none">
                {hud.scoreT}
              </div>
            </div>
            {hud.mode === 'competitive' && (
              <div className="flex items-center gap-3 px-2 py-0.5 bg-[#0B0E14]/80 border border-white/10 text-[9px] font-mono-tech leading-none">
                <span className="text-sky-300 tabular-nums">{aliveCT} ALIVE</span>
                <span className="text-white/20">|</span>
                <span className="text-[#F5B700] tabular-nums">{aliveT} ALIVE</span>
              </div>
            )}
            {(hud.mode === 'tdm' || hud.mode === 'ffa') && (
              <div className="px-2 py-0.5 bg-[#0B0E14]/80 border border-white/10 text-[9px] font-mono-tech text-slate-300 uppercase leading-none">
                {hud.mode === 'ffa' ? 'FREE FOR ALL · TOP 25' : 'TEAM DEATHMATCH · FIRST TO 30'}
              </div>
            )}
            {hud.networkStatus?.enabled && (
              <div className="flex items-center gap-2 px-2 py-0.5 bg-[#0B0E14]/88 border border-white/15 text-[9px] font-mono-tech leading-none">
                <span className="text-slate-300 tabular-nums">PING {hud.networkStatus.pingMs}ms</span>
                <span className="text-white/20">·</span>
                <span
                  className={
                    hud.networkStatus.connectionMode === 'relay'
                      ? 'text-amber-300 font-bold'
                      : hud.networkStatus.connectionMode === 'p2p' || hud.networkStatus.connectionMode === 'host'
                        ? 'text-emerald-400 font-bold'
                        : hud.networkStatus.connectionMode === 'disconnected'
                          ? 'text-rose-400 font-bold'
                          : 'text-sky-300'
                  }
                >
                  {hud.networkStatus.connectionMode === 'relay'
                    ? 'TURN RELAY'
                    : hud.networkStatus.connectionMode.toUpperCase()}
                </span>
                <span className="text-white/20">·</span>
                <span className="text-slate-400 tabular-nums">LOSS {hud.networkStatus.packetLossPct}%</span>
                <span className="text-white/20">·</span>
                <span className="text-[#F5B700] tabular-nums">{hud.networkStatus.tickRate}Hz</span>
              </div>
            )}
          </div>

          {/* Kill Feed (Top-Right right beneath buttons, shifts lower only when DEV panel is enabled) */}
          <div
            className={`fixed right-2 flex flex-col items-end gap-1 max-w-[240px] ${
              settings.showDevTools ? 'top-[86px]' : 'top-[46px]'
            }`}
          >
            {hud.killFeed.map((kf) => {
              const isOwnKill = kf.killerName === 'YOU';
              return (
                <div
                  key={kf.id}
                  className={`px-2 py-0.5 text-[10px] font-mono-tech border flex items-center gap-1.5 ${
                    isOwnKill
                      ? 'bg-[#1a1509]/92 border-[#F5B700]/75'
                      : 'bg-[#0B0E14]/85 border-white/10'
                  }`}
                >
                  <span className={kf.killerTeam === 'CT' ? 'text-sky-300' : 'text-[#F5B700]'}>
                    {kf.killerName}
                  </span>
                  <span className={`text-[9px] ${kf.headshot ? 'text-[#F5B700]' : 'text-slate-400'}`}>
                    [{WEAPONS[kf.weaponId].shortName}{kf.wallbang ? ' WB' : ''}{kf.headshot ? ' HS' : ''}]
                  </span>
                  <span className={kf.victimTeam === 'CT' ? 'text-sky-300' : 'text-[#F5B700]'}>
                    {kf.victimName}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Contextual Plant / Defuse prompt (desktop non-touch hint or live progress bar) */}
          {(hud.canPlant || hud.canDefuse) && hud.playerAlive && (!renderTouch || hud.plantDefuseProgress > 0) && (
            <div className="fixed bottom-[106px] left-1/2 -translate-x-1/2 px-3.5 py-1.5 bg-[#0B0E14]/90 border border-[#F5B700] text-center">
              <div className="font-display text-xs font-bold text-[#F5B700] tracking-wider uppercase">
                {hud.interactLabel}
              </div>
              {hud.plantDefuseProgress > 0 && (
                <div className="mt-1 w-36 h-1.5 bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-[#F5B700]"
                    style={{ width: `${Math.min(100, hud.plantDefuseProgress * 100)}%` }}
                  />
                </div>
              )}
            </div>
          )}

          {hud.nearbyDrop && hud.playerAlive && !hud.canPlant && !hud.canDefuse && !renderTouch && (
            <button
              type="button"
              onClick={() => engineRef.current?.dropOrPickupWeapon()}
              className="fixed bottom-[62px] left-1/2 -translate-x-1/2 px-4 py-1.5 bg-[#0B0E14]/90 border border-emerald-400 text-emerald-300 font-mono-tech text-xs font-bold uppercase pointer-events-auto cursor-pointer"
            >
              [G] AMBIL {hud.nearbyDrop.label}
            </button>
          )}

          {/* Radio Callout Subtitle — cleanly top-center under score bar so it never collides with joystick/HP */}
          {hud.radioCallout && !hud.roundBanner && (
            <div className="fixed top-[50px] left-1/2 -translate-x-1/2 max-w-[58vw] truncate px-3 py-1 bg-[#0B0E14]/82 border-l-2 border-[#F5B700] text-[10px] font-mono-tech text-slate-100">
              <span className={hud.radioCallout.team === 'CT' ? 'text-sky-300 font-bold' : 'text-[#F5B700] font-bold'}>
                RADIO:{' '}
              </span>
              {hud.radioCallout.text}
            </div>
          )}

          {/* Death-Cam Banner (1.2s killer cam before spectate) */}
          {hud.deathCamActive && !hud.playerAlive && (
            <div className="fixed bottom-3 left-1/2 -translate-x-1/2 px-4 py-1.5 bg-[#0B0E14]/92 border border-rose-500/70 text-[11px] font-mono-tech text-rose-300 uppercase tracking-wider whitespace-nowrap">
              KILLER CAM · ELIMINATED
            </div>
          )}

          {/* Spectating Teammate Banner (Competitive 5v5 when dead — clean bottom-center with no combat buttons!) */}
          {!hud.deathCamActive && hud.spectatingName && !hud.playerAlive && (
            <div className="fixed bottom-3 left-1/2 -translate-x-1/2 px-4 py-1.5 bg-[#0B0E14]/92 border border-sky-400/60 flex items-center gap-2.5 pointer-events-auto whitespace-nowrap">
              <div className="text-[11px] font-mono-tech text-sky-300 uppercase">
                SPECTATING: <span className="text-white font-bold">{hud.spectatingName}</span>
              </div>
              <button
                type="button"
                onClick={() => engineRef.current?.cycleSpectateTarget()}
                className="px-2.5 py-0.5 bg-sky-500/20 border border-sky-400 text-[10px] font-bold text-white uppercase cursor-pointer"
              >
                Ganti
              </button>
            </div>
          )}

          {/* In-Match Highlight Banner (First Blood, Multi-Kill, Ace, Clutch) */}
          {hud.roundHighlight && !hud.roundBanner && (
            <div
              key={hud.roundHighlight.id}
              className="fixed top-[54px] left-1/2 -translate-x-1/2 px-5 py-1.5 bg-[#0B0E14]/90 border-l-4 border-r-4 text-center"
              style={{ borderColor: hud.roundHighlight.color }}
            >
              <div
                className="font-display text-2xl font-extrabold tracking-widest uppercase leading-none"
                style={{ color: hud.roundHighlight.color }}
              >
                {hud.roundHighlight.title}
              </div>
              <div className="text-[10px] font-mono-tech text-slate-200 tracking-wider uppercase mt-0.5">
                {hud.roundHighlight.subtitle}
              </div>
            </div>
          )}

          {/* Round Banner */}
          {hud.roundBanner && (
            <div className="fixed top-[52px] left-1/2 -translate-x-1/2 px-5 py-1.5 bg-[#0B0E14]/90 border-t-2 border-b-2 text-center" style={{ borderColor: hud.roundBanner.color }}>
              <div className="font-display text-2xl font-extrabold tracking-widest uppercase leading-none" style={{ color: hud.roundBanner.color }}>
                {hud.roundBanner.title}
              </div>
              <div className="text-[10px] font-mono-tech text-slate-200 tracking-wider uppercase mt-0.5">
                {hud.roundBanner.subtitle}
              </div>
            </div>
          )}

          {/* Bottom-Left: Compact Health, Armor & Money */}
          <div className={`fixed bottom-2 left-2 flex items-center gap-2 px-2.5 py-1.5 bg-[#0B0E14]/88 border h-[38px] ${
            isLowHp ? 'border-rose-500/75' : 'border-white/15'
          }`}>
            <div className="flex items-baseline gap-0.5">
              <span className={`font-display text-2xl font-extrabold tabular-nums leading-none ${isLowHp ? 'text-rose-400' : 'text-white'}`}>
                {hud.hp}
              </span>
              <span className="text-[9px] font-mono-tech text-slate-400">HP</span>
            </div>
            <div className="h-5 w-px bg-white/15" />
            <div className="flex items-center gap-0.5">
              <Shield className="w-3.5 h-3.5 text-sky-400" />
              <span className="font-display text-xl font-bold text-slate-200 tabular-nums leading-none">
                {hud.armor}
              </span>
            </div>
            <div className="h-5 w-px bg-white/15" />
            <span className="font-mono-tech text-sm font-bold text-[#F5B700]">
              ${hud.money}
            </span>
          </div>

          {/* Bottom-Right: Compact Weapon Name, Reload Progress & Ammo */}
          <div className={`fixed bottom-2 right-2 flex items-center gap-2 px-2.5 py-1.5 bg-[#0B0E14]/88 border h-[38px] overflow-hidden ${
            hud.reloading ? 'border-[#F5B700]/75' : isLowAmmo ? 'border-amber-400/70' : 'border-white/15'
          }`}>
            {hud.reloading && (
              <div
                className="absolute left-0 bottom-0 h-[2px] bg-[#F5B700]"
                style={{ width: `${Math.min(100, Math.max(0, hud.reloadProgress * 100))}%` }}
              />
            )}
            <div className="text-right">
              <div className="font-display text-xs font-bold text-[#F5B700] uppercase leading-none">
                {activeDef.shortName}
              </div>
              <div className={`text-[9px] font-mono-tech leading-none mt-0.5 ${hud.reloading ? 'text-[#F5B700]' : 'text-slate-400'}`}>
                {hud.reloading
                  ? `RLD ${Math.round(hud.reloadProgress * 100)}%`
                  : `${activeDef.automatic ? 'AUTO' : 'SEMI'}${hud.crouching ? ' · C' : ''}`}
              </div>
            </div>
            {activeDef.magSize > 1 && (
              <div className="flex items-baseline gap-0.5 border-l border-white/15 pl-2">
                <span className={`font-display text-2xl font-extrabold tabular-nums leading-none ${
                  hud.ammoInMag === 0 ? 'text-rose-400' : isLowAmmo ? 'text-amber-400' : 'text-white'
                }`}>
                  {hud.ammoInMag}
                </span>
                <span className="font-mono-tech text-xs text-slate-400">
                  /{hud.reserveAmmo}
                </span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Touch Controls (Android Landscape — hidden while dead/spectating!) */}
      {renderTouch && !hideHud && hud.screen === 'playing' && !buyMenuOpen && hud.playerAlive && (
        <TouchControls
          engineRef={engineRef}
          hud={hud}
          opacity={hudOpacity}
          buttonScale={settings.buttonScale}
          leftFireButton={settings.leftFireButton}
        />
      )}

      {/* Buy Menu Modal */}
      {buyMenuOpen && hud.screen === 'playing' && (
        <BuyMenu
          hud={hud}
          onBuy={(id) => engineRef.current?.buyItem(id)}
          onClose={onToggleBuyMenu}
        />
      )}

      {/* Scoreboard Overlay (Hold Tab) */}
      {showScoreboard && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center p-4 pointer-events-none"
          style={{ background: 'rgba(11, 14, 20, 0.78)' }}
        >
          <div className="w-full max-w-2xl border border-white/15 bg-[#121722] p-4">
            <div className="flex justify-between items-center mb-3 pb-2 border-b border-white/10">
              <span className="font-display text-xl font-bold text-white uppercase">
                {hud.mapId} · {hud.mode.toUpperCase()}
                {hud.networkStatus?.enabled ? ` · ROOM ${hud.networkStatus.roomCode}` : ''}
              </span>
              <span className="font-mono-tech text-sm text-[#F5B700]">
                {hud.mode === 'ffa' ? 'FREE FOR ALL' : `CT ${hud.scoreCT} : ${hud.scoreT} T`}
              </span>
            </div>
            {hud.mode === 'ffa' ? (
              <div className="flex flex-col gap-1 text-xs font-mono-tech">
                {[...hud.scoreboard]
                  .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)
                  .map((r, idx) => (
                    <div
                      key={r.id}
                      className={`flex items-center justify-between px-2.5 py-1.5 border ${
                        r.isPlayer ? 'border-[#F5B700] bg-[#F5B700]/10 text-white' : 'border-white/5 bg-[#0B0E14] text-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-slate-500 w-5">#{idx + 1}</span>
                        <span className="truncate">{r.name}</span>
                        {r.isBot ? (
                          <span className="px-1 py-0.5 bg-slate-800 text-[9px] text-slate-400 border border-white/10">BOT</span>
                        ) : (
                          <span className="px-1 py-0.5 bg-emerald-950/60 text-[9px] text-emerald-300 border border-emerald-500/30">
                            LIVE {r.pingMs !== undefined ? `${r.pingMs}ms` : ''}
                          </span>
                        )}
                      </div>
                      <span className="tabular-nums">{r.kills}/{r.deaths}</span>
                    </div>
                  ))}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-4 text-xs font-mono-tech">
                {(['CT', 'T'] as const).map((tm) => (
                  <div key={tm}>
                    <div className={`font-bold mb-1.5 ${tm === 'CT' ? 'text-sky-300' : 'text-[#F5B700]'}`}>
                      {tm === 'CT' ? 'COUNTER-TERRORISTS' : 'TERRORISTS'}
                    </div>
                    <div className="flex flex-col gap-1">
                      {hud.scoreboard
                        .filter((r) => r.team === tm)
                        .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)
                        .map((r) => (
                          <div
                            key={r.id}
                            className={`flex items-center justify-between gap-2 px-2 py-1 border ${
                              r.isPlayer ? 'border-[#F5B700] bg-[#F5B700]/10 text-white' : 'border-white/5 bg-[#0B0E14] text-slate-300'
                            }`}
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="truncate">{r.name} {!r.alive ? '(DEAD)' : ''}</span>
                              {r.isBot ? (
                                <span className="px-1 bg-slate-800 text-[8px] text-slate-400">BOT</span>
                              ) : (
                                <span className="px-1 bg-emerald-950/60 text-[8px] text-emerald-300">
                                  {r.pingMs !== undefined ? `${r.pingMs}ms` : 'LIVE'}
                                </span>
                              )}
                            </div>
                            <span className="tabular-nums shrink-0">{r.kills}/{r.deaths}</span>
                          </div>
                        ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Pause Modal */}
      {hud.screen === 'paused' && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-auto"
          style={{ background: 'rgba(11, 14, 20, 0.85)' }}
        >
          <div className="w-full max-w-md border border-[#F5B700]/40 bg-[#121722] p-5 max-h-[90vh] overflow-y-auto cp2-scroll">
            <h2 className="font-display text-3xl font-extrabold text-white tracking-wider uppercase text-center">
              PAUSED
            </h2>
            <div className="text-[11px] text-slate-400 mt-1 mb-4 text-center">
              WASD · Mouse/Drag · B Buy · R Reload · G Drop/Pickup · F Inspect · Tab Skor
            </div>

            {/* Live In-Match Settings */}
            <div className="flex flex-col gap-3 mb-5 p-3 bg-[#0B0E14] border border-white/10 text-xs text-slate-300">
              <label className="flex flex-col gap-1">
                <div className="flex justify-between">
                  <span>Sensitivitas Aim</span>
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
              <label className="flex flex-col gap-1">
                <div className="flex justify-between">
                  <span>Volume</span>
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
              <label className="flex flex-col gap-1">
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
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onSettingsChange({ ...settings, leftFireButton: !settings.leftFireButton })}
                  className={`py-1.5 border text-[11px] font-bold uppercase cursor-pointer ${
                    settings.leftFireButton ? 'border-[#F5B700] bg-[#F5B700]/15 text-[#F5B700]' : 'border-white/10 text-slate-400'
                  }`}
                >
                  Fire Kiri: {settings.leftFireButton ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => onSettingsChange({ ...settings, aimAssist: !settings.aimAssist })}
                  className={`py-1.5 border text-[11px] font-bold uppercase cursor-pointer ${
                    settings.aimAssist ? 'border-[#F5B700] bg-[#F5B700]/15 text-[#F5B700]' : 'border-white/10 text-slate-400'
                  }`}
                >
                  Aim Assist: {settings.aimAssist ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => onSettingsChange({ ...settings, gyroEnabled: !settings.gyroEnabled })}
                  className={`py-1.5 border text-[11px] font-bold uppercase cursor-pointer ${
                    settings.gyroEnabled ? 'border-[#F5B700] bg-[#F5B700]/15 text-[#F5B700]' : 'border-white/10 text-slate-400'
                  }`}
                >
                  Gyro: {settings.gyroEnabled ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => onSettingsChange({ ...settings, showDevTools: !settings.showDevTools })}
                  className={`py-1.5 border text-[11px] font-bold uppercase cursor-pointer ${
                    settings.showDevTools ? 'border-[#F5B700] bg-[#F5B700]/15 text-[#F5B700]' : 'border-white/10 text-slate-400'
                  }`}
                >
                  DEV: {settings.showDevTools ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={onResume}
                className="py-3 bg-[#F5B700] text-[#0B0E14] font-display text-lg font-extrabold uppercase tracking-wider cursor-pointer"
              >
                Lanjutkan Match
              </button>
              {!hud.networkStatus?.enabled && (
                <button
                  type="button"
                  onClick={onRestartMatch}
                  className="py-2 bg-[#0B0E14] border border-white/15 text-slate-200 hover:border-[#F5B700] font-display text-base font-bold uppercase tracking-wider cursor-pointer"
                >
                  Restart Match
                </button>
              )}
              <button
                type="button"
                onClick={onExitToLobby}
                className="py-2 bg-[#0B0E14] border border-white/15 text-slate-300 hover:border-rose-400 font-display text-base font-bold uppercase tracking-wider cursor-pointer"
              >
                {hud.networkStatus?.enabled ? 'Keluar Room / Lobby' : 'Kembali ke Lobby'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Match Over Modal with Animated ELO Rank-Up Progress, MVP & Scoreboard */}
      {hud.screen === 'gameover' && hud.matchStats && (() => {
        const stats = hud.matchStats;
        const displayedElo = eloAnimValue ?? stats.ratingAfter;
        const displayedRank = getRankForRating(displayedElo);
        const nextRankDef = getNextRank(displayedElo);
        const floor = displayedRank.minRating;
        const ceil = nextRankDef ? nextRankDef.minRating : floor + 300;
        const pct = Math.max(0, Math.min(100, ((displayedElo - floor) / Math.max(1, ceil - floor)) * 100));
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-auto"
            style={{ background: 'rgba(11, 14, 20, 0.92)' }}
          >
            <div className="w-full max-w-2xl border border-[#F5B700] bg-[#121722] p-5 text-center max-h-[92vh] overflow-y-auto cp2-scroll">
              <div className="text-xs font-mono-tech text-[#F5B700] uppercase">
                Match Finished · MVP: {stats.mvpName}
              </div>
              <h2 className="font-display text-4xl font-extrabold text-white tracking-wider uppercase mt-0.5">
                {stats.result === 'WIN' ? 'VICTORY' : stats.result === 'LOSS' ? 'DEFEAT' : 'DRAW'}
              </h2>
              <div className="font-mono-tech text-xl text-slate-200 mt-0.5">
                CT {hud.scoreCT} : {hud.scoreT} T
              </div>

              {/* Animated ELO Rank Progress & Promotion Card */}
              <div
                className="my-3 p-3.5 bg-[#0B0E14] border transition-colors duration-500 flex flex-col gap-2.5"
                style={{
                  borderColor:
                    rankRevealReady && stats.rankTransition === 'up'
                      ? '#F5B700'
                      : rankRevealReady && stats.rankTransition === 'down'
                        ? '#FB7185'
                        : 'rgba(255,255,255,0.12)',
                }}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 text-left">
                    <div
                      className={`w-12 h-12 border-2 flex items-center justify-center transition-transform duration-500 ${
                        rankRevealReady && stats.rankTransition === 'up' ? 'scale-110' : 'scale-100'
                      }`}
                      style={{
                        borderColor: displayedRank.color,
                        background:
                          rankRevealReady && stats.rankTransition === 'up'
                            ? 'rgba(245, 183, 0, 0.14)'
                            : 'rgba(18, 23, 34, 0.9)',
                      }}
                    >
                      <svg viewBox="0 0 28 32" className="w-7 h-8" aria-hidden="true">
                        <path d="M14 2L25 6V16C25 22.5 20.3 27.6 14 30C7.7 27.6 3 22.5 3 16V6L14 2Z" fill="#182130" stroke={displayedRank.color} strokeWidth="2" />
                        <path d="M8 13L14 17L20 13M8 18L14 22L20 18" stroke={displayedRank.color} strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </div>
                    <div>
                      <div className="text-[10px] font-mono-tech text-slate-400 uppercase">
                        Skill Rating
                      </div>
                      <div
                        className="font-display text-2xl font-extrabold uppercase leading-none"
                        style={{ color: displayedRank.color }}
                      >
                        {displayedRank.name}
                      </div>
                      <div className="text-[11px] font-mono-tech text-slate-300 mt-0.5 tabular-nums">
                        {displayedElo} ELO{' '}
                        <span className={stats.ratingDelta >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                          ({stats.ratingDelta >= 0 ? `+${stats.ratingDelta}` : stats.ratingDelta})
                        </span>
                      </div>
                    </div>
                  </div>

                  {rankRevealReady && stats.rankTransition === 'up' && (
                    <div className="px-3 py-1 bg-[#F5B700] text-[#0B0E14] font-display text-lg font-extrabold tracking-widest uppercase">
                      RANK UP!
                    </div>
                  )}
                  {rankRevealReady && stats.rankTransition === 'down' && (
                    <div className="px-3 py-1 border border-rose-400 text-rose-400 font-display text-sm font-bold tracking-wider uppercase">
                      RANK DEMOTED
                    </div>
                  )}
                  {stats.rankTransition === 'same' && nextRankDef && (
                    <div className="text-right font-mono-tech text-[10px] text-slate-400 uppercase">
                      <div>Next: {nextRankDef.name}</div>
                      <div className="text-[#F5B700] tabular-nums">{Math.max(0, nextRankDef.minRating - displayedElo)} ELO</div>
                    </div>
                  )}
                </div>

                {/* Animated ELO Bar */}
                <div>
                  <div className="h-2.5 bg-[#121722] border border-white/10 overflow-hidden">
                    <div
                      className="h-full transition-all duration-150"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: stats.ratingDelta >= 0 ? '#F5B700' : '#FB7185',
                      }}
                    />
                  </div>
                  <div className="flex justify-between text-[9px] font-mono-tech text-slate-400 mt-1 tabular-nums">
                    <span>{floor}</span>
                    <span>{nextRankDef ? `${nextRankDef.name} (${ceil})` : 'MAX TIER'}</span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 mb-3 p-2.5 bg-[#0B0E14] border border-white/10">
                <div>
                  <div className="font-display text-2xl font-bold text-white tabular-nums">
                    {stats.kills}/{stats.deaths}
                  </div>
                  <div className="text-[10px] font-mono-tech text-slate-400">K / D</div>
                </div>
                <div>
                  <div className="font-display text-2xl font-bold text-[#F5B700] tabular-nums">
                    +{stats.creditsEarned}
                  </div>
                  <div className="text-[10px] font-mono-tech text-slate-400">CREDITS</div>
                </div>
                <div>
                  <div className="font-display text-2xl font-bold text-sky-300 tabular-nums">
                    {stats.mvpCount}
                  </div>
                  <div className="text-[10px] font-mono-tech text-slate-400">ROUND MVPs</div>
                </div>
              </div>

              {/* Final Scoreboard */}
              {hud.mode === 'ffa' ? (
                <div className="bg-[#0B0E14] border border-white/10 p-2 text-left text-[11px] font-mono-tech mb-4">
                  {[...hud.scoreboard]
                    .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)
                    .map((r) => (
                      <div
                        key={r.id}
                        className={`flex justify-between py-0.5 ${r.isPlayer ? 'text-[#F5B700] font-bold' : 'text-slate-300'}`}
                      >
                        <span className="truncate">
                          {r.name} {r.isBot ? '[BOT]' : '[LIVE]'}
                        </span>
                        <span className="tabular-nums">{r.kills}/{r.deaths}</span>
                      </div>
                    ))}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 text-left text-[11px] font-mono-tech mb-4">
                  {(['CT', 'T'] as const).map((tm) => (
                    <div key={tm} className="bg-[#0B0E14] border border-white/10 p-2">
                      <div className={`font-bold mb-1 ${tm === 'CT' ? 'text-sky-300' : 'text-[#F5B700]'}`}>
                        {tm === 'CT' ? 'CT TEAM' : 'T TEAM'}
                      </div>
                      {[...hud.scoreboard]
                        .filter((r) => r.team === tm)
                        .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)
                        .map((r) => (
                          <div
                            key={r.id}
                            className={`flex justify-between py-0.5 ${r.isPlayer ? 'text-[#F5B700] font-bold' : 'text-slate-300'}`}
                          >
                            <span className="truncate">
                              {r.name} {r.isBot ? '[BOT]' : ''}
                            </span>
                            <span className="tabular-nums">{r.kills}/{r.deaths}</span>
                          </div>
                        ))}
                    </div>
                  ))}
                </div>
              )}

              <div className={`grid gap-2.5 ${hud.networkStatus?.enabled ? 'grid-cols-1' : 'grid-cols-2'}`}>
                {!hud.networkStatus?.enabled && (
                  <button
                    type="button"
                    onClick={onRestartMatch}
                    className="py-3 bg-[#F5B700] text-[#0B0E14] font-display text-xl font-extrabold uppercase tracking-wider cursor-pointer"
                  >
                    Main Lagi
                  </button>
                )}
                <button
                  type="button"
                  onClick={onExitToLobby}
                  className="py-3 bg-[#0B0E14] border border-white/20 text-white hover:border-[#F5B700] font-display text-xl font-extrabold uppercase tracking-wider cursor-pointer"
                >
                  Kembali ke Lobby
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Host Disconnect Detection Modal (never claims unsupported host migration) */}
      {hud.networkStatus?.hostDisconnected && hud.screen !== 'gameover' && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 pointer-events-auto"
          style={{ background: 'rgba(11, 14, 20, 0.92)' }}
        >
          <div className="w-full max-w-md border border-rose-500 bg-[#121722] p-6 text-center flex flex-col gap-3">
            <div className="text-xs font-mono-tech text-rose-400 uppercase tracking-widest">
              KONEKSI MULTIPLAYER TERPUTUS
            </div>
            <h2 className="font-display text-3xl font-extrabold text-white uppercase">
              HOST TERPUTUS
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              {hud.networkStatus.hostDisconnectReason ||
                'Host pertandingan terputus atau menutup room. Pertandingan dihentikan dengan aman karena host migration belum diaktifkan.'}
            </p>
            <button
              type="button"
              onClick={onExitToLobby}
              className="mt-2 py-3 bg-[#F5B700] text-[#0B0E14] font-display text-xl font-extrabold uppercase tracking-wider cursor-pointer"
            >
              Kembali ke Lobby
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
