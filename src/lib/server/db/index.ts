import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { building } from '$app/environment';
import { env } from '$env/dynamic/private';
import * as schema from './schema.carpool';

const databaseUrl = env.DATABASE_URL;

if (!databaseUrl && !building) {
	throw new Error('DATABASE_URL is not set. Copy .env.example to .env and start PostgreSQL.');
}

const DB_CLIENT_KEY = Symbol.for('studentcarpool.pgClient');
const g = globalThis as Record<symbol, unknown>;

const client: ReturnType<typeof postgres> =
	(g[DB_CLIENT_KEY] as ReturnType<typeof postgres> | undefined) ??
	((g[DB_CLIENT_KEY] = postgres(
		databaseUrl ?? 'postgresql://postgres:postgres@localhost:5432/student_carpool'
	)) as ReturnType<typeof postgres>);

export const db = drizzle(client, { schema });
