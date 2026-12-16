import React, { useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Flame,
} from 'lucide-react';
import { WeaponType } from '../game/types';

interface TouchControlsProps {
  weapon: WeaponType | null;
  ammo: number;
  onInputChange: (throttle: number, steer: number, fire: boolean) => void;
}

export const TouchControls: React.FC<TouchControlsProps> = ({
  weapon,
  ammo,
  onInputChange,
}) => {
  const activeRef = useRef({
    left: new Set<number>(),
    right: new Set<number>(),
    gas: new Set<number>(),
    rev: new Set<number>(),
    fire: new Set<number>(),
  });

  const [pressed, setPressed] = useState({
    left: false,
    right: false,
    gas: false,
    rev: false,
    fire: false,
  });

  const syncAndEmit = () => {
    const a = activeRef.current;
    const leftOn = a.left.size > 0;
    const rightOn = a.right.size > 0;
    const gasOn = a.gas.size > 0;
    const revOn = a.rev.size > 0;
    const fireOn = a.fire.size > 0;

    setPressed({
      left: leftOn,
      right: rightOn,
      gas: gasOn,
      rev: revOn,
      fire: fireOn,
    });

    const steer = (leftOn ? 1 : 0) - (rightOn ? 1 : 0);
    const throttle = (gasOn ? 1 : 0) - (revOn ? 1 : 0);
    onInputChange(throttle, steer, fireOn);
  };

  const makeHandlers = (key: keyof typeof activeRef.current) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore if pointer capture unsupported
      }
      activeRef.current[key].add(e.pointerId);
      syncAndEmit();
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      activeRef.current[key].delete(e.pointerId);
      syncAndEmit();
    },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
      activeRef.current[key].delete(e.pointerId);
      syncAndEmit();
    },
    onLostPointerCapture: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (activeRef.current[key].has(e.pointerId)) {
        activeRef.current[key].delete(e.pointerId);
        syncAndEmit();
      }
    },
  });

  const fireStyle = weapon
    ? 'border-amber-300 bg-gradient-to-b from-orange-500 to-rose-600 text-white shadow-[0_0_24px_rgba(249,115,22,0.65)]'
    : 'border-white/25 bg-slate-900/85 text-slate-300';

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex items-end justify-between px-4 pb-5 sm:px-8 sm:pb-7">
      {/* Bottom-Left: Side-by-Side Arcade Steering Buttons (LEFT ◀ & RIGHT ▶) */}
      <div className="pointer-events-auto flex items-center gap-3">
        <button
          type="button"
          {...makeHandlers('left')}
          aria-label="Steer Left"
          className={`flex h-20 w-20 sm:h-22 sm:w-22 touch-none flex-col items-center justify-center rounded-2xl border-2 shadow-xl transition-transform ${
            pressed.left
              ? 'scale-95 border-cyan-300 bg-cyan-500/90 text-slate-950'
              : 'border-white/25 bg-slate-950/82 text-white'
          }`}
        >
          <ChevronLeft className="h-9 w-9 stroke-[2.75]" />
          <span className="font-display text-[11px] font-extrabold tracking-wider">
            LEFT
          </span>
        </button>

        <button
          type="button"
          {...makeHandlers('right')}
          aria-label="Steer Right"
          className={`flex h-20 w-20 sm:h-22 sm:w-22 touch-none flex-col items-center justify-center rounded-2xl border-2 shadow-xl transition-transform ${
            pressed.right
              ? 'scale-95 border-cyan-300 bg-cyan-500/90 text-slate-950'
              : 'border-white/25 bg-slate-950/82 text-white'
          }`}
        >
          <ChevronRight className="h-9 w-9 stroke-[2.75]" />
          <span className="font-display text-[11px] font-extrabold tracking-wider">
            RIGHT
          </span>
        </button>
      </div>

      {/* Bottom-Right: Glowing FIRE (🔥) above GAS (▲) & REV (▼) Pedals */}
      <div className="pointer-events-auto flex flex-col items-end gap-3">
        <button
          type="button"
          {...makeHandlers('fire')}
          aria-label="Fire Weapon"
          className={`flex h-20 w-36 sm:w-40 touch-none items-center justify-center gap-2 rounded-2xl border-2 transition-transform ${fireStyle} ${
            pressed.fire ? 'scale-95' : 'scale-100'
          }`}
        >
          <Flame className="h-7 w-7 fill-current" />
          <div className="text-left">
            <div className="font-display text-base font-extrabold leading-none tracking-wide">
              FIRE
            </div>
            <div className="mt-0.5 font-mono-num text-[11px] font-bold opacity-95">
              {weapon ? (ammo > 1 ? `${ammo} SHOTS` : 'READY') : 'NO ITEM'}
            </div>
          </div>
        </button>

        <div className="flex items-center gap-3">
          <button
            type="button"
            {...makeHandlers('rev')}
            aria-label="Brake or Reverse"
            className={`flex h-20 w-18 sm:h-22 sm:w-20 touch-none flex-col items-center justify-center rounded-2xl border-2 shadow-xl transition-transform ${
              pressed.rev
                ? 'scale-95 border-rose-300 bg-rose-500/90 text-white'
                : 'border-white/25 bg-slate-950/82 text-rose-200'
            }`}
          >
            <ChevronDown className="h-8 w-8 stroke-[2.75]" />
            <span className="font-display text-[11px] font-extrabold tracking-wider">
              REV
            </span>
          </button>

          <button
            type="button"
            {...makeHandlers('gas')}
            aria-label="Accelerate"
            className={`flex h-20 w-22 sm:h-22 sm:w-24 touch-none flex-col items-center justify-center rounded-2xl border-2 shadow-xl transition-transform ${
              pressed.gas
                ? 'scale-95 border-emerald-300 bg-emerald-500/95 text-slate-950'
                : 'border-emerald-400/50 bg-emerald-950/88 text-emerald-200'
            }`}
          >
            <ChevronUp className="h-9 w-9 stroke-[2.75]" />
            <span className="font-display text-xs font-extrabold tracking-wider">
              GAS
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
