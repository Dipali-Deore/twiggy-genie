import { useEffect, useState } from 'react';
import { UtensilsCrossed } from 'lucide-react';

interface SafeFoodImageProps {
  src: string;
  alt: string;
  fallbackLabel?: string;
  aspectClass?: string;
  className?: string;
  imgClassName?: string;
  priority?: boolean;
}

/**
 * Aspect-locked food photography wrapper that reserves exact layout space
 * before load (preventing CLS/layout shift) and degrades gracefully if an
 * asset fails to load.
 */
export function SafeFoodImage({
  src,
  alt,
  fallbackLabel,
  aspectClass = 'aspect-[16/10]',
  className = '',
  imgClassName = '',
  priority = false,
}: SafeFoodImageProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  return (
    <div
      className={`relative w-full overflow-hidden bg-[#F2EFE9] ${aspectClass} ${className}`}
    >
      {failed ? (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#F2EFE9] via-[#FAF8F4] to-[#E6E0D5] px-4 text-center">
          <UtensilsCrossed className="h-6 w-6 text-[#C2410C]/70" aria-hidden="true" />
          <span className="line-clamp-2 font-display text-sm font-semibold text-[#57534E]">
            {fallbackLabel || alt}
          </span>
        </div>
      ) : (
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          loading={priority ? 'eager' : 'lazy'}
          decoding={priority ? 'sync' : 'async'}
          onError={() => setFailed(true)}
          className={`h-full w-full object-cover ${imgClassName}`}
        />
      )}
    </div>
  );
}
