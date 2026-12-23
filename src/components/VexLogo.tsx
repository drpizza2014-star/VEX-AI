import React from 'react';

interface VexLogoProps {
  className?: string;
  size?: number;
  showWordmark?: boolean;
  subtitle?: string;
  inverted?: boolean;
}

export function VexLogoMark({
  className = '',
  size = 28,
  inverted = false,
}: {
  className?: string;
  size?: number;
  inverted?: boolean;
}) {
  const bg = inverted ? '#FFFFFF' : '#09090B';
  const stroke = inverted ? '#E4E4E7' : '#27272A';
  const primary = inverted ? '#09090B' : '#FFFFFF';
  const accent = inverted ? '#16A34A' : '#22C55E';

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={`shrink-0 block ${className}`}
      aria-hidden="true"
    >
      <rect width="64" height="64" rx="16" fill={bg} />
      <rect
        x="1.5"
        y="1.5"
        width="61"
        height="61"
        rx="14.5"
        fill="none"
        stroke={stroke}
        strokeWidth="1.5"
      />
      <path
        d="M16 18H24.5L32 38.5L39.5 18H48L35.75 47.75H28.25L16 18Z"
        fill={primary}
      />
      <path d="M32 38.5L28.25 47.75H35.75L32 38.5Z" fill={accent} />
      <polygon points="32,18.5 35.25,24 32,29.5 28.75,24" fill={accent} />
    </svg>
  );
}

export const VexLogo: React.FC<VexLogoProps> = ({
  className = '',
  size = 28,
  showWordmark = true,
  subtitle,
  inverted = false,
}) => {
  return (
    <span className={`inline-flex items-center gap-2.5 min-w-0 ${className}`}>
      <VexLogoMark size={size} inverted={inverted} />
      {showWordmark && (
        <span className="flex flex-col min-w-0 leading-none">
          <span className="font-display font-semibold tracking-[0.06em] text-[15px] text-zinc-950 dark:text-white whitespace-nowrap">
            VEX <span className="font-semibold text-[#16A34A] dark:text-[#4ADE80]">AI</span>
          </span>
          {subtitle && (
            <span className="text-[11px] font-normal tracking-normal text-zinc-500 dark:text-zinc-400 mt-1 truncate">
              {subtitle}
            </span>
          )}
        </span>
      )}
    </span>
  );
};
