import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import {
  closePostgresPool,
  isPostgresConfigured,
  loadCountsForVerification,
  migrateDatabaseStateToPostgres,
  runPostgresMigrations,
  seedPostgresFromOfficialDataset,
} from '../server/db-postgres.ts';
import type { DatabaseState } from '../server/types.ts';

async function main(): Promise<void> {
  if (!isPostgresConfigured()) {
    console.error('Error: DATABASE_URL is not set. Cannot migrate JSON state to PostgreSQL.');
    process.exit(1);
  }

  const dbFile = path.join(process.cwd(), 'data', 'twiggy.db.json');
  if (!fs.existsSync(dbFile)) {
    console.error(`Error: Source JSON database not found at ${dbFile}`);
    process.exit(1);
  }

  try {
    const raw = fs.readFileSync(dbFile, 'utf-8');
    const state = JSON.parse(raw) as DatabaseState;

    console.info('[PG Migrate] Running schema migrations...');
    await runPostgresMigrations();

    console.info('[PG Migrate] Ensuring official restaurants & dishes dataset is seeded...');
    await seedPostgresFromOfficialDataset();

    console.info('[PG Migrate] Migrating users, profiles, carts, confirmations, orders, chat sessions, and revoked tokens...');
    const migrated = await migrateDatabaseStateToPostgres(state);
    console.info('[PG Migrate] Processed records:', migrated);

    const counts = await loadCountsForVerification();
    console.info('[PG Migrate] Verified PostgreSQL totals:', counts);
    console.info('[PG Migrate] SUCCESS: Source JSON file was preserved untouched.');
  } finally {
    await closePostgresPool();
  }
}

void main();
