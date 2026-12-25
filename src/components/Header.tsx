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

  const handleNav = (next: ViewRoute) => {
    setMobileOpen(false);
    onNavigate(next);
  };

  return (
    <header className="sticky top-0 z-40 h-16 border-b border-[#E6E0D5] bg-[#FAF8F4]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-full max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        {/* Left: Brand */}
        <button
          type="button"
          onClick={() => handleNav('home')}
          aria-label="Twiggy Genie home"
          className="flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-md text-left"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#C2410C] font-display text-base font-semibold text-white">
            T
          </span>
          <span className="font-display text-lg font-semibold tracking-tight text-[#1C1917]">
            Twiggy Genie
          </span>
        </button>

        {/* Center: Primary Navigation */}
        <nav aria-label="Primary navigation" className="hidden items-center gap-7 md:flex">
          {navItems.map((item) => {
            const active =
              route === item.route || (item.route === 'discover' && route === 'restaurant');
            return (
              <button
                key={item.route}
                type="button"
                onClick={() => handleNav(item.route)}
                aria-current={active ? 'page' : undefined}
                className={`relative shrink-0 whitespace-nowrap py-1 text-sm font-medium transition-colors ${
                  active ? 'text-[#1C1917]' : 'text-[#57534E] hover:text-[#1C1917]'
                }`}
              >
                {item.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-[21px] h-0.5 bg-[#C2410C]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Right: Cart & Account */}
        <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
          {user ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  onOpenCart();
                }}
                aria-label={`Open bag with ${cartCount} item${cartCount === 1 ? '' : 's'}`}
                className="flex min-h-[40px] shrink-0 items-center gap-2 whitespace-nowrap rounded-md border border-[#E6E0D5] bg-white px-3 py-1.5 text-sm font-medium text-[#1C1917] transition-colors hover:border-[#1C1917]"
              >
                <ShoppingBag className="h-4 w-4 text-[#C2410C]" aria-hidden="true" />
                <span className="tabular-nums">Bag ({cartCount})</span>
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="hidden min-h-[40px] shrink-0 whitespace-nowrap px-2 text-sm font-medium text-[#57534E] transition-colors hover:text-[#1C1917] sm:inline-flex sm:items-center"
              >
                Sign out
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => handleNav('auth')}
              className="tg-btn-dark shrink-0 whitespace-nowrap px-4 py-2 text-sm font-medium"
            >
              Sign in
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-[#E6E0D5] bg-white text-[#1C1917] md:hidden"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            aria-controls="mobile-nav-drawer"
          >
            {mobileOpen ? (
              <X className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Menu className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <nav
          id="mobile-nav-drawer"
          aria-label="Mobile navigation"
          className="border-b border-[#E6E0D5] bg-[#FAF8F4] px-4 py-3 shadow-sm md:hidden"
        >
          <div className="flex flex-col gap-1">
            {navItems.map((item) => {
              const active =
                route === item.route || (item.route === 'discover' && route === 'restaurant');
              return (
                <button
                  key={item.route}
                  type="button"
                  onClick={() => handleNav(item.route)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex min-h-[44px] items-center rounded-md px-3 text-left text-sm font-medium transition-colors ${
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
                className="mt-1 flex min-h-[44px] items-center border-t border-[#E6E0D5] px-3 pt-2 text-left text-sm font-medium text-[#57534E] hover:text-[#1C1917]"
              >
                Sign out
              </button>
            )}
          </div>
        </nav>
      )}
    </header>
  );
}
