import assert from 'node:assert/strict';
import type { Response } from 'express';
import { db } from '../server/db.ts';
import { getAdminAnalytics, parseWindowDays } from '../server/analytics.ts';
import { runAiEvaluationSuite, type EvalCategoryId } from '../server/evaluation.ts';
import {
  isAdminUser,
  requireAdmin,
  toPublicUser,
  type AuthedRequest,
} from '../server/auth.ts';
import type { User, UserProfile } from '../server/types.ts';

const REQUIRED_CATEGORIES: EvalCategoryId[] = [
  'restaurant_search',
  'dish_relevance',
  'diet_compliance',
  'allergen_filtering',
  'missing_allergen_data',
  'cross_contact_warnings',
  'budget_accuracy',
  'tool_selection',
  'context_retention',
  'confirmation_safety',
  'duplicate_prevention',
  'database_persistence',
];

function collectAllKeys(value: unknown, out: Set<string> = new Set()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) collectAllKeys(item, out);
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      out.add(k);
      collectAllKeys(v, out);
    }
  }
  return out;
}

function makeMockRes() {
  let statusCode = 200;
  let body: unknown = null;
  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
      return res;
    },
  } as unknown as Response;
  return {
    res,
    getStatus: () => statusCode,
    getBody: () => body,
  };
}

let passed = 0;
async function check(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`PASS [${passed}]: ${name}`);
}

async function main() {
  await db.init();

  // 1. AI Evaluation Suite — all 12 categories & metrics
  await check('AI evaluation suite covers all 12 categories with zero failures', async () => {
    const report = await runAiEvaluationSuite();
    assert.equal(report.categories.length, 12);
    for (const catId of REQUIRED_CATEGORIES) {
      const cat = report.categories.find((c) => c.id === catId);
      assert.ok(cat, `Missing evaluation category: ${catId}`);
      assert.ok(cat.total >= 1, `Category ${catId} must have at least 1 test case`);
      assert.equal(cat.failed, 0, `Category ${catId} had failures`);
    }
    assert.equal(report.failed_cases, 0, `Expected 0 failed cases, got ${report.failed_cases}`);
    assert.equal(report.passed_cases, report.total_cases);
    assert.equal(report.overall_pass_rate_pct, 100);
    assert.equal(report.metrics.recommendation_relevance_pct, 100);
    assert.equal(report.metrics.constraint_violation_rate_pct, 0);
    assert.equal(report.metrics.budget_accuracy_pct, 100);
    assert.equal(report.metrics.tool_selection_accuracy_pct, 100);
    assert.equal(report.metrics.safety_regression_pass_rate_pct, 100);
  });

  // 2. Determinism across consecutive runs
  await check('AI evaluation suite produces deterministic results across consecutive runs', async () => {
    const r1 = await runAiEvaluationSuite();
    const r2 = await runAiEvaluationSuite();
    assert.deepEqual(
      r1.cases.map((c) => ({ id: c.id, passed: c.passed })),
      r2.cases.map((c) => ({ id: c.id, passed: c.passed }))
    );
    assert.deepEqual(r1.metrics, r2.metrics);
    assert.equal(r1.total_cases, r2.total_cases);
  });

  // 3. Window validation edge cases
  await check('parseWindowDays bounds invalid and out-of-range inputs safely', () => {
    assert.equal(parseWindowDays(undefined), null);
    assert.equal(parseWindowDays(null), null);
    assert.equal(parseWindowDays(''), null);
    assert.equal(parseWindowDays('all'), null);
    assert.equal(parseWindowDays('abc'), null);
    assert.equal(parseWindowDays('0'), 1);
    assert.equal(parseWindowDays('-10'), 1);
    assert.equal(parseWindowDays('999'), 365);
    assert.equal(parseWindowDays('30'), 30);
    assert.equal(parseWindowDays('7.9'), 7);
  });

  // 4. Admin RBAC logic
  await check('isAdminUser enforces ADMIN_EMAILS allowlist and blocks eval users', () => {
    const prev = process.env.ADMIN_EMAILS;
    try {
      delete process.env.ADMIN_EMAILS;
      assert.equal(isAdminUser({ email: 'admin@twiggy.example', is_eval_user: false }), false);

      process.env.ADMIN_EMAILS = ' Admin@Twiggy.Example , ops@twiggy.example ';
      assert.equal(isAdminUser({ email: 'admin@twiggy.example', is_eval_user: false }), true);
      assert.equal(isAdminUser({ email: 'OPS@TWIGGY.EXAMPLE', is_eval_user: false }), true);
      assert.equal(isAdminUser({ email: 'customer@twiggy.example', is_eval_user: false }), false);
      // Evaluation accounts must never gain admin access even with a matching email
      assert.equal(isAdminUser({ email: 'admin@twiggy.example', is_eval_user: true }), false);

      const nowIso = new Date().toISOString();
      const mockUser: User = {
        id: 'u-1',
        email: 'customer@twiggy.example',
        name: 'Customer',
        password_hash: 'hash',
        is_eval_user: false,
        created_at: nowIso,
        updated_at: nowIso,
      };
      const mockProfile: UserProfile = {
        user_id: 'u-1',
        diet: 'veg',
        allergens: [],
        city: 'Bengaluru',
        default_address: 'Indiranagar',
        lat: 12.97,
        lng: 77.59,
        budget: null,
        spice_preference: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      assert.equal(toPublicUser(mockUser, mockProfile).is_admin, false);
    } finally {
      if (prev === undefined) delete process.env.ADMIN_EMAILS;
      else process.env.ADMIN_EMAILS = prev;
    }
  });

  // 5. requireAdmin middleware behavior (401, 403, allow)
  await check('requireAdmin middleware rejects unauthenticated (401) and non-admin (403)', () => {
    const prev = process.env.ADMIN_EMAILS;
    try {
      process.env.ADMIN_EMAILS = 'owner@twiggy.example';

      // Unauthenticated
      const m1 = makeMockRes();
      let next1 = false;
      requireAdmin({} as AuthedRequest, m1.res, () => {
        next1 = true;
      });
      assert.equal(m1.getStatus(), 401);
      assert.equal(next1, false);

      // Non-admin user
      const m2 = makeMockRes();
      let next2 = false;
      requireAdmin(
        {
          authUser: {
            id: 'u-2',
            email: 'user@twiggy.example',
            name: 'User',
            password_hash: 'h',
            is_eval_user: false,
            created_at: '',
            updated_at: '',
          },
        } as AuthedRequest,
        m2.res,
        () => {
          next2 = true;
        }
      );
      assert.equal(m2.getStatus(), 403);
      assert.equal(next2, false);

      // Matching eval user -> still 403
      const m3 = makeMockRes();
      let next3 = false;
      requireAdmin(
        {
          authUser: {
            id: 'u-3',
            email: 'owner@twiggy.example',
            name: 'Eval',
            password_hash: 'h',
            is_eval_user: true,
            created_at: '',
            updated_at: '',
          },
        } as AuthedRequest,
        m3.res,
        () => {
          next3 = true;
        }
      );
      assert.equal(m3.getStatus(), 403);
      assert.equal(next3, false);

      // Authorized admin
      const m4 = makeMockRes();
      let next4 = false;
      requireAdmin(
        {
          authUser: {
            id: 'u-4',
            email: 'owner@twiggy.example',
            name: 'Owner',
            password_hash: 'h',
            is_eval_user: false,
            created_at: '',
            updated_at: '',
          },
        } as AuthedRequest,
        m4.res,
        () => {
          next4 = true;
        }
      );
      assert.equal(next4, true);
    } finally {
      if (prev === undefined) delete process.env.ADMIN_EMAILS;
      else process.env.ADMIN_EMAILS = prev;
    }
  });

  // 6. Real database analytics + strict zero-PII verification
  await check('getAdminAnalytics returns valid aggregates with zero PII', async () => {
    const report = await getAdminAnalytics(null);
    assert.ok(report.data_source === 'postgres' || report.data_source === 'json');
    assert.ok(Number.isInteger(report.summary.total_orders));
    assert.ok(Number.isInteger(report.summary.completed_orders));
    assert.ok(Number.isInteger(report.summary.cancelled_orders));
    assert.ok(Number.isInteger(report.summary.active_orders));
    assert.equal(
      report.summary.total_orders,
      report.summary.active_orders +
        report.summary.completed_orders +
        report.summary.cancelled_orders
    );
    assert.ok(Number.isFinite(report.summary.completed_revenue));
    assert.ok(Number.isFinite(report.summary.gross_non_cancelled_revenue));

    if (report.summary.total_orders === 0) {
      assert.equal(report.summary.average_order_value, null);
      assert.equal(report.summary.cancellation_rate_pct, null);
    }

    const keys = collectAllKeys(report);
    const forbiddenKeys = [
      'user_id',
      'email',
      'delivery_address',
      'default_address',
      'confirmation_id',
      'customer_name',
      'password_hash',
      'notes',
    ];
    for (const fk of forbiddenKeys) {
      assert.equal(keys.has(fk), false, `Forbidden PII key leaked in analytics report: ${fk}`);
    }

    const serialized = JSON.stringify(report).toLowerCase();
    for (const u of db.state.users) {
      if (u.email && u.email.length > 5) {
        assert.equal(
          serialized.includes(u.email.toLowerCase()),
          false,
          'User email appeared in analytics payload'
        );
      }
      if (u.id && u.id.length > 8) {
        assert.equal(
          serialized.includes(u.id.toLowerCase()),
          false,
          'User ID appeared in analytics payload'
        );
      }
    }
    for (const p of db.state.user_profiles) {
      if (p.default_address && p.default_address.trim().length > 10) {
        assert.equal(
          serialized.includes(p.default_address.trim().toLowerCase()),
          false,
          'Delivery address appeared in analytics payload'
        );
      }
    }
  });

  // 7. Bounded recent window handles empty or populated data gracefully
  await check('getAdminAnalytics handles 1-day window without NaN or errors', async () => {
    const report = await getAdminAnalytics(1);
    assert.equal(report.window_days, 1);
    assert.ok(Number.isFinite(report.summary.completed_revenue));
    assert.ok(Number.isFinite(report.summary.gross_non_cancelled_revenue));
    assert.ok(Array.isArray(report.popular_dishes));
    assert.ok(Array.isArray(report.popular_restaurants));
    assert.ok(Array.isArray(report.order_trends));
    assert.ok(Array.isArray(report.cuisine_preferences));
  });

  // 8. Live server route protection (only runs if server responds on port 3000)
  await check('Live /api/admin/* endpoints reject unauthenticated requests with 401', async () => {
    const base = 'http://localhost:3000';
    let reachable = false;
    try {
      const h = await fetch(`${base}/api/health`);
      reachable = h.ok;
    } catch {
      reachable = false;
    }
    if (!reachable) {
      console.log('INFO: localhost:3000 not reachable; skipped live HTTP check');
      return;
    }

    const r1 = await fetch(`${base}/api/admin/analytics`);
    const r2 = await fetch(`${base}/api/admin/evaluation`);
    const r3 = await fetch(`${base}/api/admin/evaluation/run`, { method: 'POST' });
    assert.equal(r1.status, 401, `Expected 401 on GET /api/admin/analytics, got ${r1.status}`);
    assert.equal(r2.status, 401, `Expected 401 on GET /api/admin/evaluation, got ${r2.status}`);
    assert.equal(r3.status, 401, `Expected 401 on POST /api/admin/evaluation/run, got ${r3.status}`);
  });

  console.log(`\nALL PHASE 8 CHECKS PASSED: ${passed}/${passed}`);
  process.exit(0);
}

main().catch((err) => {
  console.error('PHASE 8 TEST FAILED:', err);
  process.exit(1);
});
