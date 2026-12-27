import { useEffect, useState } from 'react';
import { Menu, ShoppingBag, X } from 'lucide-react';
import type { User, ViewRoute } from '../types';

interface HeaderProps {
  route: ViewRoute;
  onNavigate: (route: ViewRoute) => void;
  user: User | null;
  cartCount: number;
  onOpenCart: () => void;
  onLogout: () => void;
}

export function Header({
  route,
  onNavigate,
  user,
  cartCount,
  onOpenCart,
  onLogout,
}: HeaderProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems: Array<{ label: string; route: ViewRoute }> = [
    { label: 'Discover', route: 'discover' },
    { label: 'Genie Chat', route: 'chat' },
    ...(user
      ? [
          { label: 'Dashboard', route: 'dashboard' as ViewRoute },
          { label: 'Orders', route: 'orders' as ViewRoute },
          { label: 'Profile', route: 'profile' as ViewRoute },
          ...(user.is_admin ? [{ label: 'Admin', route: 'admin' as ViewRoute }] : []),
        ]
      : []),
  ];

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);

  // Close mobile drawer automatically if viewport widens to desktop
  useEffect(() => {
    if (!mobileOpen) return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = () => {
      if (mq.matches) setMobileOpen(false);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [mobileOpen]);

  const handleNav = (next: ViewRoute) => {
    setMobileOpen(false);
    onNavigate(next);
  };

  return (
    <header className="sticky top-0 z-40 w-full border-b border-[#E6E0D5] bg-[#FAF8F4]/95 shadow-[0_1px_3px_rgba(28,25,23,0.03)] backdrop-blur-md">
      <div className="tg-container flex h-[76px] items-center justify-between gap-3 lg:h-[82px] xl:gap-8">
        {/* Zone 1: Brand wordmark */}
        <button
          type="button"
          onClick={() => handleNav('home')}
          aria-label="Twiggy Genie home"
          className="group flex min-w-0 shrink-0 items-center gap-2.5 whitespace-nowrap rounded-md text-left sm:gap-3"
        >
          <span
            aria-hidden="true"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#C2410C] font-display text-xl font-semibold text-white shadow-[0_2px_6px_rgba(194,65,12,0.22)] transition-colors duration-150 group-hover:bg-[#9A3412]"
          >
            T
          </span>
          <span className="font-display text-xl font-semibold tracking-tight text-[#1C1917] sm:text-[1.5rem]">
            Twiggy Genie
          </span>
        </button>

        {/* Zone 2: Primary Navigation (single-line text links) */}
        <nav
          aria-label="Primary navigation"
          className="hidden min-w-0 items-center gap-6 lg:flex xl:gap-8"
        >
          {navItems.map((item) => {
            const active =
              route === item.route || (item.route === 'discover' && route === 'restaurant');
            return (
              <button
                key={item.route}
                type="button"
                onClick={() => handleNav(item.route)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex h-[82px] shrink-0 items-center whitespace-nowrap text-base transition-colors duration-150 ${
                  active
                    ? 'font-bold text-[#1C1917]'
                    : 'font-semibold text-[#44403C] hover:text-[#1C1917]'
                }`}
              >
                {item.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[3px] rounded-t-sm bg-[#C2410C]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Bag & Account action */}
        <div className="flex shrink-0 items-center gap-2.5 sm:gap-3.5">
          {user ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  onOpenCart();
                }}
                aria-label={`Open bag with ${cartCount} item${cartCount === 1 ? '' : 's'}`}
                className={`inline-flex min-h-[46px] shrink-0 items-center gap-2 whitespace-nowrap rounded-md border px-3.5 py-2 text-base font-semibold transition-colors duration-150 sm:min-h-[48px] sm:px-4 ${
                  cartCount > 0
                    ? 'border-[#C2410C]/45 bg-[#FFF1EB] text-[#9A3412] hover:border-[#C2410C]'
                    : 'border-[#D6CFC2] bg-white text-[#1C1917] hover:border-[#1C1917]'
                }`}
              >
                <ShoppingBag className="h-[18px] w-[18px] shrink-0 text-[#C2410C]" aria-hidden="true" />
                <span className="tabular-nums font-semibold">
                  <span className="hidden min-[380px]:inline font-medium">Bag </span>({cartCount})
                </span>
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="hidden min-h-[48px] shrink-0 items-center whitespace-nowrap px-3 text-base font-semibold text-[#44403C] transition-colors duration-150 hover:text-[#1C1917] lg:inline-flex"
              >
                Sign out
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => handleNav('auth')}
              className="tg-btn-dark min-h-[46px] px-4 py-2 text-base sm:min-h-[48px] sm:px-5"
            >
              Sign in
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-[#E6E0D5] bg-white text-[#1C1917] transition-colors duration-150 hover:border-[#1C1917] lg:hidden"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            aria-controls="mobile-nav-drawer"
          >
            {mobileOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Mobile & Tablet Overlay Backdrop + Drawer (never shifts underlying layout) */}
      {mobileOpen && (
        <>
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileOpen(false)}
            className="fixed inset-x-0 bottom-0 top-[76px] z-30 bg-[#1C1917]/25 backdrop-blur-[1px] lg:hidden"
          />
          <nav
            id="mobile-nav-drawer"
            aria-label="Mobile navigation"
            className="absolute inset-x-0 top-full z-40 max-h-[calc(100dvh-4.75rem)] overflow-y-auto overscroll-contain border-b border-[#E6E0D5] bg-[#FAF8F4] py-3 shadow-md lg:hidden"
          >
            <div className="tg-container flex flex-col gap-1">
              {navItems.map((item) => {
                const active =
                  route === item.route || (item.route === 'discover' && route === 'restaurant');
                return (
                  <button
                    key={item.route}
                    type="button"
                    onClick={() => handleNav(item.route)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex min-h-[48px] w-full items-center rounded-md px-3.5 text-left text-base font-medium transition-colors duration-150 ${
                      active
                        ? 'bg-[#FFF1EB] text-[#9A3412]'
                        : 'text-[#1C1917] hover:bg-[#F2EFE9]'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
              {user && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onLogout();
                  }}
                  className="mt-1 flex min-h-[48px] w-full items-center border-t border-[#E6E0D5] px-3.5 pt-2 text-left text-base font-medium text-[#57534E] transition-colors duration-150 hover:text-[#1C1917]"
                >
                  Sign out
                </button>
              )}
            </div>
          </nav>
        </>
      )}
    </header>
  );
}
