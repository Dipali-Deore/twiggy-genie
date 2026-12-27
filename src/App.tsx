import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, Loader2, X } from 'lucide-react';
import { CartDrawer } from './components/CartDrawer';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { ApiError, apiFetch } from './lib/api';
import type {
  CartView,
  DatasetStats,
  OrderPreviewPayload,
  OrderRecord,
  User,
  ViewRoute,
} from './types';
import { AdminView } from './views/AdminView';
import { AuthView } from './views/AuthView';
import { ChatView } from './views/ChatView';
import { DashboardView, ProfileView } from './views/DashboardProfileView';
import { DiscoverView } from './views/DiscoverView';
import { LandingView } from './views/LandingView';
import { ConfirmOrderView, OrdersView } from './views/OrdersView';

const AUTH_TOKEN_KEY = 'twiggy_genie_auth_token';

function readStoredToken(): string | null {
  try {
    return sessionStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

function writeStoredToken(value: string): void {
  try {
    sessionStorage.setItem(AUTH_TOKEN_KEY, value);
  } catch {
    // ignore storage quota/access errors
  }
}

function clearStoredToken(): void {
  try {
    sessionStorage.removeItem(AUTH_TOKEN_KEY);
  } catch {
    // ignore storage access errors
  }
}

export default function App() {
  const [route, setRoute] = useState<ViewRoute>('home');
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [authChecking, setAuthChecking] = useState<boolean>(true);
  const [stats, setStats] = useState<DatasetStats | null>(null);

  const [cart, setCart] = useState<CartView | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [cartBusy, setCartBusy] = useState(false);

  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [selectedRestaurantId, setSelectedRestaurantId] = useState<string | null>(null);
  const [discoverCuisine, setDiscoverCuisine] = useState<string>('All');
  const [discoverCity, setDiscoverCity] = useState<string>('All');
  const [discoverSearch, setDiscoverSearch] = useState<string>('');
  const [discoverNavSeq, setDiscoverNavSeq] = useState<number>(0);
  const [orderPreview, setOrderPreview] = useState<OrderPreviewPayload | null>(null);
  const [orderBusy, setOrderBusy] = useState(false);
  const [pendingChatPrompt, setPendingChatPrompt] = useState<string | null>(null);

  const [toast, setToast] = useState<{ msg: string; type: 'info' | 'error' } | null>(null);

  const notify = useCallback((msg: string, type: 'info' | 'error' = 'info') => {
    setToast({ msg, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(t);
  }, [toast]);

  // Fetch public dataset stats once
  useEffect(() => {
    apiFetch<{ stats: DatasetStats }>('/api/meta')
      .then((res) => setStats(res.stats))
      .catch(() => {});
  }, []);

  const refreshCart = useCallback(async (activeToken: string | null) => {
    if (!activeToken) {
      setCart(null);
      return;
    }
    try {
      const next = await apiFetch<CartView>('/api/cart', { token: activeToken });
      setCart(next);
    } catch {
      // ignore transient
    }
  }, []);

  const refreshOrders = useCallback(async (activeToken: string | null) => {
    if (!activeToken) {
      setOrders([]);
      return;
    }
    try {
      const res = await apiFetch<{ orders: OrderRecord[] }>('/api/orders', { token: activeToken });
      setOrders(res.orders);
    } catch {
      // ignore
    }
  }, []);

  // Restore session from sessionStorage on initial mount
  useEffect(() => {
    const savedToken = readStoredToken();

    if (!savedToken) {
      setAuthChecking(false);
      return;
    }

    let cancelled = false;

    apiFetch<{ user: User }>('/api/auth/me', {
      token: savedToken,
    })
      .then((res) => {
        if (cancelled) return;
        setToken(savedToken);
        setUser(res.user);
        setRoute('dashboard');
      })
      .catch(() => {
        if (cancelled) return;
        clearStoredToken();
        setToken(null);
        setUser(null);
        setRoute('home');
      })
      .finally(() => {
        if (!cancelled) {
          setAuthChecking(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (token) {
      void refreshCart(token);
      void refreshOrders(token);
    } else {
      setCart(null);
      setOrders([]);
      setOrderPreview(null);
    }
  }, [token, refreshCart, refreshOrders]);

  const handleAuthenticated = (nextToken: string, nextUser: User) => {
    writeStoredToken(nextToken);
    setToken(nextToken);
    setUser(nextUser);
    if (pendingChatPrompt) {
      setRoute('chat');
    } else {
      setRoute('dashboard');
    }
  };

  const handleLogout = async () => {
    const activeToken = token ?? readStoredToken();
    try {
      if (activeToken) {
        await apiFetch('/api/auth/logout', { method: 'POST', token: activeToken });
      }
    } catch {
      // ignore logout API failure and still clear local session
    } finally {
      clearStoredToken();
      setToken(null);
      setUser(null);
      setCart(null);
      setCartOpen(false);
      setOrders([]);
      setOrderPreview(null);
      setSelectedOrderId(null);
      setPendingChatPrompt(null);
      setRoute('home');
      notify('Signed out safely.');
    }
  };

  const [pendingReplaceCart, setPendingReplaceCart] = useState<{
    dishId: string;
    dishName: string;
    currentRestaurant: string;
  } | null>(null);

  useEffect(() => {
    if (!pendingReplaceCart) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPendingReplaceCart(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingReplaceCart]);

  // Lock background scroll cleanly while cart drawer, mobile menu, or modal is open.
  // Measure scrollbar width before and after hiding overflow so classic scrollbars never cause a horizontal jump.
  useEffect(() => {
    if (!cartOpen && !pendingReplaceCart) return;
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlOverflow = html.style.overflow;
    const prevBodyOverflow = body.style.overflow;
    const prevBodyPaddingRight = body.style.paddingRight;
    const beforeClientWidth = html.clientWidth;

    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';

    const collapsedWidth = html.clientWidth - beforeClientWidth;
    if (collapsedWidth > 0) {
      body.style.paddingRight = `${collapsedWidth}px`;
    }

    return () => {
      html.style.overflow = prevHtmlOverflow;
      body.style.overflow = prevBodyOverflow;
      body.style.paddingRight = prevBodyPaddingRight;
    };
  }, [cartOpen, pendingReplaceCart]);

  // Reset viewport to top-left when switching views to avoid stranded scroll positions
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [route]);

  const makeMutationKey = (prefix: string) =>
    `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

  const handleAddToCart = async (dishId: string, _restaurantId: string, dishName: string) => {
    if (!token) {
      setRoute('auth');
      return;
    }
    setCartBusy(true);
    try {
      const res = await apiFetch<{ cart: CartView }>('/api/cart/items', {
        method: 'POST',
        token,
        body: JSON.stringify({
          dish_id: dishId,
          quantity: 1,
          idempotency_key: makeMutationKey(`ADD-${dishId}`),
        }),
      });
      setCart(res.cart);
      setOrderPreview(null);
      notify(`Added ${dishName} to your bag.`);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'DIFFERENT_RESTAURANT') {
        setPendingReplaceCart({
          dishId,
          dishName,
          currentRestaurant: cart?.restaurant?.name ?? 'another restaurant',
        });
      } else {
        notify(err instanceof Error ? err.message : 'Unable to add item.', 'error');
      }
    } finally {
      setCartBusy(false);
    }
  };

  const handleConfirmReplaceCart = async () => {
    if (!token || !pendingReplaceCart) return;
    const target = pendingReplaceCart;
    setPendingReplaceCart(null);
    setCartBusy(true);
    try {
      const replace = await apiFetch<{ cart: CartView }>('/api/cart/items', {
        method: 'POST',
        token,
        body: JSON.stringify({
          dish_id: target.dishId,
          quantity: 1,
          replace_cart: true,
          idempotency_key: makeMutationKey(`REP-${target.dishId}`),
        }),
      });
      setCart(replace.cart);
      setOrderPreview(null);
      notify(`Replaced bag with ${target.dishName}.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to replace bag.', 'error');
    } finally {
      setCartBusy(false);
    }
  };

  const handleUpdateQty = async (dishId: string, qty: number) => {
    if (!token) return;
    setCartBusy(true);
    try {
      const next = await apiFetch<CartView>(`/api/cart/items/${dishId}`, {
        method: 'PATCH',
        token,
        body: JSON.stringify({ quantity: Math.max(0, qty) }),
      });
      setCart(next);
      setOrderPreview(null);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update quantity.', 'error');
    } finally {
      setCartBusy(false);
    }
  };

  const handleClearCart = async () => {
    if (!token) return;
    setCartBusy(true);
    try {
      const next = await apiFetch<CartView>('/api/cart', { method: 'DELETE', token });
      setCart(next);
      setOrderPreview(null);
      notify('Bag cleared.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to clear bag.', 'error');
    } finally {
      setCartBusy(false);
    }
  };

  const handleProceedToPreview = async (deliveryAddress?: string) => {
    if (!token) {
      setRoute('auth');
      return;
    }
    setCartBusy(true);
    try {
      const preview = await apiFetch<OrderPreviewPayload>('/api/orders/preview', {
        method: 'POST',
        token,
        body: JSON.stringify(deliveryAddress ? { delivery_address: deliveryAddress } : {}),
      });
      setOrderPreview(preview);
      setCartOpen(false);
      setRoute('confirm');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to preview order.', 'error');
    } finally {
      setCartBusy(false);
    }
  };

  const handleConfirmPlaceOrder = async (
    confirmationId: string,
    confirmHighValue: boolean,
    notes: string,
    confirmOverBudget = false
  ): Promise<string | null> => {
    if (!token) {
      setRoute('auth');
      return null;
    }
    setOrderBusy(true);
    try {
      const order = await apiFetch<OrderRecord>('/api/orders', {
        method: 'POST',
        token,
        body: JSON.stringify({
          confirmation_id: confirmationId,
          confirm_high_value: confirmHighValue,
          confirm_over_budget: confirmOverBudget,
          notes,
          idempotency_key: makeMutationKey(`ORD-${confirmationId}`),
        }),
      });
      setOrderPreview(null);
      await Promise.all([refreshCart(token), refreshOrders(token)]);
      notify(`Order ${order.id} placed successfully!`);
      return order.id;
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to place order.', 'error');
      return null;
    } finally {
      setOrderBusy(false);
    }
  };

  const handleQuickPrompt = (prompt: string) => {
    setPendingChatPrompt(prompt);
    if (!token) {
      setRoute('auth');
    } else {
      setRoute('chat');
    }
  };

  const openOrder = (orderId: string) => {
    setSelectedOrderId(orderId);
    setRoute('orders');
  };

  const navigate = (next: ViewRoute) => {
    if (next === 'discover') {
      setSelectedRestaurantId(null);
      setDiscoverSearch('');
      setDiscoverCity('All');
      setDiscoverNavSeq((n) => n + 1);
    }
    if (next === 'orders') {
      setSelectedOrderId(null);
    }
    if ((next === 'dashboard' || next === 'orders' || next === 'profile' || next === 'admin') && !user) {
      setRoute('auth');
      return;
    }
    setRoute(next);
  };

  if (authChecking) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#FAF8F4] px-4 text-[#1C1917]">
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col items-center gap-3 text-center"
        >
          <Loader2 className="h-6 w-6 animate-spin text-[#C2410C]" />
          <p className="text-sm font-medium text-[#57534E]">Restoring your session...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen w-full min-w-0 flex-col overflow-x-clip bg-[#FAF8F4] text-[#1C1917]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-[#1C1917] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Skip to main content
      </a>
      <Header
        route={route}
        onNavigate={navigate}
        user={user}
        cartCount={cart?.item_count ?? 0}
        onOpenCart={() => setCartOpen(true)}
        onLogout={() => void handleLogout()}
        variant={route === 'home' ? 'orange' : 'light'}
      />

      <main id="main-content" className="w-full min-w-0 flex-1">
        {route === 'home' && (
          <LandingView
            stats={stats}
            token={token}
            user={user}
            onNavigate={navigate}
            onSelectCuisine={(c) => {
              setDiscoverCuisine(c);
              setDiscoverCity('All');
              setDiscoverSearch('');
              setDiscoverNavSeq((n) => n + 1);
              setSelectedRestaurantId(null);
              setRoute('discover');
            }}
            onSearch={(nextCity, nextQuery) => {
              setDiscoverCity(nextCity || 'All');
              setDiscoverSearch(nextQuery);
              setDiscoverCuisine('All');
              setDiscoverNavSeq((n) => n + 1);
              setSelectedRestaurantId(null);
              setRoute('discover');
            }}
            onSelectRestaurant={(id) => {
              setSelectedRestaurantId(id);
              setRoute('restaurant');
            }}
            onQuickPrompt={handleQuickPrompt}
          />
        )}

        {route === 'auth' && (
          <AuthView onAuthenticated={handleAuthenticated} onNotify={notify} />
        )}

        {route === 'dashboard' && user && (
          <DashboardView
            user={user}
            orders={orders}
            onNavigate={navigate}
            onOpenOrder={openOrder}
            onQuickPrompt={handleQuickPrompt}
          />
        )}

        {(route === 'discover' || route === 'restaurant') && (
          <DiscoverView
            token={token}
            user={user}
            initialCuisine={discoverCuisine}
            initialCity={discoverCity}
            initialSearch={discoverSearch}
            navSeq={discoverNavSeq}
            selectedRestaurantId={selectedRestaurantId}
            onSelectRestaurant={(id) => {
              setSelectedRestaurantId(id);
              setRoute(id ? 'restaurant' : 'discover');
            }}
            onAddToCart={handleAddToCart}
            onRequireAuth={() => setRoute('auth')}
          />
        )}

        {route === 'chat' && (
          <ChatView
            token={token}
            user={user}
            initialPrompt={pendingChatPrompt}
            onConsumeInitialPrompt={() => setPendingChatPrompt(null)}
            onRequireAuth={() => setRoute('auth')}
            onCartMutated={() => {
              void refreshCart(token);
              void refreshOrders(token);
            }}
            onConfirmPlaceOrder={handleConfirmPlaceOrder}
            onOpenOrder={openOrder}
          />
        )}

        {route === 'confirm' && (
          <ConfirmOrderView
            preview={orderPreview}
            busy={orderBusy}
            onConfirmPlaceOrder={handleConfirmPlaceOrder}
            onRefreshPreview={handleProceedToPreview}
            onBack={() => navigate('discover')}
            onOpenOrder={openOrder}
          />
        )}

        {route === 'orders' && token && (
          <OrdersView
            token={token}
            orders={orders}
            selectedOrderId={selectedOrderId}
            onSelectOrder={setSelectedOrderId}
            onOrdersUpdated={() => void refreshOrders(token)}
            onNotify={notify}
          />
        )}

        {route === 'profile' && token && user && (
          <ProfileView
            token={token}
            user={user}
            onUserUpdated={(updated, meta) => {
              setUser(updated);
              if (meta?.cart) {
                setCart(meta.cart);
              } else {
                void refreshCart(token);
              }
              if ((meta?.invalidatedConfirmations ?? 0) > 0) {
                setOrderPreview(null);
              }
            }}
            onNotify={notify}
          />
        )}

        {route === 'admin' && token && user && (
          <AdminView token={token} isAdmin={Boolean(user.is_admin)} />
        )}
      </main>

      {route !== 'chat' && <Footer user={user} onNavigate={navigate} />}

      <CartDrawer
        open={cartOpen}
        cart={cart}
        busy={cartBusy}
        onClose={() => setCartOpen(false)}
        onUpdateQty={(dishId, qty) => void handleUpdateQty(dishId, qty)}
        onClearCart={() => void handleClearCart()}
        onProceedToPreview={() => void handleProceedToPreview()}
        onBrowse={() => navigate('discover')}
      />

      {pendingReplaceCart && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/40 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="replace-cart-title"
        >
          <div className="tg-card w-full max-w-lg p-6 sm:p-7 shadow-md">
            <h2 id="replace-cart-title" className="font-display text-2xl font-semibold text-[#1C1917]">
              Replace your existing bag?
            </h2>
            <p className="mt-2.5 text-[15px] leading-relaxed text-[#57534E]">
              Your bag currently contains items from{' '}
              <strong className="text-[#1C1917]">{pendingReplaceCart.currentRestaurant}</strong>.
              Adding <strong className="text-[#1C1917]">{pendingReplaceCart.dishName}</strong> will
              clear those items. Nothing has been changed yet.
            </p>
            <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:items-center sm:justify-end sm:gap-3">
              <button
                type="button"
                onClick={() => setPendingReplaceCart(null)}
                className="tg-btn-secondary w-full sm:w-auto"
              >
                Keep existing bag
              </button>
              <button
                type="button"
                disabled={cartBusy}
                onClick={() => void handleConfirmReplaceCart()}
                className="tg-btn-primary w-full sm:w-auto"
              >
                Replace bag &amp; add
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div
          role={toast.type === 'error' ? 'alert' : 'status'}
          aria-live={toast.type === 'error' ? 'assertive' : 'polite'}
          className="fixed bottom-4 left-4 right-4 z-50 mx-auto flex max-w-md items-start justify-between gap-3 rounded-md border border-[#44403C] bg-[#1C1917] px-4 py-3.5 text-[15px] text-white shadow-md sm:bottom-5 sm:left-5 sm:right-auto sm:mx-0"
        >
          <div className="flex items-start gap-2.5">
            {toast.type === 'error' ? (
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#FCA5A5]" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#86EFAC]" aria-hidden="true" />
            )}
            <p className={toast.type === 'error' ? 'text-[#FECACA]' : 'text-white'}>
              {toast.msg}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="shrink-0 rounded p-0.5 text-[#A8A29E] transition-colors hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
