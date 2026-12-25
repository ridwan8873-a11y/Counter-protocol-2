import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Compass, DollarSign, Flame, Skull, Wind } from 'lucide-react';
import type { GameEngine } from '../game/GameEngine';
import type { HudSnapshot } from '../game/types';

interface DevPanelProps {
  engineRef: React.RefObject<GameEngine | null>;
  hud: HudSnapshot;
}

export const DevPanel: React.FC<DevPanelProps> = ({ engineRef, hud }) => {
  const [open, setOpen] = useState(false);
  const teleports = engineRef.current?.getTeleports() ?? [];

  return (
    <div className="fixed top-14 right-3 z-30 flex flex-col items-end pointer-events-auto">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="px-3 py-1 bg-[#F5B700] text-[#0B0E14] font-display text-sm font-extrabold tracking-widest uppercase flex items-center gap-1 cursor-pointer"
      >
        DEV
        {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
      </button>

      {open && (
        <div
          className="mt-1.5 w-60 border border-[#F5B700]/40 p-3 flex flex-col gap-2 text-xs"
          style={{ background: 'rgba(11, 14, 20, 0.94)' }}
        >
          <div className="flex justify-between font-mono-tech text-[11px] text-slate-300 border-b border-white/10 pb-1.5">
            <span>FPS: <strong className="text-[#F5B700]">{hud.fps}</strong></span>
            <span>Draws: <strong className="text-white">{hud.drawCalls}</strong></span>
          </div>

          <button
            type="button"
            onClick={() => engineRef.current?.toggleNoclip()}
            className={`w-full py-1.5 px-2.5 border text-left font-semibold flex items-center gap-2 cursor-pointer ${
              hud.noclip
                ? 'bg-[#F5B700] text-[#0B0E14] border-[#F5B700]'
                : 'bg-[#121722] text-slate-200 border-white/15 hover:border-[#F5B700]'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            {hud.noclip ? 'Spectator Noclip: ON' : 'Spectator / Free Noclip'}
          </button>

          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-mono-tech text-slate-400 uppercase">Teleport</span>
            <div className="grid grid-cols-2 gap-1">
              {teleports.map((tp) => (
                <button
                  key={tp.id}
                  type="button"
                  onClick={() => engineRef.current?.teleportTo(tp.id)}
                  className="py-1 px-2 bg-[#121722] border border-white/10 hover:border-[#F5B700] text-slate-200 text-[11px] cursor-pointer truncate"
                >
                  {tp.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1 pt-1 border-t border-white/10">
            <button
              type="button"
              onClick={() => engineRef.current?.giveMaxMoney()}
              className="py-1.5 px-2 bg-[#121722] border border-white/15 hover:border-[#F5B700] text-[#F5B700] font-semibold flex items-center justify-center gap-1 cursor-pointer"
            >
              <DollarSign className="w-3 h-3" />
              $16000
            </button>
            <button
              type="button"
              onClick={() => engineRef.current?.killAllBotsAndEndRound()}
              className="py-1.5 px-2 bg-[#121722] border border-rose-500/40 hover:bg-rose-500/20 text-rose-300 font-semibold flex items-center justify-center gap-1 cursor-pointer"
            >
              <Skull className="w-3 h-3" />
              End Rd
            </button>
            <button
              type="button"
              onClick={() => engineRef.current?.spawnTestSmoke()}
              className="py-1.5 px-2 bg-[#121722] border border-white/15 hover:border-sky-400 text-sky-300 font-semibold flex items-center justify-center gap-1 cursor-pointer"
            >
              <Wind className="w-3 h-3" />
              Smoke
            </button>
            <button
              type="button"
              onClick={() => engineRef.current?.spawnTestFlash()}
              className="py-1.5 px-2 bg-[#121722] border border-white/15 hover:border-amber-300 text-amber-200 font-semibold flex items-center justify-center gap-1 cursor-pointer"
            >
              <Flame className="w-3 h-3" />
              Flash
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
