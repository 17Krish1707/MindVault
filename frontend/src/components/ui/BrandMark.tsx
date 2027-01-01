interface BrandMarkProps {
  inverted?: boolean;
}

export function BrandMark({ inverted = false }: BrandMarkProps) {
  return (
    <div className="flex items-center gap-2.5">
      <div
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition ${
          inverted
            ? 'bg-white/15 text-white ring-1 ring-white/20'
            : 'bg-[#1d4a3d] text-white shadow-xs'
        }`}
        aria-hidden="true"
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            d="M4 19V11C4 6.58172 7.58172 3 12 3C16.4183 3 20 6.58172 20 11V19"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path
            d="M12 7.5V19M8 19H16"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      </div>
      <span
        className={`font-display text-[17px] font-semibold tracking-[-0.02em] ${
          inverted ? 'text-white' : 'text-[#181715]'
        }`}
      >
        MindVault
      </span>
    </div>
  );
}
