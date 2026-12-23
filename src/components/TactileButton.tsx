import React from 'react';
import { sound } from '../lib/audio';

interface TactileButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'brand' | 'amber' | 'rose' | 'blue' | 'slate' | 'white' | 'crimson' | 'emerald';
  size?: 'sm' | 'md' | 'lg';
  children: React.ReactNode;
}

export const TactileButton: React.FC<TactileButtonProps> = ({
  variant = 'brand',
  size = 'md',
  children,
  onClick,
  disabled,
  className = '',
  ...props
}) => {
  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!disabled) {
      sound.playPop();
      if (onClick) onClick(e);
    }
  };

  const variants = {
    brand: 'bg-blue-500 hover:bg-blue-600 text-white border border-blue-600 shadow-[0_3px_0_0_#1d4ed8] active:shadow-none active:translate-y-[3px]',
    amber: 'bg-amber-400 hover:bg-amber-500 text-amber-950 border border-amber-500 shadow-[0_3px_0_0_#d97706] active:shadow-none active:translate-y-[3px]',
    rose: 'bg-rose-500 hover:bg-rose-600 text-white border border-rose-600 shadow-[0_3px_0_0_#be123c] active:shadow-none active:translate-y-[3px]',
    crimson: 'bg-rose-500 hover:bg-rose-600 text-white border border-rose-600 shadow-[0_3px_0_0_#be123c] active:shadow-none active:translate-y-[3px]',
    emerald: 'bg-emerald-500 hover:bg-emerald-600 text-white border border-emerald-600 shadow-[0_3px_0_0_#047857] active:shadow-none active:translate-y-[3px]',
    blue: 'bg-sky-500 hover:bg-sky-600 text-white border border-sky-600 shadow-[0_3px_0_0_#0369a1] active:shadow-none active:translate-y-[3px]',
    slate: 'bg-slate-600 hover:bg-slate-700 text-white border border-slate-700 shadow-[0_3px_0_0_#334155] active:shadow-none active:translate-y-[3px]',
    white: 'bg-white hover:bg-blue-50/40 text-slate-700 border border-slate-200 shadow-[0_3px_0_0_#cbd5e1] active:shadow-none active:translate-y-[3px]',
  };

  const sizes = {
    sm: 'px-3.5 py-2 text-xs font-bold rounded-xl min-h-[36px]',
    md: 'px-5 py-2.5 text-sm font-bold rounded-2xl min-h-[42px]',
    lg: 'px-6 py-3.5 text-base font-extrabold rounded-2xl tracking-wide min-h-[48px]',
  };

  return (
    <button
      {...props}
      disabled={disabled}
      onClick={handleClick}
      className={`relative inline-flex items-center justify-center gap-2 cursor-pointer transition-[transform,box-shadow,background-color] duration-100 select-none disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none disabled:shadow-none ${variants[variant]} ${sizes[size]} ${className}`}
    >
      {children}
    </button>
  );
};
