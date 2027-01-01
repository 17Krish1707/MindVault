interface BrandMarkProps {
  inverted?: boolean;
}

export function BrandMark({ inverted = false }: BrandMarkProps) {
  return (
    <div className="flex items-center gap-2.5">
      <div
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-[2px] border ${
          inverted
            ? 'border-[#f6f3ec]/25 bg-[#f6f3ec]/10 text-[#f6f3ec]'
            : 'border-[#1e3f35] bg-[#1e3f35] text-[#f6f3ec]'
        }`}
        aria-hidden="true"
      >
        {/* Minimal vault-arch + folio emblem */}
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
            strokeWidth="1.9"
            strokeLinecap="round"
          />
          <path
            d="M12 7V19M8 19H16"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
        </svg>
      </div>
      <div className="min-w-0 leading-none">
        <span
          className={`font-editorial text-[20px] font-medium tracking-[-0.02em] ${
            inverted ? 'text-[#f6f3ec]' : 'text-[#161513]'
          }`}
        >
          MindVault
        </span>
      </div>
    </div>
  );
}
