interface Bucket {
	count: number;
	resetAt: number;
}

export interface RateLimitResult {
	allowed: boolean;
	remaining: number;
	retryAfterSeconds: number;
}

const RATE_LIMIT_KEY = Symbol.for('studentcarpool.rateLimiter');
const g = globalThis as Record<symbol, unknown>;

const buckets: Map<string, Bucket> =
	(g[RATE_LIMIT_KEY] as Map<string, Bucket> | undefined) ??
	((g[RATE_LIMIT_KEY] = new Map<string, Bucket>()) as Map<string, Bucket>);

function pruneExpired(now: number) {
	if (buckets.size < 500) return;
	for (const [key, bucket] of buckets.entries()) {
		if (bucket.resetAt <= now) {
			buckets.delete(key);
		}
	}
}

export function checkRateLimit(
	key: string,
	maxAttempts: number,
	windowMs: number,
	now: number = Date.now()
): RateLimitResult {
	pruneExpired(now);
	const existing = buckets.get(key);

	if (!existing || existing.resetAt <= now) {
		return {
			allowed: true,
			remaining: maxAttempts,
			retryAfterSeconds: 0
		};
	}

	if (existing.count >= maxAttempts) {
		return {
			allowed: false,
			remaining: 0,
			retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000))
		};
	}

	return {
		allowed: true,
		remaining: Math.max(0, maxAttempts - existing.count),
		retryAfterSeconds: 0
	};
}

export function recordRateLimitHit(
	key: string,
	windowMs: number,
	now: number = Date.now()
): number {
	const existing = buckets.get(key);
	if (!existing || existing.resetAt <= now) {
		buckets.set(key, { count: 1, resetAt: now + windowMs });
		return 1;
	}

	existing.count += 1;
	return existing.count;
}

export function consumeRateLimit(
	key: string,
	maxAttempts: number,
	windowMs: number,
	now: number = Date.now()
): RateLimitResult {
	const status = checkRateLimit(key, maxAttempts, windowMs, now);
	if (!status.allowed) return status;

	const count = recordRateLimitHit(key, windowMs, now);
	return {
		allowed: true,
		remaining: Math.max(0, maxAttempts - count),
		retryAfterSeconds: 0
	};
}

export function resetRateLimit(key: string): void {
	buckets.delete(key);
}
