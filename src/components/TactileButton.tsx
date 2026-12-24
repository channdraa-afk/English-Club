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

  // Strictly mapped to EC SMEGA logo colors (Blue, Sky Ribbon, Globe Green, Star Yellow, Flag Red, Ink)
  const variants = {
    brand: 'bg-blue-600 hover:bg-blue-700 text-white border border-blue-700 shadow-[0_3px_0_0_#1e3a8a] active:shadow-none active:translate-y-[3px]',
    amber: 'bg-yellow-400 hover:bg-yellow-300 text-[#262626] border border-yellow-500 shadow-[0_3px_0_0_#ca8a04] active:shadow-none active:translate-y-[3px]',
    rose: 'bg-red-600 hover:bg-red-700 text-white border border-red-700 shadow-[0_3px_0_0_#991b1b] active:shadow-none active:translate-y-[3px]',
    crimson: 'bg-red-600 hover:bg-red-700 text-white border border-red-700 shadow-[0_3px_0_0_#991b1b] active:shadow-none active:translate-y-[3px]',
    emerald: 'bg-green-600 hover:bg-green-700 text-white border border-green-700 shadow-[0_3px_0_0_#15803d] active:shadow-none active:translate-y-[3px]',
    blue: 'bg-sky-600 hover:bg-sky-700 text-white border border-sky-700 shadow-[0_3px_0_0_#0369a1] active:shadow-none active:translate-y-[3px]',
    slate: 'bg-[#262626] hover:bg-slate-700 text-white border border-slate-800 shadow-[0_3px_0_0_#171717] active:shadow-none active:translate-y-[3px]',
    white: 'bg-white hover:bg-blue-50/50 text-[#262626] border border-slate-200 shadow-[0_3px_0_0_#cbd5e1] active:shadow-none active:translate-y-[3px]',
  };

  const sizes = {
    sm: 'px-3.5 py-2 text-xs font-bold rounded-xl min-h-[36px]',
    md: 'px-5 py-2.5 text-sm font-bold rounded-xl min-h-[42px]',
    lg: 'px-6 py-3.5 text-base font-bold rounded-xl tracking-wide min-h-[48px]',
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
