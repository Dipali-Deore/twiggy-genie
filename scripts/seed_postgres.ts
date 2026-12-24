import 'dotenv/config';
import {
  closePostgresPool,
  isPostgresConfigured,
  loadCountsForVerification,
  runPostgresMigrations,
  seedPostgresFromOfficialDataset,
} from '../server/db-postgres.ts';

async function main(): Promise<void> {
  if (!isPostgresConfigured()) {
    console.error('Error: DATABASE_URL is not set. Point DATABASE_URL to your Neon/PostgreSQL instance first.');
    process.exit(1);
  }

  try {
    console.info('[PG Seed] Applying schema migration 001_initial_schema.sql...');
    await runPostgresMigrations();

    console.info('[PG Seed] Seeding official Twiggy Genie dataset (idempotent upsert)...');
    const summary = await seedPostgresFromOfficialDataset();
    console.info('[PG Seed] Seed result:', summary);

    const counts = await loadCountsForVerification();
    console.info('[PG Seed] Database counts:', counts);

    if (counts.restaurants !== 120 || counts.dishes !== 3000) {
      throw new Error(
        `Count validation failed after seed: expected 120 restaurants and 3000 dishes, got ${counts.restaurants} / ${counts.dishes}`
      );
    }

    console.info('[PG Seed] SUCCESS: PostgreSQL schema & official dataset verified.');
  } finally {
    await closePostgresPool();
  }
}

void main();
