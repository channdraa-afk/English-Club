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
    brand: 'bg-blue-600 hover:bg-blue-500 text-white border border-blue-800 shadow-[0_3px_0_0_#1e3a8a] active:shadow-none active:translate-y-[3px]',
    amber: 'bg-amber-500 hover:bg-amber-600 text-white border border-amber-700 shadow-[0_3px_0_0_#b45309] active:shadow-none active:translate-y-[3px]',
    rose: 'bg-rose-500 hover:bg-rose-600 text-white border border-rose-700 shadow-[0_3px_0_0_#be123c] active:shadow-none active:translate-y-[3px]',
    crimson: 'bg-rose-600 hover:bg-rose-500 text-white border border-rose-800 shadow-[0_3px_0_0_#9f1239] active:shadow-none active:translate-y-[3px]',
    emerald: 'bg-emerald-600 hover:bg-emerald-500 text-white border border-emerald-800 shadow-[0_3px_0_0_#15803d] active:shadow-none active:translate-y-[3px]',
    blue: 'bg-blue-600 hover:bg-blue-500 text-white border border-blue-800 shadow-[0_3px_0_0_#1d4ed8] active:shadow-none active:translate-y-[3px]',
    slate: 'bg-stone-800 hover:bg-stone-700 text-white border border-stone-900 shadow-[0_3px_0_0_#0c0a09] active:shadow-none active:translate-y-[3px]',
    white: 'bg-white hover:bg-stone-50 text-stone-800 border border-stone-200 shadow-[0_3px_0_0_#d6d3d1] active:shadow-none active:translate-y-[3px]',
  };

  const sizes = {
    sm: 'px-3.5 py-2 text-xs font-extrabold rounded-xl min-h-[36px]',
    md: 'px-5 py-2.5 text-sm font-extrabold rounded-2xl min-h-[42px]',
    lg: 'px-6 py-3.5 text-base font-black rounded-2xl tracking-wide min-h-[48px]',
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
