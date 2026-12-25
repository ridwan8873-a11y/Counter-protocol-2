import React, { useRef, useState } from 'react';
import { Crosshair, Eye, RotateCw } from 'lucide-react';
import { WEAPONS } from '../game/data';
import type { GameEngine } from '../game/GameEngine';
import type { HudSnapshot } from '../game/types';

interface TouchControlsProps {
  engineRef: React.RefObject<GameEngine | null>;
  hud: HudSnapshot;
  opacity: number;
  buttonScale: number;
  leftFireButton: boolean;
}

function safeSetCapture(el: Element, pointerId: number): void {
  try {
    el.setPointerCapture?.(pointerId);
  } catch {
    // Ignore invalid/inactive pointer IDs during rapid multi-touch or cancellation
  }
}

function safeReleaseCapture(el: Element, pointerId: number): void {
  try {
    if (el.hasPointerCapture?.(pointerId)) {
      el.releasePointerCapture?.(pointerId);
    }
  } catch {
    // Ignore if Chromium already released capture
  }
}

export const TouchControls: React.FC<TouchControlsProps> = ({
  engineRef,
  hud,
  opacity,
  buttonScale,
  leftFireButton,
}) => {
  const joyPointerId = useRef<number | null>(null);
  const joyOrigin = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const [joyKnob, setJoyKnob] = useState<{ active: boolean; x: number; y: number; ox: number; oy: number }>({
    active: false,
    x: 0,
    y: 0,
    ox: 0,
    oy: 0,
  });

  const aimPointerId = useRef<number | null>(null);
  const aimLast = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const firePointerId = useRef<number | null>(null);
  const fireLast = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  // Dynamic left thumb joystick (Pointer Events with guarded capture)
  const onJoyDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyPointerId.current !== null) return;
    e.stopPropagation();
    safeSetCapture(e.currentTarget, e.pointerId);
    joyPointerId.current = e.pointerId;
    joyOrigin.current = { x: e.clientX, y: e.clientY };
    setJoyKnob({ active: true, x: 0, y: 0, ox: e.clientX, oy: e.clientY });
  };
  const onJoyMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== joyPointerId.current) return;
    e.stopPropagation();
    const maxR = 44;
    const dx = e.clientX - joyOrigin.current.x;
    const dy = e.clientY - joyOrigin.current.y;
    const len = Math.hypot(dx, dy);
    const clamped = Math.min(maxR, len);
    const nx = len > 0.01 ? (dx / len) * clamped : 0;
    const ny = len > 0.01 ? (dy / len) * clamped : 0;
    setJoyKnob((prev) => ({ ...prev, x: nx, y: ny }));
    engineRef.current?.setJoystick(nx / maxR, ny / maxR);
  };
  const onJoyUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== joyPointerId.current) return;
    safeReleaseCapture(e.currentTarget, e.pointerId);
    joyPointerId.current = null;
    setJoyKnob({ active: false, x: 0, y: 0, ox: 0, oy: 0 });
    engineRef.current?.setJoystick(0, 0);
  };

  // Right side: Drag-to-Aim zone (works simultaneously with firing)
  const onAimDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (aimPointerId.current !== null) return;
    e.stopPropagation();
    safeSetCapture(e.currentTarget, e.pointerId);
    aimPointerId.current = e.pointerId;
    aimLast.current = { x: e.clientX, y: e.clientY };
  };
  const onAimMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== aimPointerId.current) return;
    e.stopPropagation();
    const dx = e.clientX - aimLast.current.x;
    const dy = e.clientY - aimLast.current.y;
    aimLast.current = { x: e.clientX, y: e.clientY };
    engineRef.current?.addLookDelta(dx, dy);
  };
  const onAimUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== aimPointerId.current) return;
    safeReleaseCapture(e.currentTarget, e.pointerId);
    aimPointerId.current = null;
  };

  // Fire button supporting simultaneous drag-to-aim while holding fire
  const onFireDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    safeSetCapture(e.currentTarget, e.pointerId);
    firePointerId.current = e.pointerId;
    fireLast.current = { x: e.clientX, y: e.clientY };
    engineRef.current?.setFireHeld(true);
  };
  const onFireMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerId !== firePointerId.current) return;
    e.stopPropagation();
    const dx = e.clientX - fireLast.current.x;
    const dy = e.clientY - fireLast.current.y;
    fireLast.current = { x: e.clientX, y: e.clientY };
    engineRef.current?.addLookDelta(dx, dy);
  };
  const onFireUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerId !== firePointerId.current) return;
    safeReleaseCapture(e.currentTarget, e.pointerId);
    firePointerId.current = null;
    engineRef.current?.setFireHeld(false);
  };

  const activeWeaponDef = WEAPONS[hud.activeWeapon];
  const canScope = activeWeaponDef?.canScope;
  const isLowAmmo = activeWeaponDef && activeWeaponDef.magSize > 1 && hud.ammoInMag <= Math.ceil(activeWeaponDef.magSize * 0.25);
  // Clamp scale so buttons never collide with status bars on compact phone heights
  const safeScale = Math.max(0.8, Math.min(1.25, buttonScale));

  return (
    <div
      className="fixed inset-0 z-10 pointer-events-none game-touch-none"
      style={{ opacity, touchAction: 'none' }}
    >
      {/* Left zone: Dynamic Virtual Joystick (strictly above HP bar and below SCORE/minimap) */}
      <div
        className="absolute left-0 top-[152px] bottom-[52px] w-[36%] pointer-events-auto"
        style={{ touchAction: 'none' }}
        onPointerDown={onJoyDown}
        onPointerMove={onJoyMove}
        onPointerUp={onJoyUp}
        onPointerCancel={onJoyUp}
      >
        {!joyKnob.active && (
          <div className="absolute left-5 bottom-1.5 w-[92px] h-[92px] rounded-full border-2 border-white/20 bg-black/25 flex items-center justify-center pointer-events-none">
            <div className="w-9 h-9 rounded-full bg-white/20 border border-white/30" />
          </div>
        )}
      </div>

      {/* Active dynamic joystick ring */}
      {joyKnob.active && (
        <div
          className="fixed w-[92px] h-[92px] rounded-full border-2 border-[#F5B700]/65 bg-black/30 -translate-x-1/2 -translate-y-1/2 pointer-events-none"
          style={{ left: joyKnob.ox, top: joyKnob.oy }}
        >
          <div
            className="w-9 h-9 rounded-full bg-[#F5B700]/80 border-2 border-white/80 absolute left-1/2 top-1/2"
            style={{ transform: `translate(calc(-50% + ${joyKnob.x}px), calc(-50% + ${joyKnob.y}px))` }}
          />
        </div>
      )}

      {/* Right zone: Drag-to-Aim surface */}
      <div
        className="absolute right-0 top-[46px] bottom-[52px] w-[64%] pointer-events-auto"
        style={{ touchAction: 'none' }}
        onPointerDown={onAimDown}
        onPointerMove={onAimMove}
        onPointerUp={onAimUp}
        onPointerCancel={onAimUp}
      />

      {/* Optional Left Claw Fire Button (sits cleanly to the right of the joystick, clear of SCORE & HP) */}
      {leftFireButton && (
        <button
          type="button"
          aria-label="Left Fire Weapon"
          style={{ touchAction: 'none', transform: `scale(${safeScale})`, transformOrigin: 'left bottom' }}
          onPointerDown={onFireDown}
          onPointerMove={onFireMove}
          onPointerUp={onFireUp}
          onPointerCancel={onFireUp}
          className="absolute left-[126px] bottom-[72px] w-14 h-14 rounded-full border-2 border-[#F5B700] bg-[#F5B700]/25 active:bg-[#F5B700]/55 text-white flex items-center justify-center pointer-events-auto select-none"
        >
          <Crosshair className="w-6 h-6 text-[#F5B700] pointer-events-none" />
        </button>
      )}

      {/* Right Thumb Action Cluster — strictly above the bottom-right Weapon/Ammo bar */}
      <div
        className="absolute right-3 bottom-[56px] flex flex-col items-end gap-2 pointer-events-none"
        style={{ transform: `scale(${safeScale})`, transformOrigin: 'right bottom' }}
      >
        {/* Secondary utility buttons row (top) */}
        <div className="flex items-center gap-2 pointer-events-auto">
          {canScope && (
            <button
              type="button"
              aria-label="Scope / ADS"
              style={{ touchAction: 'none' }}
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                engineRef.current?.cycleScope();
              }}
              className="w-10 h-10 rounded-full border border-[#F5B700]/65 bg-black/50 active:bg-[#F5B700]/30 text-[#F5B700] flex items-center justify-center select-none"
            >
              <Crosshair className="w-4 h-4 pointer-events-none" />
            </button>
          )}
          <button
            type="button"
            aria-label="Inspect Weapon"
            style={{ touchAction: 'none' }}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              engineRef.current?.triggerInspect();
            }}
            className="w-10 h-10 rounded-full border border-white/25 bg-black/45 active:bg-white/20 text-white flex items-center justify-center select-none"
          >
            <Eye className="w-4 h-4 pointer-events-none" />
          </button>
          <button
            type="button"
            aria-label="Reload"
            style={{ touchAction: 'none' }}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              engineRef.current?.startReload();
            }}
            className={`w-11 h-11 rounded-full border active:bg-white/20 flex items-center justify-center select-none ${
              hud.reloading
                ? 'border-[#F5B700] bg-[#F5B700]/20 text-[#F5B700]'
                : isLowAmmo
                  ? 'border-amber-400/80 bg-black/55 text-amber-300'
                  : 'border-white/25 bg-black/45 text-white'
            }`}
          >
            <RotateCw className={`w-4 h-4 pointer-events-none ${hud.reloading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Primary thumb row: JMP · CRCH · FIRE */}
        <div className="flex items-end gap-2 pointer-events-auto">
          <button
            type="button"
            aria-label="Jump"
            style={{ touchAction: 'none' }}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              engineRef.current?.jump();
            }}
            className="w-11 h-11 rounded-full border border-white/25 bg-black/45 active:bg-white/25 text-white text-[10px] font-bold uppercase flex items-center justify-center select-none"
          >
            JMP
          </button>
          <button
            type="button"
            aria-label="Crouch"
            style={{ touchAction: 'none' }}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              engineRef.current?.toggleCrouch();
            }}
            className={`w-11 h-11 rounded-full border text-[10px] font-bold uppercase flex items-center justify-center select-none ${
              hud.crouching
                ? 'bg-[#F5B700] border-white text-[#0B0E14]'
                : 'bg-black/45 border-white/25 active:bg-white/25 text-white'
            }`}
          >
            CRCH
          </button>
          <button
            type="button"
            aria-label="Fire Weapon"
            style={{ touchAction: 'none' }}
            onPointerDown={onFireDown}
            onPointerMove={onFireMove}
            onPointerUp={onFireUp}
            onPointerCancel={onFireUp}
            className="w-[74px] h-[74px] rounded-full border-2 border-[#F5B700] bg-[#F5B700]/25 active:bg-[#F5B700]/55 text-white flex items-center justify-center select-none"
          >
            <Crosshair className="w-7 h-7 text-[#F5B700] pointer-events-none" />
          </button>
        </div>
      </div>

      {/* Contextual PLANT / DEFUSE hold button — centered above bottom weapon strip */}
      {(hud.canPlant || hud.canDefuse) && (
        <button
          type="button"
          style={{ touchAction: 'none' }}
          onPointerDown={(e) => {
            e.stopPropagation();
            safeSetCapture(e.currentTarget, e.pointerId);
            engineRef.current?.setInteractHeld(true);
          }}
          onPointerUp={() => engineRef.current?.setInteractHeld(false)}
          onPointerCancel={() => engineRef.current?.setInteractHeld(false)}
          className="absolute bottom-[56px] left-1/2 -translate-x-1/2 px-5 h-11 bg-[#F5B700] text-[#0B0E14] font-display text-base font-extrabold tracking-wider uppercase pointer-events-auto"
        >
          {hud.canPlant ? 'TAHAN: PLANT C4' : 'TAHAN: DEFUSE C4'}
        </button>
      )}

      {/* Bottom-Center single-row Weapon Slot Strip (sits between HP box & Ammo box with zero overlap) */}
      <div className="absolute left-1/2 -translate-x-1/2 bottom-2 flex items-center gap-1 pointer-events-auto max-w-[48vw] overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {hud.slots.primary && (
          <button
            type="button"
            style={{ touchAction: 'none' }}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              engineRef.current?.switchSlot(1);
            }}
            className={`px-2 py-1 text-[10px] font-bold border whitespace-nowrap select-none ${
              hud.activeSlot === 1 ? 'bg-[#F5B700] text-[#0B0E14] border-[#F5B700]' : 'bg-[#0B0E14]/85 text-white border-white/20'
            }`}
          >
            1·{WEAPONS[hud.slots.primary].shortName}
          </button>
        )}
        {hud.slots.secondary && (
          <button
            type="button"
            style={{ touchAction: 'none' }}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              engineRef.current?.switchSlot(2);
            }}
            className={`px-2 py-1 text-[10px] font-bold border whitespace-nowrap select-none ${
              hud.activeSlot === 2 ? 'bg-[#F5B700] text-[#0B0E14] border-[#F5B700]' : 'bg-[#0B0E14]/85 text-white border-white/20'
            }`}
          >
            2·{WEAPONS[hud.slots.secondary].shortName}
          </button>
        )}
        <button
          type="button"
          style={{ touchAction: 'none' }}
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            engineRef.current?.switchSlot(3);
          }}
          className={`px-2 py-1 text-[10px] font-bold border whitespace-nowrap select-none ${
            hud.activeSlot === 3 ? 'bg-[#F5B700] text-[#0B0E14] border-[#F5B700]' : 'bg-[#0B0E14]/85 text-white border-white/20'
          }`}
        >
          3·KNF
        </button>
        {hud.slots.bomb && (
          <button
            type="button"
            style={{ touchAction: 'none' }}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              engineRef.current?.switchSlot(4);
            }}
            className={`px-2 py-1 text-[10px] font-bold border whitespace-nowrap select-none ${
              hud.activeSlot === 4 ? 'bg-rose-500 text-white border-rose-400' : 'bg-[#0B0E14]/85 text-rose-300 border-rose-500/40'
            }`}
          >
            4·C4
          </button>
        )}
        {hud.slots.utilities.map((uId, idx) => (
          <button
            key={`${uId}-${idx}`}
            type="button"
            style={{ touchAction: 'none' }}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              engineRef.current?.selectUtility(idx);
            }}
            className={`px-1.5 py-1 text-[10px] font-bold border whitespace-nowrap select-none ${
              hud.activeSlot === 5 && hud.activeUtilityIndex === idx
                ? 'bg-sky-400 text-[#0B0E14] border-sky-300'
                : 'bg-[#0B0E14]/85 text-sky-300 border-sky-400/40'
            }`}
          >
            {WEAPONS[uId].shortName}
          </button>
        ))}
        {(hud.nearbyDrop || (hud.activeSlot === 1 && hud.slots.primary)) && (
          <button
            type="button"
            style={{ touchAction: 'none' }}
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              engineRef.current?.dropOrPickupWeapon();
            }}
            className={`px-2 py-1 text-[10px] font-bold border uppercase whitespace-nowrap select-none ${
              hud.nearbyDrop
                ? 'bg-emerald-500 text-[#0B0E14] border-emerald-300'
                : 'bg-[#0B0E14]/85 text-slate-300 border-white/20'
            }`}
          >
            {hud.nearbyDrop ? `AMBIL ${WEAPONS[hud.nearbyDrop.weaponId].shortName}` : 'DROP'}
          </button>
        )}
      </div>
    </div>
  );
};
