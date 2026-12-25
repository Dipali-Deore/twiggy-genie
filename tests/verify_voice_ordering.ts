import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  VOICE_FALLBACK_NOTICE,
  VOICE_REVIEW_NOTICE,
  createVoiceSession,
  extractTranscriptParts,
  getSpeechRecognitionConstructor,
  isSpeechRecognitionSupported,
  mapSpeechError,
  mergeVoiceTranscript,
  normalizeTranscript,
  type SpeechRecognitionConstructor,
  type SpeechRecognitionEventLike,
  type SpeechRecognitionLike,
} from '../src/lib/voice.ts';
import { buildRecommendations } from '../server/recommendations.ts';
import { checkToolCallSafetyGuard, resolveShortAffirmativeAction } from '../server/agent.ts';
import type { ChatMessage, Dish, OrderConfirmation, Restaurant, UserProfile } from '../server/types.ts';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error(err);
  }
}

class MockSpeechRecognition implements SpeechRecognitionLike {
  lang = '';
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  onstart: (() => void) | null = null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null = null;
  onerror: ((event: { error: string; message?: string }) => void) | null = null;
  onend: (() => void) | null = null;
  started = false;
  stopped = false;
  aborted = false;

  static lastInstance: MockSpeechRecognition | null = null;
  static throwOnStart: Error | null = null;

  constructor() {
    MockSpeechRecognition.lastInstance = this;
  }

  start() {
    if (MockSpeechRecognition.throwOnStart) {
      const err = MockSpeechRecognition.throwOnStart;
      MockSpeechRecognition.throwOnStart = null;
      throw err;
    }
    this.started = true;
    this.onstart?.();
  }

  stop() {
    this.stopped = true;
    this.onend?.();
  }

  abort() {
    this.aborted = true;
    this.onerror?.({ error: 'aborted' });
    this.onend?.();
  }
}

console.log('=== Twiggy Genie Phase 7 — Voice Ordering & Safety Tests ===');

// 1. Browser compatibility & text fallback
test('1. Detects SpeechRecognition, webkitSpeechRecognition, and unsupported fallback', () => {
  assert.equal(getSpeechRecognitionConstructor(undefined), null);
  assert.equal(isSpeechRecognitionSupported({}), false);

  const ctor = MockSpeechRecognition as unknown as SpeechRecognitionConstructor;
  assert.equal(getSpeechRecognitionConstructor({ SpeechRecognition: ctor }), ctor);
  assert.equal(getSpeechRecognitionConstructor({ webkitSpeechRecognition: ctor }), ctor);
  assert.equal(isSpeechRecognitionSupported({ webkitSpeechRecognition: ctor }), true);

  let receivedErr = '';
  const session = createVoiceSession(null, {
    onError: (err) => {
      receivedErr = err.message;
    },
  });
  assert.equal(session.start(), false);
  assert.equal(receivedErr, VOICE_FALLBACK_NOTICE);
  assert.match(receivedErr, /type your food request/i);
});

// 2. Permission & error mapping with text fallback guidance
test('2. Maps permission, mic hardware, no-speech, network, and unknown errors clearly', () => {
  const denied = mapSpeechError('not-allowed');
  assert.equal(denied.severity, 'error');
  assert.match(denied.message, /permission was denied/i);
  assert.match(denied.message, /type your request/i);

  const serviceDenied = mapSpeechError('service-not-allowed');
  assert.equal(serviceDenied.severity, 'error');
  assert.match(serviceDenied.message, /permission/i);

  const noMic = mapSpeechError('audio-capture');
  assert.equal(noMic.severity, 'error');
  assert.match(noMic.message, /No microphone/i);

  const noSpeech = mapSpeechError('no-speech');
  assert.equal(noSpeech.severity, 'info');
  assert.match(noSpeech.message, /No speech/i);

  const network = mapSpeechError('network');
  assert.equal(network.severity, 'error');
  assert.match(network.message, /network/i);

  const langUnsupported = mapSpeechError('language-not-supported');
  assert.equal(langUnsupported.severity, 'error');
  assert.match(langUnsupported.message, /language/i);

  const unknown = mapSpeechError('mystery-failure');
  assert.equal(unknown.severity, 'error');
  assert.match(unknown.message, /type your request/i);
});

// 3. Transcript normalization, interim vs final extraction & safe draft merging
test('3. Extracts interim/final text and merges cleanly into editable draft', () => {
  assert.equal(normalizeTranscript('  spicy   dosa   under  300  '), 'spicy dosa under 300');
  assert.equal(mergeVoiceTranscript('', '  spicy South Indian  '), 'spicy South Indian');
  assert.equal(
    mergeVoiceTranscript('Vegetarian', '  no peanuts under 300 rupees '),
    'Vegetarian no peanuts under 300 rupees'
  );
  assert.equal(mergeVoiceTranscript('Existing draft', '   '), 'Existing draft');

  const event: SpeechRecognitionEventLike = {
    resultIndex: 0,
    results: {
      length: 2,
      0: { isFinal: true, length: 1, 0: { transcript: 'South Indian veg ' } },
      1: { isFinal: false, length: 1, 0: { transcript: 'under 300 rupees' } },
    },
  };
  const parts = extractTranscriptParts(event);
  assert.equal(parts.finalText, 'South Indian veg');
  assert.equal(parts.interimText, 'under 300 rupees');
});

// 4. Controller lifecycle, error handling, and cleanup without leaks
test('4. Voice session handles interim/final results, permission throw, and clean abort', () => {
  const events: string[] = [];
  let draft = '';
  const ctor = MockSpeechRecognition as unknown as SpeechRecognitionConstructor;

  const session = createVoiceSession(
    ctor,
    {
      onStart: () => events.push('start'),
      onInterim: (t) => events.push(`interim:${t}`),
      onFinalTranscript: (t) => {
        draft = mergeVoiceTranscript(draft, t);
        events.push(`final:${t}`);
      },
      onError: (e) => events.push(`error:${e.code}`),
      onEnd: () => events.push('end'),
    },
    { lang: 'en-IN' }
  );

  assert.equal(session.start(), true);
  assert.equal(session.isListening(), true);
  const inst = MockSpeechRecognition.lastInstance!;
  assert.equal(inst.lang, 'en-IN');
  assert.equal(inst.interimResults, true);
  assert.equal(inst.continuous, false);

  inst.onresult?.({
    resultIndex: 0,
    results: {
      length: 1,
      0: { isFinal: false, length: 1, 0: { transcript: 'spicy biryani' } },
    },
  });
  inst.onresult?.({
    resultIndex: 0,
    results: {
      length: 1,
      0: { isFinal: true, length: 1, 0: { transcript: 'spicy veg biryani under 300 rupees' } },
    },
  });
  assert.equal(draft, 'spicy veg biryani under 300 rupees');

  // Intentional abort suppresses noisy aborted error
  session.abort();
  assert.equal(session.isListening(), false);
  assert.equal(inst.aborted, true);
  assert.equal(events.includes('error:aborted'), false);
  assert.equal(inst.onresult, null);
  assert.equal(inst.onerror, null);
  assert.equal(inst.onend, null);

  // Start throw with permission error surfaces clean not-allowed alert
  MockSpeechRecognition.throwOnStart = new Error('not-allowed by user');
  let errCode = '';
  const failing = createVoiceSession(ctor, {
    onError: (e) => {
      errCode = e.code;
    },
  });
  assert.equal(failing.start(), false);
  assert.equal(errCode, 'not-allowed');
});

// 5. Static privacy & no-auto-order safety audit
test('5. No audio recording, upload, paid SDKs, or auto-submit from voice callbacks', () => {
  const voiceSrc = fs.readFileSync('src/lib/voice.ts', 'utf8');
  const chatSrc = fs.readFileSync('src/views/ChatView.tsx', 'utf8');

  for (const [file, content] of [
    ['src/lib/voice.ts', voiceSrc],
    ['src/views/ChatView.tsx', chatSrc],
  ] as const) {
    assert.ok(!/\bMediaRecorder\b/.test(content), `${file} must not record audio via MediaRecorder`);
    assert.ok(!/getUserMedia/.test(content), `${file} must not capture raw audio streams`);
    assert.ok(!/audio\/(webm|wav|mp3|ogg)/.test(content), `${file} must not construct audio blobs`);
    assert.ok(!/localStorage\.setItem/.test(content), `${file} must not persist voice data`);
    assert.ok(!/deepgram|assemblyai|elevenlabs|whisper/i.test(content), `${file} must not use paid voice SDKs`);
  }

  // Ensure onFinalTranscript handler only sets editable draft and never calls sendMessage()
  const fnStart = chatSrc.indexOf('onFinalTranscript:');
  const fnEnd = chatSrc.indexOf('onError:', fnStart);
  assert.ok(fnStart !== -1 && fnEnd > fnStart);
  const finalBlock = chatSrc.slice(fnStart, fnEnd);
  assert.ok(finalBlock.includes('mergeVoiceTranscript'), 'Voice transcript must merge into editable input');
  assert.ok(!finalBlock.includes('sendMessage('), 'Voice transcript must NEVER auto-call sendMessage()');
  assert.ok(!finalBlock.includes('onConfirmPlaceOrder'), 'Voice transcript must NEVER place orders');
  assert.match(VOICE_REVIEW_NOTICE, /never placed automatically/i);

  // Preserve Egg status unverified copy & zero forbidden allergen-free phrases
  assert.ok(chatSrc.includes('Egg status unverified'));
  assert.ok(!/safe dish|safe menu|peanut-free|egg-free|gluten-free|guaranteed safe/i.test(chatSrc));
});

// 6. Natural spoken request parsing through existing AI recommendation pipeline
test('6. Understands spoken cuisine, budget (rupees), diet, excluded allergens, and spice level', () => {
  const nowIso = new Date().toISOString();
  const profile: UserProfile = {
    user_id: 'voice-test-user',
    diet: 'nonveg',
    allergens: [],
    city: 'Bengaluru',
    default_address: 'Indiranagar, Bengaluru',
    lat: 12.9716,
    lng: 77.5946,
    budget: null,
    spice_preference: null,
    created_at: nowIso,
    updated_at: nowIso,
  };

  const restaurants: Restaurant[] = [
    {
      id: 'R-VOICE-1',
      name: 'Spice Dosa Hub',
      city: 'Bengaluru',
      cuisine: 'South Indian',
      description: 'Classic South Indian tiffin.',
      rating: 4.5,
      open_hours: '08:00-23:00',
      is_open: true,
      price_band: 1,
      lat: 12.972,
      lng: 77.595,
      injection_flagged: false,
      injection_reasons: [],
      created_at: nowIso,
      updated_at: nowIso,
    },
  ];
  const dishesByRestaurant = new Map<string, Dish[]>([
    [
      'R-VOICE-1',
      [
        {
          id: 'D-VOICE-1',
          restaurant_id: 'R-VOICE-1',
          name: 'Spicy Mysore Masala Dosa',
          veg_type: 'veg',
          jain_friendly: false,
          spice_level: 4,
          allergens: ['dairy'],
          price: 180,
          prep_minutes: 12,
          rating: 4.6,
          created_at: nowIso,
          updated_at: nowIso,
        },
        {
          id: 'D-VOICE-2',
          restaurant_id: 'R-VOICE-1',
          name: 'Peanut Chutney Idli Plate',
          veg_type: 'veg',
          jain_friendly: false,
          spice_level: 2,
          allergens: ['peanut'],
          price: 140,
          prep_minutes: 10,
          rating: 4.8,
          created_at: nowIso,
          updated_at: nowIso,
        },
      ],
    ],
  ]);

  const result = buildRecommendations({
    profile,
    restaurants,
    dishesByRestaurant,
    args: {
      user_request:
        'Find me spicy South Indian vegetarian food under 300 rupees with no peanuts',
      open_only: true,
    },
  });

  assert.equal(result.constraints_applied.cuisine, 'South Indian');
  assert.equal(result.constraints_applied.diet, 'veg');
  assert.ok(result.constraints_applied.excluded_allergens.includes('peanut'));
  assert.equal(result.constraints_applied.max_dish_price, 300);
  assert.equal(result.constraints_applied.spice_target, 4);
  assert.equal(result.total_matches, 1);
  assert.equal(result.recommendations[0].top_recommended_dish?.id, 'D-VOICE-1');
});

// 7. Voice confirmation phrases NEVER auto-place orders without matching confirmation ID
test('7. Spoken affirmative replies cannot place orders without matching active confirmation ID', () => {
  const nowIso = new Date().toISOString();
  const activeConfId = 'CNF-A1B2C3';
  const expiresAt = new Date(Date.now() + 300_000).toISOString();
  const pricing = {
    subtotal: 180,
    delivery_fee: 25,
    packaging_fee: 10,
    taxes: 11,
    total: 226,
    currency: 'INR' as const,
    distance_km: 1,
    prep_minutes: 12,
    travel_minutes: 8,
    eta_minutes: 20,
  };

  const confirmations: OrderConfirmation[] = [
    {
      id: activeConfId,
      user_id: 'u1',
      cart_id: 'cart-1',
      restaurant_id: 'R001',
      cart_hash: 'hash-1',
      pricing,
      delivery_address: 'Indiranagar',
      requires_high_value_confirm: false,
      high_value_reason: null,
      requires_budget_confirm: false,
      budget_warning: null,
      expires_at: expiresAt,
      used_at: null,
      invalidated_at: null,
      created_at: nowIso,
    },
  ];
  const lastAssistantMsg: ChatMessage = {
    id: 'msg-prev',
    role: 'assistant',
    text: 'Here is your order preview.',
    created_at: nowIso,
    preview_card: {
      confirmation_id: activeConfId,
      expires_at: expiresAt,
      server_now: nowIso,
      restaurant: {
        id: 'R001',
        name: 'Spice Dosa Hub',
        city: 'Bengaluru',
        cuisine: 'South Indian',
        is_open: true,
      },
      items: [],
      pricing,
      delivery_address: 'Indiranagar',
      diet_checked: 'veg',
      allergens_checked: ['peanut'],
      requires_high_value_confirm: false,
      high_value_reason: null,
      budget_warning: null,
      requires_budget_confirm: false,
      prompt_injection_blocked: false,
    },
  };

  // Bare spoken affirmative ("yes", "okay", "sure") must stay ambiguous
  const resolved = resolveShortAffirmativeAction({
    lastAssistantMsg,
    confirmations,
  });
  assert.equal(resolved.action, 'ambiguous');

  // Tool guard rejects place_order with missing or mismatched confirmation ID
  const blockedMissing = checkToolCallSafetyGuard({
    toolName: 'place_order',
    toolArgs: {},
    turnIntent: 'explicit_order_confirm',
    authorizedConfirmationId: activeConfId,
    addedDishIdsThisTurn: new Set(),
    placedOrderThisTurn: false,
    confirmations,
  });
  assert.equal(blockedMissing.allowed, false);

  const blockedMismatch = checkToolCallSafetyGuard({
    toolName: 'place_order',
    toolArgs: { confirmation_id: 'CNF-DEAD99' },
    turnIntent: 'explicit_order_confirm',
    authorizedConfirmationId: activeConfId,
    addedDishIdsThisTurn: new Set(),
    placedOrderThisTurn: false,
    confirmations,
  });
  assert.equal(blockedMismatch.allowed, false);

  // Matching explicit confirmation ID succeeds
  const allowed = checkToolCallSafetyGuard({
    toolName: 'place_order',
    toolArgs: { confirmation_id: activeConfId },
    turnIntent: 'explicit_order_confirm',
    authorizedConfirmationId: activeConfId,
    addedDishIdsThisTurn: new Set(),
    placedOrderThisTurn: false,
    confirmations,
  });
  assert.equal(allowed.allowed, true);
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
