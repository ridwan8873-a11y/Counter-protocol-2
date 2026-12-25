import React from 'react';
import { X } from 'lucide-react';
import { BUY_ITEMS } from '../game/data';
import type { HudSnapshot, WeaponId } from '../game/types';

interface BuyMenuProps {
  hud: HudSnapshot;
  onBuy: (id: WeaponId | 'kevlar_helmet' | 'defuse_kit') => void;
  onClose: () => void;
}

const CATEGORIES: { id: 'pistols' | 'smgs' | 'rifles' | 'gear' | 'utilities'; label: string }[] = [
  { id: 'pistols', label: 'Pistols' },
  { id: 'smgs', label: 'SMGs / Heavy' },
  { id: 'rifles', label: 'Rifles' },
  { id: 'gear', label: 'Gear' },
  { id: 'utilities', label: 'Utilities' },
];

export const BuyMenu: React.FC<BuyMenuProps> = ({ hud, onBuy, onClose }) => {
  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-3 sm:p-6 pointer-events-auto"
      style={{ background: 'rgba(11, 14, 20, 0.80)' }}
    >
      <div className="w-full max-w-5xl max-h-[92vh] flex flex-col border border-[#F5B700]/40 bg-[#121722] p-3 sm:p-4">
        <div className="flex items-center justify-between pb-2.5 mb-3 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-4">
            <h2 className="font-display text-2xl font-extrabold text-white tracking-wider uppercase leading-none">
              BUY MENU
            </h2>
            <span className="font-mono-tech text-lg font-bold text-[#F5B700]">
              ${hud.money.toLocaleString()}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Buy Menu"
            className="w-8 h-8 flex items-center justify-center border border-white/15 hover:border-[#F5B700] text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 sm:gap-2.5 overflow-y-auto cp2-scroll">
          {CATEGORIES.map((cat) => {
            const items = BUY_ITEMS.filter(
              (i) => i.category === cat.id && (i.team === 'both' || i.team === hud.playerTeam)
            );
            return (
              <div key={cat.id} className="flex flex-col gap-1.5 sm:gap-2 min-w-0">
                <div className="text-[10px] font-mono-tech text-[#F5B700] uppercase tracking-wider">
                  {cat.label}
                </div>
                {items.map((item) => {
                  const canAfford = hud.money >= item.cost;
                  const owned =
                    (item.id === 'defuse_kit' && hud.hasDefuseKit) ||
                    (item.id === 'kevlar_helmet' && hud.armor >= 100 && hud.hasHelmet) ||
                    hud.slots.primary === item.id ||
                    hud.slots.secondary === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={!canAfford || owned}
                      onClick={() => onBuy(item.id)}
                      className={`p-2 sm:p-2.5 border text-left transition-colors cursor-pointer disabled:opacity-45 ${
                        owned
                          ? 'border-emerald-500/40 bg-emerald-950/30'
                          : canAfford
                            ? 'border-white/12 bg-[#0B0E14] hover:border-[#F5B700]'
                            : 'border-white/5 bg-[#0B0E14]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5 flex-wrap">
                        <span className="text-xs sm:text-[13px] font-bold text-white leading-tight">
                          {item.label}
                        </span>
                        <span className="text-[11px] font-mono-tech text-[#F5B700] shrink-0">
                          {owned ? 'OWNED' : `$${item.cost}`}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5 leading-tight">
                        {item.sublabel}
                      </div>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
