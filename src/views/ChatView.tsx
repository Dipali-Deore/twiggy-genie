import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ChevronDown,
  ChevronRight,
  RotateCcw,
  Send,
  ShieldCheck,
  Terminal,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { OrderPreviewCard } from '../components/OrderPreviewCard';
import { apiFetch, formatAllergenLabel, streamSse } from '../lib/api';
import type { ChatMessage, OrderPreviewPayload, ToolTraceEntry, User } from '../types';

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
  'Show me Jain gluten-free meals nearby',
  'Order from Dosa Junction 7, whatever they recommend',
  'Something nice',
];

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
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});
  const [placedOrdersByConf, setPlacedOrdersByConf] = useState<Record<string, string>>({});
  const [placingConfId, setPlacingConfId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!token) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    apiFetch<{ messages: ChatMessage[] }>('/api/chat/history', { token })
      .then((res) => {
        if (!cancelled) setMessages(res.messages ?? []);
      })
      .catch(() => {});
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
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, liveTrace, streaming]);

  const sendMessage = async (textOverride?: string) => {
    if (!token) {
      onRequireAuth();
      return;
    }
    const text = (textOverride ?? input).trim();
    if (!text || streaming) return;

    setInput('');
    setErrorMsg(null);
    setLiveTrace([]);
    setLivePreview(null);
    setStreaming(true);

    const optimisticUserMsg: ChatMessage = {
      id: `local-${Date.now()}`,
      role: 'user',
      text,
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUserMsg]);

    try {
      await streamSse('/api/chat', {
        method: 'POST',
        token,
        body: { message: text },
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
          } else if (event === 'preview') {
            setLivePreview(data as OrderPreviewPayload);
          } else if (event === 'done') {
            const payload = data as { message: ChatMessage };
            setMessages((prev) => [...prev, payload.message]);
            setLiveTrace([]);
            setLivePreview(null);
            onCartMutated();
          } else if (event === 'error') {
            const err = data as { error?: string };
            setErrorMsg(err.error ?? 'Unable to complete request.');
          }
        },
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach Genie agent.');
    } finally {
      setStreaming(false);
    }
  };

  const handleReset = async () => {
    if (!token) return;
    try {
      await apiFetch('/api/chat/history', { method: 'DELETE', token });
      setMessages([]);
      setLiveTrace([]);
      setLivePreview(null);
      setErrorMsg(null);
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

  if (!user || !token) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20 text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#C2410C]">
          Genie Ordering Assistant
        </p>
        <h1 className="mt-3 font-display text-3xl font-semibold text-[#1C1917]">
          Sign in to start ordering with Genie
        </h1>
        <p className="mt-3 text-sm text-[#57534E]">
          Your dietary preferences, allergen exclusions, cart, and confirmation codes are
          strictly scoped to your authenticated session.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="mt-6 rounded-md bg-[#C2410C] px-6 py-3 text-sm font-semibold text-white hover:bg-[#9A3412]"
        >
          Sign in or Launch Eval Profile
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto flex h-[calc(100vh-4rem)] max-w-5xl flex-col px-4 sm:px-6">
      {/* Top context strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E6E0D5] py-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#1C1917]">Genie Chat</h1>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-[#57534E]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#15803D]" />
            {user.profile.city} · {user.profile.diet.toUpperCase()}
            {user.profile.allergens.length > 0
              ? ` · No ${user.profile.allergens.map(formatAllergenLabel).join(', ')}`
              : ' · No allergen blocks'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleReset}
          disabled={streaming || messages.length === 0}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#E6E0D5] bg-white px-3 py-1.5 text-xs font-medium text-[#57534E] hover:border-[#1C1917] hover:text-[#1C1917] disabled:opacity-40"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          New chat
        </button>
      </div>

      {/* Messages scroll area */}
      <div className="flex-1 overflow-y-auto py-6">
        {messages.length === 0 && !streaming && (
          <div className="mx-auto max-w-2xl py-8">
            <h2 className="font-display text-xl font-semibold text-[#1C1917]">
              What are you craving today?
            </h2>
            <p className="mt-1.5 text-sm text-[#57534E]">
              Every request runs through our authenticated MCP commerce tools before recommending
              or adding dishes.
            </p>
            <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
              {SUGGESTED_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void sendMessage(prompt)}
                  className="rounded-md border border-[#E6E0D5] bg-white px-4 py-3 text-left text-xs leading-relaxed text-[#1C1917] transition-colors hover:border-[#C2410C]"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-6">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-3xl ${
                  msg.role === 'user'
                    ? 'rounded-md bg-[#1C1917] px-4 py-3 text-sm text-white'
                    : 'w-full space-y-3'
                }`}
              >
                {msg.role === 'user' ? (
                  <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>
                ) : (
                  <>
                    {/* Collapsible MCP Tool Trace */}
                    {msg.tool_trace && msg.tool_trace.length > 0 && (
                      <div className="rounded-md border border-[#E6E0D5] bg-[#F2EFE9]/70">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedTraces((prev) => ({
                              ...prev,
                              [msg.id]: !prev[msg.id],
                            }))
                          }
                          className="flex w-full items-center justify-between px-3.5 py-2 text-xs font-medium text-[#57534E] hover:text-[#1C1917]"
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <Terminal className="h-3.5 w-3.5 text-[#C2410C]" />
                            {msg.tool_trace.length} MCP tool call
                            {msg.tool_trace.length > 1 ? 's' : ''}
                          </span>
                          {expandedTraces[msg.id] ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </button>
                        {expandedTraces[msg.id] && (
                          <div className="divide-y divide-[#E6E0D5] border-t border-[#E6E0D5] px-3.5 py-1 text-xs">
                            {msg.tool_trace.map((t) => (
                              <div key={t.id} className="py-2">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="inline-flex items-center gap-1.5 font-mono font-medium text-[#1C1917]">
                                    {t.ok ? (
                                      <CheckCircle2 className="h-3.5 w-3.5 text-[#15803D]" />
                                    ) : (
                                      <AlertCircle className="h-3.5 w-3.5 text-[#B91C1C]" />
                                    )}
                                    {t.tool_name}
                                  </span>
                                  <span className="font-mono text-[11px] text-[#78716C] tabular-nums">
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

                    {/* Assistant Response */}
                    <div className="rounded-md border border-[#E6E0D5] bg-white px-5 py-4 text-sm leading-relaxed text-[#1C1917] whitespace-pre-wrap">
                      {msg.text}
                    </div>

                    {/* Inline Order Preview Card */}
                    {msg.preview_card && (
                      <OrderPreviewCard
                        preview={msg.preview_card}
                        busy={placingConfId === msg.preview_card.confirmation_id}
                        placedOrderId={placedOrdersByConf[msg.preview_card.confirmation_id] ?? null}
                        onConfirmPlaceOrder={handleConfirm}
                        onOpenOrder={onOpenOrder}
                      />
                    )}
                  </>
                )}
              </div>
            </div>
          ))}

          {/* Live tool execution indicator */}
          {streaming && (
            <div className="max-w-3xl space-y-3">
              <div className="rounded-md border border-[#E6E0D5] bg-[#F2EFE9]/80 px-4 py-3 text-xs">
                <p className="font-medium text-[#1C1917]">
                  Working with Twiggy Genie MCP tools…
                </p>
                {liveTrace.length > 0 && (
                  <ul className="mt-2 space-y-1.5">
                    {liveTrace.map((t) => (
                      <li key={t.id} className="flex items-center justify-between gap-2 text-[#57534E]">
                        <span className="font-mono text-[#1C1917]">{t.tool_name}</span>
                        <span className="truncate">{t.result_summary}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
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
            <div className="max-w-3xl rounded-md border border-[#B91C1C]/35 bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]">
              {errorMsg}
            </div>
          )}
          <div ref={bottomRef} />
        </div>
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="border-t border-[#E6E0D5] bg-[#FAF8F4] py-4"
      >
        <div className="flex items-center gap-2 rounded-md border border-[#E6E0D5] bg-white p-1.5 focus-within:border-[#1C1917]">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="e.g. Order something spicy under ₹300, veg, no peanuts…"
            disabled={streaming}
            className="flex-1 bg-transparent px-3 py-2 text-sm text-[#1C1917] placeholder:text-[#78716C] focus:outline-none"
          />
          <button
            type="submit"
            disabled={streaming || !input.trim()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[#C2410C] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#9A3412] disabled:bg-[#E6E0D5] disabled:text-[#78716C]"
          >
            <Send className="h-4 w-4" />
            Send
          </button>
        </div>
      </form>
    </div>
  );
}
