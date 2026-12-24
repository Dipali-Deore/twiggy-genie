import { useState } from 'react';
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
        ]
      : []),
  ];

  const handleNav = (next: ViewRoute) => {
    setMobileOpen(false);
    onNavigate(next);
  };

  return (
    <header className="sticky top-0 z-40 h-16 border-b border-[#E6E0D5] bg-[#FAF8F4]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-full max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        {/* Left: Brand */}
        <button
          type="button"
          onClick={() => handleNav('home')}
          className="flex shrink-0 items-center gap-2.5 whitespace-nowrap text-left focus:outline-none"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#C2410C] font-display text-base font-semibold text-white">
            T
          </span>
          <span className="font-display text-lg font-semibold tracking-tight text-[#1C1917]">
            Twiggy Genie
          </span>
        </button>

        {/* Center: Primary Navigation */}
        <nav className="hidden items-center gap-7 md:flex">
          {navItems.map((item) => {
            const active =
              route === item.route || (item.route === 'discover' && route === 'restaurant');
            return (
              <button
                key={item.route}
                type="button"
                onClick={() => handleNav(item.route)}
                className={`relative shrink-0 whitespace-nowrap py-1 text-sm font-medium transition-colors ${
                  active ? 'text-[#1C1917]' : 'text-[#57534E] hover:text-[#1C1917]'
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute inset-x-0 -bottom-[21px] h-0.5 bg-[#C2410C]" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Right: Cart & Account */}
        <div className="flex shrink-0 items-center gap-3">
          {user ? (
            <>
              <button
                type="button"
                onClick={onOpenCart}
                className="flex shrink-0 items-center gap-2 whitespace-nowrap rounded-md border border-[#E6E0D5] bg-white px-3 py-1.5 text-sm font-medium text-[#1C1917] transition-colors hover:border-[#1C1917]"
              >
                <ShoppingBag className="h-4 w-4 text-[#C2410C]" />
                <span className="tabular-nums">Bag ({cartCount})</span>
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="hidden shrink-0 whitespace-nowrap text-sm font-medium text-[#57534E] transition-colors hover:text-[#1C1917] sm:inline-block"
              >
                Sign out
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => handleNav('auth')}
              className="shrink-0 whitespace-nowrap rounded-md bg-[#1C1917] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#C2410C]"
            >
              Sign in
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#E6E0D5] bg-white text-[#1C1917] md:hidden"
            aria-label="Toggle navigation"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="border-b border-[#E6E0D5] bg-[#FAF8F4] px-4 py-4 md:hidden">
          <div className="flex flex-col gap-3">
            {navItems.map((item) => (
              <button
                key={item.route}
                type="button"
                onClick={() => handleNav(item.route)}
                className={`text-left text-sm font-medium ${
                  route === item.route ? 'text-[#C2410C]' : 'text-[#1C1917]'
                }`}
              >
                {item.label}
              </button>
            ))}
            {user && (
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  onLogout();
                }}
                className="border-t border-[#E6E0D5] pt-3 text-left text-sm font-medium text-[#57534E]"
              >
                Sign out
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
