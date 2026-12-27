import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Terminal,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  RefreshCw,
  Square,
  X,
} from 'lucide-react';
import { ChatMarkdown } from '../components/ChatMarkdown';
import { ChatRestaurantCards } from '../components/ChatRestaurantCards';
import { OrderPreviewCard } from '../components/OrderPreviewCard';
import { apiFetch, formatAllergenLabel, streamSse } from '../lib/api';
import {
  VOICE_FALLBACK_NOTICE,
  VOICE_PRIVACY_NOTE,
  VOICE_REVIEW_NOTICE,
  createVoiceSession,
  getSpeechRecognitionConstructor,
  mergeVoiceTranscript,
  type VoiceSessionController,
} from '../lib/voice';
import type {
  ChatMessage,
  ChatRestaurantCard,
  OrderPreviewPayload,
  ToolTraceEntry,
  User,
} from '../types';

interface ChatViewProps {
  token: string | null;
  user: User | null;
  initialPrompt: string | null;
  onConsumeInitialPrompt: () => void;
  onRequireAuth: () => void;
  onCartMutated: () => void;
  onConfirmPlaceOrder: (
    confirmationId: string,
    confirmHighValue: boolean,
    notes: string,
    confirmOverBudget: boolean
  ) => Promise<string | null>;
  onOpenOrder: (orderId: string) => void;
}

const SUGGESTED_PROMPTS = [
  'Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I am vegetarian.',
  'I want prawn curry',
  'Order 10 paneer biryanis for the office',
  'Show me Jain meals nearby with no listed gluten',
  'Order from Dosa Junction 7, whatever they recommend',
  'Something nice',
];

const TOOL_PHASE_LABELS: Record<string, string> = {
  search_restaurants: 'Searching matching restaurants…',
  get_menu: 'Checking menu & allergens…',
  add_to_cart: 'Adding dish to cart…',
  view_cart: 'Checking your cart…',
  preview_order: 'Preparing order preview…',
  place_order: 'Placing your order…',
  track_order: 'Checking order status…',
  cancel_order: 'Cancelling order…',
};

export function ChatView({
  token,
  user,
  initialPrompt,
  onConsumeInitialPrompt,
  onRequireAuth,
  onCartMutated,
  onConfirmPlaceOrder,
  onOpenOrder,
}: ChatViewProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [liveTrace, setLiveTrace] = useState<ToolTraceEntry[]>([]);
  const [livePreview, setLivePreview] = useState<OrderPreviewPayload | null>(null);
  const [liveRestaurants, setLiveRestaurants] = useState<ChatRestaurantCard[]>([]);
  const [liveConflicts, setLiveConflicts] = useState<
    Array<{ type: string; message: string; severity: 'blocking' | 'warning' | 'info' }>
  >([]);
  const [liveTotalMatches, setLiveTotalMatches] = useState<number>(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastPrompt, setLastPrompt] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});
  const [placedOrdersByConf, setPlacedOrdersByConf] = useState<Record<string, string>>({});
  const [placingConfId, setPlacingConfId] = useState<string | null>(null);
  const [voiceSupported] = useState<boolean>(() => getSpeechRecognitionConstructor() !== null);
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceInterim, setVoiceInterim] = useState('');
  const [voiceNotice, setVoiceNotice] = useState<{
    message: string;
    tone: 'review' | 'error' | 'info';
  } | null>(null);
  const [voiceUsedForDraft, setVoiceUsedForDraft] = useState(false);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const activeAbortRef = useRef<AbortController | null>(null);
  const voiceSessionRef = useRef<VoiceSessionController | null>(null);

  useEffect(() => {
    return () => {
      activeAbortRef.current?.abort();
      activeAbortRef.current = null;
      voiceSessionRef.current?.abort();
      voiceSessionRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!token) {
      setMessages([]);
      setHistoryLoading(false);
      return;
    }
    let cancelled = false;
    setHistoryLoading(true);
    apiFetch<{ messages: ChatMessage[] }>('/api/chat/history', { token })
      .then((res) => {
        if (!cancelled) setMessages(res.messages ?? []);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    if (initialPrompt && token && !streaming) {
      const prompt = initialPrompt;
      onConsumeInitialPrompt();
      void sendMessage(prompt);
    }
  }, [initialPrompt, token]);

  useEffect(() => {
    const el = scrollAreaRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, liveTrace, liveRestaurants, livePreview, streaming]);

  useEffect(() => {
    if (!streaming) {
      setElapsedMs(0);
      return;
    }
    const started = Date.now();
    const timer = window.setInterval(() => {
      setElapsedMs(Date.now() - started);
    }, 100);
    return () => window.clearInterval(timer);
  }, [streaming]);

  const sendMessage = async (textOverride?: string) => {
    if (!token) {
      onRequireAuth();
      return;
    }
    const text = (textOverride ?? input).trim();
    if (!text || streaming) return;

    // Ensure microphone is stopped before sending any message
    if (voiceSessionRef.current?.isListening()) {
      voiceSessionRef.current.abort();
      setVoiceListening(false);
      setVoiceInterim('');
    }
    setInput('');
    setVoiceUsedForDraft(false);
    setVoiceNotice(null);
    setLastPrompt(text);
    setErrorMsg(null);
    setLiveTrace([]);
    setLivePreview(null);
    setLiveRestaurants([]);
    setLiveConflicts([]);
    setLiveTotalMatches(0);
    setStreaming(true);

    const optimisticUserMsg: ChatMessage = {
      id: `local-${Date.now()}`,
      role: 'user',
      text,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUserMsg]);

    const abortController = new AbortController();
    activeAbortRef.current = abortController;

    try {
      await streamSse('/api/chat', {
        method: 'POST',
        token,
        body: { message: text },
        signal: abortController.signal,
        timeoutMs: 65_000,
        idleTimeoutMs: 30_000,
        onEvent: (event, data) => {
          if (event === 'tool_start') {
            const payload = data as { id: string; tool_name: string; arguments: Record<string, unknown> };
            setLiveTrace((prev) => [
              ...prev,
              {
                id: payload.id,
                tool_name: payload.tool_name,
                arguments: payload.arguments,
                result_summary: 'Running…',
                ok: true,
                duration_ms: 0,
                timestamp: new Date().toISOString(),
              },
            ]);
          } else if (event === 'tool_result') {
            const entry = data as ToolTraceEntry;
            setLiveTrace((prev) => {
              const idx = prev.findIndex((t) => t.id === entry.id);
              if (idx === -1) return [...prev, entry];
              const copy = [...prev];
              copy[idx] = entry;
              return copy;
            });
            if (['add_to_cart', 'place_order', 'cancel_order'].includes(entry.tool_name)) {
              onCartMutated();
            }
          } else if (event === 'restaurants') {
            const payload = data as {
              restaurants?: ChatRestaurantCard[];
              total_matches?: number;
              constraint_conflicts?: Array<{
                type: string;
                message: string;
                severity: 'blocking' | 'warning' | 'info';
              }>;
            };
            if (Array.isArray(payload.restaurants)) {
              setLiveRestaurants(payload.restaurants);
              setLiveTotalMatches(payload.total_matches ?? payload.restaurants.length);
            }
            if (Array.isArray(payload.constraint_conflicts)) {
              setLiveConflicts(payload.constraint_conflicts);
            }
          } else if (event === 'preview') {
            setLivePreview(data as OrderPreviewPayload);
          } else if (event === 'done') {
            const payload = data as { message: ChatMessage };
            setMessages((prev) => [...prev, payload.message]);
            setLiveTrace([]);
            setLivePreview(null);
            setLiveRestaurants([]);
            setLiveConflicts([]);
            setLiveTotalMatches(0);
            onCartMutated();
          } else if (event === 'error') {
            const err = data as { error?: string };
            setErrorMsg(err.error ?? 'Unable to complete request.');
          }
        },
      });
    } catch (err) {
      if (abortController.signal.aborted && !(err instanceof Error && err.message.includes('timed out'))) {
        setErrorMsg('Request cancelled.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to reach Genie agent.');
      }
    } finally {
      if (activeAbortRef.current === abortController) {
        activeAbortRef.current = null;
      }
      setStreaming(false);
    }
  };

  const handleStopStreaming = () => {
    activeAbortRef.current?.abort();
  };

  const handleToggleVoice = () => {
    if (!token) {
      onRequireAuth();
      return;
    }
    if (streaming) return;

    if (voiceListening && voiceSessionRef.current) {
      voiceSessionRef.current.stop();
      return;
    }

    const ctor = getSpeechRecognitionConstructor();
    if (!ctor) {
      setVoiceNotice({ tone: 'info', message: VOICE_FALLBACK_NOTICE });
      inputRef.current?.focus();
      return;
    }

    setVoiceNotice(null);
    setVoiceInterim('');

    const session = createVoiceSession(
      ctor,
      {
        onStart: () => {
          setVoiceListening(true);
          setVoiceNotice(null);
        },
        onInterim: (interimText) => {
          setVoiceInterim(interimText);
        },
        // Strictly populates the editable input box — NEVER calls sendMessage() or places an order
        onFinalTranscript: (finalText) => {
          setInput((prev) => mergeVoiceTranscript(prev, finalText));
          setVoiceUsedForDraft(true);
          setVoiceNotice({ tone: 'review', message: VOICE_REVIEW_NOTICE });
          window.setTimeout(() => {
            inputRef.current?.focus();
          }, 0);
        },
        onError: (err) => {
          setVoiceListening(false);
          setVoiceInterim('');
          setVoiceNotice({
            tone: err.severity === 'error' ? 'error' : 'info',
            message: err.message,
          });
        },
        onEnd: () => {
          setVoiceListening(false);
          setVoiceInterim('');
        },
      },
      { lang: 'en-IN' }
    );

    voiceSessionRef.current = session;
    session.start();
  };

  const handleStopVoice = () => {
    voiceSessionRef.current?.abort();
    setVoiceListening(false);
    setVoiceInterim('');
  };

  const handleClearVoiceDraft = () => {
    setInput('');
    setVoiceUsedForDraft(false);
    setVoiceNotice(null);
    inputRef.current?.focus();
  };

  const handleReset = async () => {
    if (!token) return;
    handleStopVoice();
    try {
      await apiFetch('/api/chat/history', { method: 'DELETE', token });
      setMessages([]);
      setLiveTrace([]);
      setLivePreview(null);
      setLiveRestaurants([]);
      setLiveTotalMatches(0);
      setErrorMsg(null);
      setVoiceUsedForDraft(false);
      setVoiceNotice(null);
    } catch {
      // ignore
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage();
  };

  const handleConfirm = async (
    confId: string,
    highVal: boolean,
    notes: string,
    overBudget: boolean
  ) => {
    setPlacingConfId(confId);
    try {
      const orderId = await onConfirmPlaceOrder(confId, highVal, notes, overBudget);
      if (orderId) {
        setPlacedOrdersByConf((prev) => ({ ...prev, [confId]: orderId }));
      }
    } finally {
      setPlacingConfId(null);
    }
  };

  const handleSelectRestaurant = (r: ChatRestaurantCard) => {
    void sendMessage(`Show dishes from ${r.name} (${r.id}) matching my profile`);
  };

  const activeRunningTool = [...liveTrace].reverse().find((t) => t.result_summary === 'Running…');
  const activePhaseLabel = activeRunningTool
    ? TOOL_PHASE_LABELS[activeRunningTool.tool_name] ?? `Running ${activeRunningTool.tool_name}…`
    : liveTrace.length > 0
      ? 'Putting together a concise reply…'
      : 'Understanding your request…';

  if (!user || !token) {
    return (
      <div className="tg-page">
        <div className="tg-card mx-auto max-w-2xl px-6 py-14 text-center sm:px-10 sm:py-16">
          <p className="tg-kicker">Genie Ordering Assistant</p>
          <h1 className="tg-title mt-2">
            Sign in to start ordering with Genie
          </h1>
          <p className="mx-auto mt-3 max-w-md text-[15px] leading-relaxed text-[#57534E]">
            Your dietary preferences, allergen exclusions, cart, and confirmation codes are
            strictly scoped to your authenticated session.
          </p>
          <button
            type="button"
            onClick={onRequireAuth}
            className="tg-btn-primary mt-6 px-6 py-3"
          >
            Sign in or Launch Eval Profile
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="tg-container flex h-[calc(100dvh-4.75rem)] min-h-[520px] flex-col lg:h-[calc(100dvh-5rem)]">
      {/* Top context strip */}
      <div className="shrink-0 border-b border-[#E6E0D5] py-3.5 sm:py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3.5">
            <span
              aria-hidden="true"
              className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#FFF1EB] text-[#C2410C] sm:flex"
            >
              <Sparkles className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h1 className="tg-title mt-0">Genie Chat</h1>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[15px] text-[#57534E]">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#15803D]" aria-hidden="true" />
                <span>{user.profile.city} · {user.profile.diet.toUpperCase()}</span>
                {user.profile.allergens.length > 0 ? (
                  <span>
                    · Excluding {user.profile.allergens.map(formatAllergenLabel).join(', ')}
                  </span>
                ) : (
                  <span>· No allergen exclusions</span>
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleReset}
            disabled={streaming || messages.length === 0}
            className="tg-btn-secondary min-h-[44px] px-4 py-2 text-[15px]"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            New chat
          </button>
        </div>
        {user.profile.allergens.length > 0 && (
          <p className="mt-2.5 rounded-md border border-[#B45309]/35 bg-[#FFFBEB] px-3.5 py-2.5 text-sm leading-relaxed text-[#92400E]">
            Dataset declarations only — not restaurant-confirmed. Absence of a listed allergen does
            not verify absence of{' '}
            {user.profile.allergens.map(formatAllergenLabel).join(', ')} or rule out kitchen
            cross-contact risk.
            {user.profile.allergens.some((a) => a.toLowerCase() === 'egg')
              ? ' Egg status unverified where not explicitly listed.'
              : ''}{' '}
            Confirm directly with the restaurant.
          </p>
        )}
      </div>

      {/* Messages scroll area */}
      <div
        ref={scrollAreaRef}
        className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain py-5 sm:py-6"
        role="log"
        aria-live="polite"
        aria-label="Genie conversation messages"
      >
        <div className="w-full min-w-0">
        {historyLoading && messages.length === 0 && (
          <div className="flex items-center justify-center gap-2 py-16 text-sm text-[#57534E]" role="status">
            <Loader2 className="h-4 w-4 animate-spin text-[#C2410C]" aria-hidden="true" />
            Loading conversation…
          </div>
        )}
        {!historyLoading && messages.length === 0 && !streaming && (
          <div className="w-full py-4 sm:py-8">
            <div className="tg-card p-6 sm:p-8">
              <p className="tg-kicker inline-flex items-center gap-1.5">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                AI Ordering Concierge
              </p>
              <h2 className="mt-2 font-display text-2xl font-semibold text-[#1C1917] sm:text-3xl">
                What are you craving today?
              </h2>
              <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-[#57534E] sm:text-base">
                Tell Genie your cuisine, budget, spice preference, or delivery time. Every
                recommendation runs through our authenticated MCP commerce tools with your saved
                diet and allergen rules applied on the server.
              </p>
              <div className="mt-6 grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                {SUGGESTED_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void sendMessage(prompt)}
                    className="tg-card-interactive group flex min-h-[76px] items-start justify-between gap-3 bg-[#FAF8F4] px-4 py-3.5 text-left text-[15px] leading-relaxed text-[#1C1917]"
                  >
                    <span className="min-w-0">{prompt}</span>
                    <ArrowRight
                      className="mt-1 h-4 w-4 shrink-0 text-[#C2410C] transition-transform duration-150 group-hover:translate-x-0.5"
                      aria-hidden="true"
                    />
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        <div className="space-y-6">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex min-w-0 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`min-w-0 ${
                  msg.role === 'user'
                    ? 'max-w-[90%] break-words rounded-lg bg-[#1C1917] px-4 py-3 text-[15px] text-white sm:max-w-[75%] lg:max-w-[60%] xl:max-w-[54%]'
                    : 'w-full space-y-3'
                }`}
              >
                {msg.role === 'user' ? (
                  <p className="whitespace-pre-wrap break-words leading-relaxed">{msg.text}</p>
                ) : (
                  <>
                    {/* Collapsible MCP Tool Trace */}
                    {msg.tool_trace && msg.tool_trace.length > 0 && (
                      <div className="rounded-md border border-[#E6E0D5] bg-[#F2EFE9]/70">
                        <button
                          type="button"
                          aria-expanded={Boolean(expandedTraces[msg.id])}
                          aria-controls={`trace-${msg.id}`}
                          onClick={() =>
                            setExpandedTraces((prev) => ({
                              ...prev,
                              [msg.id]: !prev[msg.id],
                            }))
                          }
                          className="flex min-h-[44px] w-full items-center justify-between px-4 py-2 text-sm font-medium text-[#57534E] transition-colors hover:text-[#1C1917]"
                        >
                          <span className="inline-flex items-center gap-2">
                            <Terminal className="h-4 w-4 text-[#C2410C]" aria-hidden="true" />
                            {msg.tool_trace.length} MCP tool call
                            {msg.tool_trace.length > 1 ? 's' : ''}
                          </span>
                          {expandedTraces[msg.id] ? (
                            <ChevronDown className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <ChevronRight className="h-4 w-4" aria-hidden="true" />
                          )}
                        </button>
                        {expandedTraces[msg.id] && (
                          <div
                            id={`trace-${msg.id}`}
                            className="divide-y divide-[#E6E0D5] border-t border-[#E6E0D5] px-4 py-1 text-sm"
                          >
                            {msg.tool_trace.map((t) => (
                              <div key={t.id} className="py-2.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="inline-flex items-center gap-1.5 font-mono font-medium text-[#1C1917]">
                                    {t.ok ? (
                                      <CheckCircle2 className="h-4 w-4 text-[#15803D]" />
                                    ) : (
                                      <AlertCircle className="h-4 w-4 text-[#B91C1C]" />
                                    )}
                                    {t.tool_name}
                                  </span>
                                  <span className="font-mono text-sm text-[#78716C] tabular-nums">
                                    {t.duration_ms}ms
                                  </span>
                                </div>
                                <p className="mt-1 text-[#57534E]">{t.result_summary}</p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Assistant Response (Markdown) */}
                    <div className="tg-card min-w-0 overflow-hidden px-4 py-4 sm:px-6 sm:py-5">
                      <div className="mb-2.5 flex items-center gap-2 border-b border-[#E6E0D5]/70 pb-2 text-sm font-semibold text-[#1C1917]">
                        <span
                          aria-hidden="true"
                          className="flex h-6 w-6 items-center justify-center rounded-md bg-[#C2410C] font-display text-sm font-semibold text-white"
                        >
                          T
                        </span>
                        Twiggy Genie
                      </div>
                      <ChatMarkdown text={msg.text} />
                    </div>

                    {/* Constraint Conflict Notices */}
                    {msg.constraint_conflicts && msg.constraint_conflicts.length > 0 && (
                      <div className="space-y-1.5">
                        {msg.constraint_conflicts.map((cf, idx) => (
                          <div
                            key={`${cf.type}-${idx}`}
                            className={`rounded-md border px-3.5 py-2.5 text-sm ${
                              cf.severity === 'blocking'
                                ? 'border-[#B91C1C]/35 bg-[#FEF2F2] text-[#991B1B]'
                                : cf.severity === 'warning'
                                  ? 'border-[#B45309]/35 bg-[#FFFBEB] text-[#92400E]'
                                  : 'border-[#E6E0D5] bg-[#FAF8F4] text-[#57534E]'
                            }`}
                          >
                            {cf.message}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Compact Restaurant Cards (top 3 initially) */}
                    {msg.restaurants && msg.restaurants.length > 0 && (
                      <ChatRestaurantCards
                        restaurants={msg.restaurants}
                        totalMatches={msg.total_restaurant_matches}
                        excludedAllergens={user.profile.allergens}
                        disabled={streaming}
                        onSelectRestaurant={handleSelectRestaurant}
                      />
                    )}

                    {/* Inline Order Preview Card */}
                    {msg.preview_card && (
                      <OrderPreviewCard
                        preview={msg.preview_card}
                        busy={placingConfId === msg.preview_card.confirmation_id}
                        placedOrderId={placedOrdersByConf[msg.preview_card.confirmation_id] ?? null}
                        onConfirmPlaceOrder={handleConfirm}
                        onRequestNewPreview={() => void sendMessage('Preview my order')}
                        onOpenOrder={onOpenOrder}
                      />
                    )}
                  </>
                )}
              </div>
            </div>
          ))}

          {/* Live AI processing indicator */}
          {streaming && (
            <div className="w-full min-w-0 space-y-3" role="status" aria-live="polite">
              <div className="rounded-lg border border-[#E6E0D5] bg-[#F2EFE9]/80 px-4 py-3.5 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 font-medium text-[#1C1917]">
                    <Loader2 className="h-4 w-4 animate-spin text-[#C2410C]" aria-hidden="true" />
                    <span>{activePhaseLabel}</span>
                    <span className="inline-flex items-center gap-1" aria-hidden="true">
                      <span className="tg-typing-dot h-1.5 w-1.5 rounded-full bg-[#C2410C]" />
                      <span
                        className="tg-typing-dot h-1.5 w-1.5 rounded-full bg-[#C2410C]"
                        style={{ animationDelay: '0.15s' }}
                      />
                      <span
                        className="tg-typing-dot h-1.5 w-1.5 rounded-full bg-[#C2410C]"
                        style={{ animationDelay: '0.3s' }}
                      />
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono text-sm text-[#78716C] tabular-nums">
                      {(elapsedMs / 1000).toFixed(1)}s
                    </span>
                    <button
                      type="button"
                      onClick={handleStopStreaming}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded border border-[#E6E0D5] bg-white px-3.5 py-2 text-sm font-medium text-[#57534E] hover:border-[#B91C1C] hover:text-[#B91C1C]"
                    >
                      <Square className="h-3 w-3 fill-current" />
                      Stop
                    </button>
                  </div>
                </div>
                {liveTrace.length > 0 && (
                  <ul className="mt-2.5 space-y-1.5 border-t border-[#E6E0D5] pt-2.5">
                    {liveTrace.map((t) => {
                      const isRunning = t.result_summary === 'Running…';
                      return (
                        <li
                          key={t.id}
                          className="flex flex-col gap-0.5 text-[#57534E] sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                        >
                          <span className="inline-flex min-w-0 items-center gap-1.5 font-mono text-sm text-[#1C1917]">
                            {isRunning ? (
                              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#C2410C]" />
                            ) : t.ok ? (
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#15803D]" />
                            ) : (
                              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#B91C1C]" />
                            )}
                            <span className="truncate">{t.tool_name}</span>
                          </span>
                          <span className="break-words pl-5 text-sm sm:pl-0 sm:text-right">
                            {t.result_summary}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
              {liveConflicts.length > 0 && (
                <div className="space-y-1.5">
                  {liveConflicts.map((cf, idx) => (
                    <div
                      key={`${cf.type}-${idx}`}
                      className={`rounded-md border px-3.5 py-2.5 text-sm ${
                        cf.severity === 'blocking'
                          ? 'border-[#B91C1C]/35 bg-[#FEF2F2] text-[#991B1B]'
                          : cf.severity === 'warning'
                            ? 'border-[#B45309]/35 bg-[#FFFBEB] text-[#92400E]'
                            : 'border-[#E6E0D5] bg-[#FAF8F4] text-[#57534E]'
                      }`}
                    >
                      {cf.message}
                    </div>
                  ))}
                </div>
              )}
              {liveRestaurants.length > 0 && (
                <ChatRestaurantCards
                  restaurants={liveRestaurants}
                  totalMatches={liveTotalMatches}
                  excludedAllergens={user.profile.allergens}
                  disabled
                />
              )}
              {livePreview && (
                <OrderPreviewCard
                  preview={livePreview}
                  busy={placingConfId === livePreview.confirmation_id}
                  placedOrderId={placedOrdersByConf[livePreview.confirmation_id] ?? null}
                  onConfirmPlaceOrder={handleConfirm}
                  onOpenOrder={onOpenOrder}
                />
              )}
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="flex w-full flex-wrap items-center justify-between gap-3 rounded-md border border-[#B91C1C]/35 bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]"
            >
              <span className="inline-flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 text-[#B91C1C]" aria-hidden="true" />
                {errorMsg}
              </span>
              {lastPrompt && !streaming && (
                <button
                  type="button"
                  onClick={() => void sendMessage(lastPrompt)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded border border-[#B91C1C]/30 bg-white px-3.5 py-2 text-sm font-medium text-[#991B1B] hover:border-[#B91C1C]"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Retry
                </button>
              )}
            </div>
          )}
        </div>
        </div>
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="shrink-0 border-t border-[#E6E0D5] bg-[#FAF8F4] py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:py-4"
      >
        <div className="w-full min-w-0">
        {/* Voice live listening status */}
        {voiceListening && (
          <div
            role="status"
            aria-live="polite"
            className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#C2410C]/40 bg-[#FFF1EB] px-3.5 py-2.5 text-sm text-[#9A3412]"
          >
            <span className="inline-flex min-w-0 items-center gap-2">
              <Mic className="h-4 w-4 shrink-0 text-[#C2410C]" aria-hidden="true" />
              <span className="truncate font-medium">
                {voiceInterim
                  ? `Listening: “${voiceInterim}”`
                  : 'Listening… describe cuisine, budget, diet, allergens, or spice level.'}
              </span>
            </span>
            <button
              type="button"
              onClick={handleStopVoice}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded border border-[#C2410C]/35 bg-white px-3.5 py-2 text-sm font-semibold text-[#9A3412] hover:border-[#9A3412]"
            >
              <Square className="h-3 w-3 fill-current" aria-hidden="true" />
              Stop listening
            </button>
          </div>
        )}

        {/* Editable transcript review / permission / compatibility notice */}
        {!voiceListening && voiceNotice && (
          <div
            role={voiceNotice.tone === 'error' ? 'alert' : 'status'}
            aria-live={voiceNotice.tone === 'error' ? 'assertive' : 'polite'}
            className={`mb-2 flex items-start justify-between gap-2 rounded-md border px-3.5 py-2.5 text-sm leading-relaxed ${
              voiceNotice.tone === 'error'
                ? 'border-[#B91C1C]/35 bg-[#FEF2F2] text-[#991B1B]'
                : voiceNotice.tone === 'review'
                ? 'border-[#15803D]/30 bg-[#F0FDF4] text-[#166534]'
                : 'border-[#E6E0D5] bg-white text-[#57534E]'
            }`}
          >
            <span>{voiceNotice.message}</span>
            <div className="flex shrink-0 items-center gap-2">
              {voiceNotice.tone === 'review' && input.trim() && (
                <button
                  type="button"
                  onClick={handleClearVoiceDraft}
                  className="text-sm font-semibold underline underline-offset-2 hover:text-[#1C1917]"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => setVoiceNotice(null)}
                aria-label="Dismiss voice notice"
                className="rounded p-0.5 opacity-75 hover:opacity-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* Persistent gentle text-input fallback notice when browser lacks SpeechRecognition */}
        {!voiceSupported && !voiceNotice && (
          <p className="mb-2 text-sm text-[#78716C]">{VOICE_FALLBACK_NOTICE}</p>
        )}

        <label htmlFor="genie-chat-input" className="sr-only">
          Ask Genie what you would like to eat
        </label>
        <div className="flex w-full min-w-0 items-center gap-2 rounded-lg border border-[#E6E0D5] bg-white p-1.5 shadow-[0_2px_8px_rgba(28,25,23,0.05)] focus-within:border-[#C2410C]">
          <input
            ref={inputRef}
            id="genie-chat-input"
            type="text"
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              if (!e.target.value.trim() && voiceUsedForDraft) {
                setVoiceUsedForDraft(false);
                if (voiceNotice?.tone === 'review') setVoiceNotice(null);
              }
            }}
            placeholder={
              voiceListening
                ? 'Listening… speak naturally'
                : 'e.g. Order something spicy under ₹300, veg, no peanuts…'
            }
            disabled={streaming}
            aria-describedby="voice-privacy-hint"
            className="min-h-[46px] min-w-0 flex-1 bg-transparent px-3 py-2 text-base text-[#1C1917] placeholder:text-[#78716C] focus:outline-none"
          />
          <button
            type="button"
            onClick={handleToggleVoice}
            disabled={streaming || !voiceSupported}
            aria-pressed={voiceListening}
            aria-label={
              !voiceSupported
                ? 'Voice input unavailable in this browser — use text input'
                : voiceListening
                ? 'Stop voice input'
                : 'Start voice input'
            }
            title={
              !voiceSupported
                ? VOICE_FALLBACK_NOTICE
                : voiceListening
                ? 'Stop listening'
                : 'Speak your order request (review before sending)'
            }
            className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md border transition-colors ${
              voiceListening
                ? 'border-[#C2410C] bg-[#C2410C] text-white hover:bg-[#9A3412]'
                : voiceSupported
                ? 'border-[#E6E0D5] bg-[#FAF8F4] text-[#1C1917] hover:border-[#C2410C] hover:text-[#C2410C]'
                : 'cursor-not-allowed border-[#E6E0D5] bg-[#F2EFE9] text-[#A8A29E]'
            }`}
          >
            {voiceSupported ? (
              voiceListening ? (
                <MicOff className="h-[18px] w-[18px]" aria-hidden="true" />
              ) : (
                <Mic className="h-[18px] w-[18px]" aria-hidden="true" />
              )
            ) : (
              <MicOff className="h-[18px] w-[18px]" aria-hidden="true" />
            )}
          </button>
          <button
            type="submit"
            disabled={streaming || !input.trim()}
            aria-label="Send message to Genie"
            className="tg-btn-primary shrink-0 px-4 py-2.5 sm:px-5"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </div>
        <p id="voice-privacy-hint" className="mt-1.5 text-sm text-[#78716C]">
          {voiceUsedForDraft
            ? 'Review or edit transcript before sending. Orders require explicit confirmation.'
            : VOICE_PRIVACY_NOTE}
        </p>
        </div>
      </form>
    </div>
  );
}
