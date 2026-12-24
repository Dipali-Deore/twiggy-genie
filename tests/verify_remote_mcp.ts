import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const BASE = (process.env.BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');

async function main(): Promise<void> {
  console.log(`\nTwiggy Genie — Remote Official MCP Client Verification (${BASE})\n`);

  const healthRes = await fetch(`${BASE}/api/health`);
  assert.equal(healthRes.status, 200, `Expected 200 from /api/health, got ${healthRes.status}`);
  const health = (await healthRes.json()) as {
    status: string;
    ai_configured: boolean;
    persistence?: { mode: string; configured: boolean; connected: boolean };
    stats: { restaurants: number; dishes: number };
  };
  console.log('  Health:', JSON.stringify(health));
  assert.equal(health.stats.restaurants, 120);
  assert.equal(health.stats.dishes, 3000);

  const tokRes = await fetch(`${BASE}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      diet: 'veg',
      allergens: ['peanut'],
      city: 'Bengaluru',
      budget: 500,
    }),
  });
  assert.equal(tokRes.status, 201, `Expected 201 from /api/eval/token, got ${tokRes.status}`);
  const { token, user_id } = (await tokRes.json()) as { token: string; user_id: string };
  assert.ok(token);
  console.log(`  PASS  Minted eval token for ${user_id}`);

  const transport = new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });
  const client = new Client({ name: 'twiggy-remote-mcp-verifier', version: '1.0.0' });

  try {
    await client.connect(transport);
    console.log('  PASS  Connected to /mcp via official StreamableHTTPClientTransport');

    await client.ping();
    console.log('  PASS  ping');

    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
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
    console.log('  PASS  tools/list (exact 8 tools verified)');

    const search = await client.callTool({
      name: 'search_restaurants',
      arguments: { city: 'Bengaluru', open_only: true, limit: 5 },
    });
    assert.equal(search.isError, false);
    const searchData = search.structuredContent as { restaurants: Array<{ id: string }> };
    assert.ok(searchData.restaurants.length > 0);
    console.log(`  PASS  search_restaurants (${searchData.restaurants.length} results)`);

    const menu = await client.callTool({
      name: 'get_menu',
      arguments: { restaurant_id: searchData.restaurants[0].id, max_price: 350 },
    });
    assert.equal(menu.isError, false);
    const menuData = menu.structuredContent as {
      dishes: Array<{ id: string; safe_to_order: boolean }>;
    };
    const dish = menuData.dishes.find((d) => d.safe_to_order);
    assert.ok(dish, 'Expected at least one safe dish');
    console.log(`  PASS  get_menu (safe dish ${dish.id})`);

    const added = await client.callTool({
      name: 'add_to_cart',
      arguments: { dish_id: dish.id, quantity: 1 },
    });
    assert.equal(added.isError, false);
    console.log('  PASS  add_to_cart');

    const cart = await client.callTool({ name: 'view_cart', arguments: {} });
    assert.equal(cart.isError, false);
    assert.equal((cart.structuredContent as { item_count: number }).item_count, 1);
    console.log('  PASS  view_cart');

    const preview = await client.callTool({ name: 'preview_order', arguments: {} });
    assert.equal(preview.isError, false);
    const confId = (preview.structuredContent as { confirmation_id: string }).confirmation_id;
    assert.ok(confId.startsWith('CNF-'));
    console.log(`  PASS  preview_order (${confId})`);

    const placed = await client.callTool({
      name: 'place_order',
      arguments: { confirmation_id: confId, confirm_over_budget: true },
    });
    assert.equal(placed.isError, false);
    const orderId = (placed.structuredContent as { id: string }).id;
    console.log(`  PASS  place_order (${orderId})`);

    const tracked = await client.callTool({
      name: 'track_order',
      arguments: { order_id: orderId },
    });
    assert.equal(tracked.isError, false);
    assert.equal((tracked.structuredContent as { id: string }).id, orderId);
    console.log('  PASS  track_order');

    const cancelled = await client.callTool({
      name: 'cancel_order',
      arguments: { order_id: orderId, reason: 'Remote MCP verification cleanup' },
    });
    assert.equal(cancelled.isError, false);
    assert.equal((cancelled.structuredContent as { status: string }).status, 'CANCELLED');
    console.log('  PASS  cancel_order');

    await transport.terminateSession();
    console.log('\nRemote MCP 8-tool verification PASSED.\n');
  } finally {
    await client.close();
  }
}

void main();
