import React from 'react';
import { useUiTheme } from '../themes/ThemeContext';

interface ActionButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'success';
  size?: 'sm' | 'md';
}

export const ActionButton: React.FC<ActionButtonProps> = ({
  variant = 'secondary',
  size = 'md',
  className = '',
  children,
  ...rest
}) => {
  const { accentStyle } = useUiTheme();

  const variantClasses =
    variant === 'primary'
      ? `${accentStyle.primaryBg} ${accentStyle.primaryHover} text-white border border-transparent`
      : variant === 'danger'
      ? 'bg-red-600 hover:bg-red-700 text-white border border-transparent'
      : variant === 'success'
      ? 'bg-emerald-700 hover:bg-emerald-800 text-white border border-transparent'
      : 'bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/80';

  const sizeClasses =
    size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-1.5 text-xs';

  return (
    <button
      type="button"
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${variantClasses} ${sizeClasses} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
};
