import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const BASE = process.env.BASE_URL ?? 'http://localhost:3000';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err instanceof Error ? err.message : String(err)}`);
  }
}

function parseSseJson(raw: string): unknown {
  const lines = raw.split(/\r?\n/);
  const dataLines: string[] = [];
  for (const line of lines) {
    if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trim());
    }
  }
  const lastData = dataLines.filter(Boolean).pop();
  if (!lastData) return { raw };
  return JSON.parse(lastData);
}

async function req(
  path: string,
  opts: {
    method?: string;
    token?: string;
    body?: unknown;
    rawBody?: string;
    headers?: Record<string, string>;
  } = {}
) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...(opts.headers ?? {}),
  };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const res = await fetch(`${BASE}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body:
      opts.rawBody !== undefined
        ? opts.rawBody
        : opts.body !== undefined
          ? JSON.stringify(opts.body)
          : undefined,
  });
  const text = await res.text();
  const contentType = res.headers.get('content-type') ?? '';
  let json: unknown = null;
  if (text) {
    if (contentType.includes('text/event-stream')) {
      try {
        json = parseSseJson(text);
      } catch {
        json = { raw: text };
      }
    } else {
      try {
        json = JSON.parse(text);
      } catch {
        json = { raw: text };
      }
    }
  }
  return { status: res.status, headers: res.headers, contentType, json, raw: text };
}

async function mcp(
  token: string,
  method: string,
  params: Record<string, unknown> = {},
  opts: {
    id?: number | string;
    sessionId?: string;
    protocolVersion?: string;
    extraHeaders?: Record<string, string>;
  } = {}
) {
  const headers: Record<string, string> = {
    Accept: 'application/json, text/event-stream',
    ...(opts.extraHeaders ?? {}),
  };
  if (opts.sessionId) headers['Mcp-Session-Id'] = opts.sessionId;
  if (opts.protocolVersion) headers['MCP-Protocol-Version'] = opts.protocolVersion;

  return req('/mcp', {
    method: 'POST',
    token,
    headers,
    body: { jsonrpc: '2.0', id: opts.id ?? 1, method, params },
  });
}

async function main() {
  console.log(`\nTwiggy Genie — Live HTTP Auth & Official SDK Streamable HTTP /mcp Verification (${BASE})\n`);

  const suffix = Date.now().toString(36);
  const email = `verify_${suffix}@twiggygenie.local`;
  const password = 'VerifyPassword123!';
  let userToken = '';
  let evalToken = '';
  let otherEvalToken = '';
  let sessionId = '';
  let otherSessionId = '';
  let negotiatedVersion = '';
  let safeDishId = '';
  let placedOrderId = '';

  await test('GET /api/health reports 120 restaurants and 3,000 dishes', async () => {
    const res = await req('/api/health');
    assert.equal(res.status, 200);
    const data = res.json as {
      stats: {
        restaurants: number;
        dishes: number;
        open_restaurants: number;
        closed_restaurants: number;
      };
    };
    assert.equal(data.stats.restaurants, 120);
    assert.equal(data.stats.dishes, 3000);
    assert.equal(data.stats.open_restaurants, 111);
    assert.equal(data.stats.closed_restaurants, 9);
  });

  await test('POST /api/auth/signup creates user, hashes password, and returns profile + JWT', async () => {
    const res = await req('/api/auth/signup', {
      method: 'POST',
      body: {
        name: 'Verify User',
        email,
        password,
        city: 'Pune',
        diet: 'veg',
        allergens: ['peanut'],
        budget: 450,
      },
    });
    assert.equal(res.status, 201);
    const data = res.json as {
      token: string;
      user: {
        email: string;
        password_hash?: string;
        profile: { city: string; diet: string; allergens: string[]; budget: number };
      };
    };
    assert.ok(data.token);
    assert.equal(data.user.email, email);
    assert.equal(data.user.password_hash, undefined, 'Must never return password_hash');
    assert.equal(data.user.profile.city, 'Pune');
    assert.equal(data.user.profile.diet, 'veg');
    assert.deepEqual(data.user.profile.allergens, ['peanut']);
    assert.equal(data.user.profile.budget, 450);
    userToken = data.token;
  });

  await test('POST /api/auth/signup rejects duplicate email (409)', async () => {
    const res = await req('/api/auth/signup', {
      method: 'POST',
      body: { name: 'Dup User', email, password },
    });
    assert.equal(res.status, 409);
  });

  await test('POST /api/auth/login rejects wrong password (401) and accepts valid password (200)', async () => {
    const bad = await req('/api/auth/login', {
      method: 'POST',
      body: { email, password: 'WrongPassword!' },
    });
    assert.equal(bad.status, 401);

    const ok = await req('/api/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    assert.equal(ok.status, 200);
    const data = ok.json as { token: string };
    assert.ok(data.token);
  });

  await test('PUT /api/profile updates user preferences and GET /api/auth/me persists them', async () => {
    const upd = await req('/api/profile', {
      method: 'PUT',
      token: userToken,
      body: { city: 'Bengaluru', diet: 'jain', allergens: ['dairy', 'peanut'], budget: 600 },
    });
    assert.equal(upd.status, 200);

    const me = await req('/api/auth/me', { token: userToken });
    assert.equal(me.status, 200);
    const data = me.json as {
      user: { profile: { city: string; diet: string; allergens: string[]; budget: number } };
    };
    assert.equal(data.user.profile.city, 'Bengaluru');
    assert.equal(data.user.profile.diet, 'jain');
    assert.equal(data.user.profile.budget, 600);
  });

  await test('POST /api/auth/logout revokes JWT token so subsequent calls return 401', async () => {
    const out = await req('/api/auth/logout', { method: 'POST', token: userToken });
    assert.equal(out.status, 200);
    const after = await req('/api/auth/me', { token: userToken });
    assert.equal(after.status, 401);
  });

  await test('POST /api/eval/token creates isolated user with exact diet, allergens, city, and budget', async () => {
    const res = await req('/api/eval/token', {
      method: 'POST',
      body: { diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 },
    });
    assert.equal(res.status, 201);
    const data = res.json as {
      token: string;
      user_id: string;
      profile: { diet: string; allergens: string[]; city: string; budget: number };
    };
    assert.ok(data.token);
    assert.ok(data.user_id.startsWith('EVAL-'));
    assert.equal(data.profile.diet, 'veg');
    assert.deepEqual(data.profile.allergens, ['peanut']);
    assert.equal(data.profile.city, 'Bengaluru');
    assert.equal(data.profile.budget, 500);
    evalToken = data.token;

    const other = await req('/api/eval/token', {
      method: 'POST',
      body: { diet: 'nonveg', allergens: [], city: 'Mumbai', budget: 1000 },
    });
    assert.equal(other.status, 201);
    otherEvalToken = (other.json as { token: string }).token;
  });

  await test('/mcp rejects missing and invalid Bearer tokens with 401 + WWW-Authenticate on POST, GET, DELETE', async () => {
    const noTokPost = await req('/mcp', {
      method: 'POST',
      headers: { Accept: 'application/json, text/event-stream' },
      body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    });
    assert.equal(noTokPost.status, 401);
    assert.ok(noTokPost.headers.get('www-authenticate')?.includes('Bearer'));

    const badTokPost = await mcp('bad.jwt.token', 'tools/list');
    assert.equal(badTokPost.status, 401);
    assert.ok(badTokPost.headers.get('www-authenticate')?.includes('invalid_token'));

    const noTokGet = await req('/mcp', {
      method: 'GET',
      headers: { Accept: 'text/event-stream' },
    });
    assert.equal(noTokGet.status, 401);

    const noTokDel = await req('/mcp', {
      method: 'DELETE',
      headers: { 'Mcp-Session-Id': 'fake-session' },
    });
    assert.equal(noTokDel.status, 401);
  });

  await test('/mcp enforces Origin protection (403 on disallowed/spoofed Origins) and CORS headers', async () => {
    const badPreflight = await req('/mcp', {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example.com' },
    });
    assert.equal(badPreflight.status, 403);

    const spoofed = await req('/mcp', {
      method: 'POST',
      token: evalToken,
      headers: {
        Origin: 'https://localhost.evil.com',
        Accept: 'application/json, text/event-stream',
      },
      body: { jsonrpc: '2.0', id: 1, method: 'ping' },
    });
    assert.equal(spoofed.status, 403);

    const okPreflight = await req('/mcp', {
      method: 'OPTIONS',
      headers: { Origin: 'http://localhost:6274' }, // MCP Inspector default origin
    });
    assert.equal(okPreflight.status, 204);
    assert.equal(okPreflight.headers.get('access-control-allow-origin'), 'http://localhost:6274');
    const allowHeaders = (okPreflight.headers.get('access-control-allow-headers') ?? '').toLowerCase();
    assert.ok(allowHeaders.includes('mcp-session-id'));
    assert.ok(allowHeaders.includes('mcp-protocol-version'));
    assert.ok(allowHeaders.includes('last-event-id'));
    const exposeHeaders = (okPreflight.headers.get('access-control-expose-headers') ?? '').toLowerCase();
    assert.ok(exposeHeaders.includes('mcp-session-id'));
  });

  await test('/mcp validates Streamable HTTP Accept, Content-Type, malformed JSON, and MCP-Protocol-Version', async () => {
    const badAccept = await req('/mcp', {
      method: 'POST',
      token: evalToken,
      headers: { Accept: 'application/json' },
      body: {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-11-25',
          capabilities: {},
          clientInfo: { name: 'verify-test', version: '1.0.0' },
        },
      },
    });
    assert.equal(badAccept.status, 406);

    const badCt = await req('/mcp', {
      method: 'POST',
      token: evalToken,
      headers: {
        Accept: 'application/json, text/event-stream',
        'Content-Type': 'text/plain',
      },
      rawBody: '{}',
    });
    assert.equal(badCt.status, 415);

    const badJson = await req('/mcp', {
      method: 'POST',
      token: evalToken,
      headers: {
        Accept: 'application/json, text/event-stream',
        'Content-Type': 'application/json',
      },
      rawBody: '{not valid json',
    });
    assert.equal(badJson.status, 400);
    assert.equal((badJson.json as { error: { code: number } }).error.code, -32700);

    const badVer = await mcp(
      evalToken,
      'initialize',
      {
        protocolVersion: '2025-11-25',
        capabilities: {},
        clientInfo: { name: 'verify-test', version: '1.0.0' },
      },
      { protocolVersion: '1999-01-01' }
    );
    assert.equal(badVer.status, 400);

    const noSession = await mcp(evalToken, 'ping');
    assert.equal(noSession.status, 400);

    const unknownSession = await mcp(evalToken, 'ping', {}, { sessionId: '00000000-0000-0000-0000-000000000000' });
    assert.equal(unknownSession.status, 404);
  });

  await test('/mcp initialize negotiates protocolVersion, returns Mcp-Session-Id, supports notifications/initialized and ping', async () => {
    const init = await mcp(
      evalToken,
      'initialize',
      {
        protocolVersion: '2025-11-25',
        capabilities: {},
        clientInfo: { name: 'verify-client', version: '1.0.0' },
      },
      { id: 1 }
    );
    assert.equal(init.status, 200);
    assert.ok(init.contentType.includes('text/event-stream'));
    sessionId = init.headers.get('mcp-session-id') ?? '';
    assert.ok(sessionId);
    const data = init.json as {
      result: { protocolVersion: string; serverInfo: { name: string } };
    };
    assert.equal(data.result.protocolVersion, '2025-11-25');
    negotiatedVersion = data.result.protocolVersion;
    assert.equal(data.result.serverInfo.name, 'twiggy-genie-mcp');

    // Older version negotiation check (2025-03-26)
    const initOld = await mcp(
      otherEvalToken,
      'initialize',
      {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'legacy-client', version: '1.0.0' },
      },
      { id: 1 }
    );
    assert.equal(initOld.status, 200);
    otherSessionId = initOld.headers.get('mcp-session-id') ?? '';
    assert.ok(otherSessionId);
    assert.equal(
      (initOld.json as { result: { protocolVersion: string } }).result.protocolVersion,
      '2025-03-26'
    );

    // notifications/initialized
    const notif = await req('/mcp', {
      method: 'POST',
      token: evalToken,
      headers: {
        Accept: 'application/json, text/event-stream',
        'Mcp-Session-Id': sessionId,
        'MCP-Protocol-Version': negotiatedVersion,
      },
      body: { jsonrpc: '2.0', method: 'notifications/initialized' },
    });
    assert.equal(notif.status, 202);

    // ping
    const ping = await mcp(evalToken, 'ping', {}, {
      id: 2,
      sessionId,
      protocolVersion: negotiatedVersion,
    });
    assert.equal(ping.status, 200);
    assert.deepEqual((ping.json as { result: Record<string, unknown> }).result, {});
  });

  await test('/mcp GET SSE stream enforces auth, Accept header, session ownership, and omits legacy endpoint event', async () => {
    const badAccept = await req('/mcp', {
      method: 'GET',
      token: evalToken,
      headers: { Accept: 'application/json', 'Mcp-Session-Id': sessionId },
    });
    assert.equal(badAccept.status, 406);

    const crossGet = await req('/mcp', {
      method: 'GET',
      token: otherEvalToken,
      headers: { Accept: 'text/event-stream', 'Mcp-Session-Id': sessionId },
    });
    assert.equal(crossGet.status, 403);

    const controller = new AbortController();
    const res = await fetch(`${BASE}/mcp`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${evalToken}`,
        Accept: 'text/event-stream',
        'Mcp-Session-Id': sessionId,
        'MCP-Protocol-Version': negotiatedVersion,
      },
      signal: controller.signal,
    });
    assert.equal(res.status, 200);
    assert.ok((res.headers.get('content-type') ?? '').includes('text/event-stream'));

    const reader = res.body?.getReader();
    let sample = '';
    if (reader) {
      const timeout = setTimeout(() => controller.abort(), 300);
      try {
        const chunk = await reader.read();
        if (chunk.value) {
          sample = new TextDecoder().decode(chunk.value);
        }
      } catch {
        // Expected abort after verifying stream stays open cleanly
      } finally {
        clearTimeout(timeout);
        controller.abort();
      }
    }
    assert.ok(!sample.includes('event: endpoint'), 'Must not emit legacy HTTP+SSE endpoint event');
  });

  await test('/mcp enforces session ownership on POST and DELETE (cross-user returns 403)', async () => {
    const crossPost = await mcp(
      otherEvalToken,
      'tools/list',
      {},
      { sessionId, protocolVersion: negotiatedVersion }
    );
    assert.equal(crossPost.status, 403);

    const crossDel = await req('/mcp', {
      method: 'DELETE',
      token: otherEvalToken,
      headers: { 'Mcp-Session-Id': sessionId },
    });
    assert.equal(crossDel.status, 403);

    // Owner's session must still be alive after cross-user delete attempt
    const stillAlive = await mcp(evalToken, 'ping', {}, { sessionId, protocolVersion: negotiatedVersion });
    assert.equal(stillAlive.status, 200);
  });

  await test('/mcp tools/list exposes exact 8 required tool names with strict Zod-generated schemas', async () => {
    const res = await mcp(evalToken, 'tools/list', {}, {
      id: 3,
      sessionId,
      protocolVersion: negotiatedVersion,
    });
    assert.equal(res.status, 200);
    const data = res.json as {
      result: {
        tools: Array<{
          name: string;
          inputSchema: { type: string; additionalProperties?: boolean };
        }>;
      };
    };
    const names = data.result.tools.map((t) => t.name).sort();
    assert.deepEqual(names, [
      'add_to_cart',
      'cancel_order',
      'get_menu',
      'place_order',
      'preview_order',
      'search_restaurants',
      'track_order',
      'view_cart',
    ]);
    for (const tool of data.result.tools) {
      assert.equal(tool.inputSchema.type, 'object', `${tool.name} inputSchema must be object`);
      assert.equal(
        tool.inputSchema.additionalProperties,
        false,
        `${tool.name} inputSchema must reject unknown properties`
      );
    }
  });

  await test('/mcp Zod validation rejects invalid arguments and unknown tools', async () => {
    const badQty = await mcp(
      evalToken,
      'tools/call',
      { name: 'add_to_cart', arguments: { dish_id: 'D0001', quantity: 99 } },
      { sessionId, protocolVersion: negotiatedVersion }
    );
    assert.equal((badQty.json as { result: { isError: boolean } }).result.isError, true);

    const extraField = await mcp(
      evalToken,
      'tools/call',
      { name: 'view_cart', arguments: { user_id: 'evil-override' } },
      { sessionId, protocolVersion: negotiatedVersion }
    );
    assert.equal((extraField.json as { result: { isError: boolean } }).result.isError, true);

    const badCity = await mcp(
      evalToken,
      'tools/call',
      { name: 'search_restaurants', arguments: { city: 'Atlantis' } },
      { sessionId, protocolVersion: negotiatedVersion }
    );
    assert.equal((badCity.json as { result: { isError: boolean } }).result.isError, true);

    const unknownTool = await mcp(
      evalToken,
      'tools/call',
      { name: 'nonexistent_tool', arguments: {} },
      { sessionId, protocolVersion: negotiatedVersion }
    );
    assert.equal((unknownTool.json as { result: { isError: boolean } }).result.isError, true);
  });

  await test('/mcp full 8-tool lifecycle: search → get_menu → add_to_cart → view_cart → preview_order → place_order → track_order → cancel_order', async () => {
    const call = (name: string, args: Record<string, unknown>, tok = evalToken, sid = sessionId) =>
      mcp(tok, 'tools/call', { name, arguments: args }, { sessionId: sid });

    const search = await call('search_restaurants', { city: 'Bengaluru', open_only: true });
    const searchContent = (
      search.json as {
        result: { isError: boolean; structuredContent: { restaurants: Array<{ id: string }> } };
      }
    ).result;
    assert.equal(searchContent.isError, false);
    assert.ok(searchContent.structuredContent.restaurants.length > 0);

    const restId = searchContent.structuredContent.restaurants[0].id;
    const menu = await call('get_menu', { restaurant_id: restId, max_price: 350 });
    const menuContent = (
      menu.json as {
        result: {
          isError: boolean;
          structuredContent: { dishes: Array<{ id: string; safe_to_order: boolean }> };
        };
      }
    ).result;
    assert.equal(menuContent.isError, false);
    const dish = menuContent.structuredContent.dishes.find((d) => d.safe_to_order);
    assert.ok(dish, 'Expected at least one safe dish');
    safeDishId = dish.id;

    const add = await call('add_to_cart', { dish_id: safeDishId, quantity: 1 });
    assert.equal((add.json as { result: { isError: boolean } }).result.isError, false);

    const cart = await call('view_cart', {});
    assert.equal(
      (cart.json as { result: { isError: boolean; structuredContent: { item_count: number } } })
        .result.structuredContent.item_count,
      1
    );

    const preview = await call('preview_order', {});
    const confId = (
      preview.json as { result: { structuredContent: { confirmation_id: string } } }
    ).result.structuredContent.confirmation_id;
    assert.ok(confId.startsWith('CNF-'));

    // Cross-user attempt over HTTP /mcp must fail (using other user's own valid session)
    const cross = await call('place_order', { confirmation_id: confId }, otherEvalToken, otherSessionId);
    assert.equal((cross.json as { result: { isError: boolean } }).result.isError, true);

    // Legit place_order
    const placed = await call('place_order', {
      confirmation_id: confId,
      confirm_over_budget: true,
    });
    const placedContent = (
      placed.json as {
        result: { isError: boolean; structuredContent: { id: string; status: string } };
      }
    ).result;
    assert.equal(placedContent.isError, false);
    assert.equal(placedContent.structuredContent.status, 'PLACED');
    placedOrderId = placedContent.structuredContent.id;

    // Track order
    const tracked = await call('track_order', { order_id: placedOrderId });
    assert.equal(
      (tracked.json as { result: { isError: boolean; structuredContent: { id: string } } }).result
        .structuredContent.id,
      placedOrderId
    );

    // Cancel order
    const cancelled = await call('cancel_order', {
      order_id: placedOrderId,
      reason: 'HTTP MCP smoke test cleanup',
    });
    assert.equal(
      (cancelled.json as { result: { isError: boolean; structuredContent: { status: string } } })
        .result.structuredContent.status,
      'CANCELLED'
    );

    // Owner deletes session (SDK returns 200) and subsequent reuse returns 404
    const del = await req('/mcp', {
      method: 'DELETE',
      token: evalToken,
      headers: { 'Mcp-Session-Id': sessionId },
    });
    assert.equal(del.status, 200);

    const afterDel = await mcp(evalToken, 'ping', {}, { sessionId });
    assert.equal(afterDel.status, 404);

    // Clean up second session
    const delOther = await req('/mcp', {
      method: 'DELETE',
      token: otherEvalToken,
      headers: { 'Mcp-Session-Id': otherSessionId },
    });
    assert.equal(delOther.status, 200);
  });

  await test('Official @modelcontextprotocol/sdk Client connects over StreamableHTTPClientTransport', async () => {
    const transport = new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), {
      requestInit: {
        headers: {
          Authorization: `Bearer ${evalToken}`,
        },
      },
    });
    const client = new Client({ name: 'twiggy-sdk-compat-test', version: '1.0.0' });
    await client.connect(transport);

    const pingRes = await client.ping();
    assert.deepEqual(pingRes, {});

    const toolsRes = await client.listTools();
    const toolNames = toolsRes.tools.map((t) => t.name).sort();
    assert.deepEqual(toolNames, [
      'add_to_cart',
      'cancel_order',
      'get_menu',
      'place_order',
      'preview_order',
      'search_restaurants',
      'track_order',
      'view_cart',
    ]);

    const searchRes = await client.callTool({
      name: 'search_restaurants',
      arguments: { city: 'Bengaluru', open_only: true, limit: 3 },
    });
    assert.equal(searchRes.isError, false);
    assert.ok(searchRes.structuredContent);

    const cartRes = await client.callTool({ name: 'view_cart', arguments: {} });
    assert.equal(cartRes.isError, false);

    await transport.terminateSession();
    await client.close();
  });

  console.log(`\nResults: ${passed} passed, ${failed} failed.\n`);
  if (failed > 0) process.exit(1);
}

void main();
