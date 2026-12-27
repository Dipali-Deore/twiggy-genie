import type { User, ViewRoute } from '../types';

interface FooterProps {
  user: User | null;
  onNavigate: (route: ViewRoute) => void;
}

const SERVICE_CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'];

export function Footer({ user, onNavigate }: FooterProps) {
  return (
    <footer className="mt-auto w-full border-t border-[#E6E0D5] bg-white">
      <div className="tg-container py-10 sm:py-12">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-12 md:gap-10">
          <div className="min-w-0 md:col-span-5">
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="inline-flex items-center gap-2.5 text-left transition-opacity hover:opacity-85"
            >
              <span
                aria-hidden="true"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#C2410C] font-display text-lg font-semibold text-white"
              >
                T
              </span>
              <span className="font-display text-xl font-semibold tracking-tight text-[#1C1917]">
                Twiggy Genie
              </span>
            </button>
            <p className="mt-3 max-w-md text-base leading-relaxed text-[#44403C]">
              Dietary-aware food ordering across six Indian cities with server-enforced allergen
              checks and explicit single-use confirmation before every order.
            </p>
          </div>

          <div className="min-w-0 md:col-span-2">
            <p className="text-[15px] font-bold uppercase tracking-[0.08em] text-[#44403C]">
              Explore
            </p>
            <nav aria-label="Explore navigation" className="mt-3 flex flex-col gap-2.5 text-base">
              <button
                type="button"
                onClick={() => onNavigate('home')}
                className="w-fit font-medium text-[#44403C] transition-colors hover:text-[#1C1917]"
              >
                Home
              </button>
              <button
                type="button"
                onClick={() => onNavigate('discover')}
                className="w-fit font-medium text-[#44403C] transition-colors hover:text-[#1C1917]"
              >
                Discover
              </button>
              <button
                type="button"
                onClick={() => onNavigate('chat')}
                className="w-fit font-medium text-[#44403C] transition-colors hover:text-[#1C1917]"
              >
                Genie Chat
              </button>
            </nav>
          </div>

          <div className="min-w-0 md:col-span-2">
            <p className="text-[15px] font-bold uppercase tracking-[0.08em] text-[#44403C]">
              Account
            </p>
            <nav aria-label="Account navigation" className="mt-3 flex flex-col gap-2.5 text-base">
              {user ? (
                <>
                  <button
                    type="button"
                    onClick={() => onNavigate('dashboard')}
                    className="w-fit font-medium text-[#44403C] transition-colors hover:text-[#1C1917]"
                  >
                    Dashboard
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('orders')}
                    className="w-fit font-medium text-[#44403C] transition-colors hover:text-[#1C1917]"
                  >
                    Orders
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('profile')}
                    className="w-fit font-medium text-[#44403C] transition-colors hover:text-[#1C1917]"
                  >
                    Profile
                  </button>
                  {user.is_admin && (
                    <button
                      type="button"
                      onClick={() => onNavigate('admin')}
                      className="w-fit font-medium text-[#44403C] transition-colors hover:text-[#1C1917]"
                    >
                      Admin
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigate('auth')}
                  className="w-fit font-medium text-[#44403C] transition-colors hover:text-[#1C1917]"
                >
                  Sign in / Sign up
                </button>
              )}
            </nav>
          </div>

          <div className="min-w-0 md:col-span-3">
            <p className="text-[15px] font-bold uppercase tracking-[0.08em] text-[#44403C]">
              Cities Served
            </p>
            <p className="mt-3 text-base leading-relaxed text-[#44403C]">
              {SERVICE_CITIES.join(' · ')}
            </p>
          </div>
        </div>

        <div className="mt-8 flex flex-col gap-2 border-t border-[#E6E0D5] pt-6 text-[15px] text-[#57534E] sm:flex-row sm:items-center sm:justify-between">
          <p>© {new Date().getFullYear()} Twiggy Genie. Menu allergen labels are dataset declarations — confirm directly with the restaurant.</p>
        </div>
      </div>
    </footer>
  );
}
