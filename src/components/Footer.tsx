import type { User, ViewRoute } from '../types';

interface FooterProps {
  user: User | null;
  onNavigate: (route: ViewRoute) => void;
}

export function Footer({ user, onNavigate }: FooterProps) {
  return (
    <footer className="mt-auto w-full border-t border-[#E6E0D5] bg-white">
      <div className="tg-container flex flex-col gap-4 py-9 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="font-display text-xl font-semibold tracking-tight text-[#1C1917] transition-colors hover:text-[#C2410C]"
          >
            Twiggy Genie
          </button>
          <p className="mt-1 text-[15px] text-[#78716C]">
            Bengaluru · Mumbai · Delhi · Hyderabad · Pune · Chennai
          </p>
        </div>

        <nav
          aria-label="Footer navigation"
          className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[15px] font-medium text-[#57534E]"
        >
          <button
            type="button"
            onClick={() => onNavigate('discover')}
            className="whitespace-nowrap transition-colors hover:text-[#1C1917]"
          >
            Discover
          </button>
          <button
            type="button"
            onClick={() => onNavigate('chat')}
            className="whitespace-nowrap transition-colors hover:text-[#1C1917]"
          >
            Genie Chat
          </button>
          {user && (
            <>
              <button
                type="button"
                onClick={() => onNavigate('orders')}
                className="whitespace-nowrap transition-colors hover:text-[#1C1917]"
              >
                Orders
              </button>
              <button
                type="button"
                onClick={() => onNavigate('profile')}
                className="whitespace-nowrap transition-colors hover:text-[#1C1917]"
              >
                Profile
              </button>
            </>
          )}
        </nav>
      </div>
    </footer>
  );
}
