import { describe, expect, test } from 'vitest';
import {
	checkRateLimit,
	consumeRateLimit,
	recordRateLimitHit,
	resetRateLimit
} from './rateLimit';

describe('Rate limiter', () => {
	test('blocks after maxAttempts within window and resets after window expires', () => {
		const key = 'test:login:user@s.unibuc.ro';
		resetRateLimit(key);
		const t0 = 1_000_000;
		const windowMs = 60_000;

		expect(checkRateLimit(key, 3, windowMs, t0).allowed).toBe(true);
		recordRateLimitHit(key, windowMs, t0);
		recordRateLimitHit(key, windowMs, t0 + 1000);
		recordRateLimitHit(key, windowMs, t0 + 2000);

		const blocked = checkRateLimit(key, 3, windowMs, t0 + 5000);
		expect(blocked.allowed).toBe(false);
		expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

		// Window expired -> allowed again
		expect(checkRateLimit(key, 3, windowMs, t0 + windowMs + 1).allowed).toBe(true);
	});

	test('consumeRateLimit decrements remaining attempts and resetRateLimit clears bucket', () => {
		const key = 'test:magic:ip:1.2.3.4';
		resetRateLimit(key);
		const t0 = 2_000_000;

		expect(consumeRateLimit(key, 2, 30_000, t0)).toMatchObject({ allowed: true, remaining: 1 });
		expect(consumeRateLimit(key, 2, 30_000, t0)).toMatchObject({ allowed: true, remaining: 0 });
		expect(consumeRateLimit(key, 2, 30_000, t0).allowed).toBe(false);

		resetRateLimit(key);
		expect(checkRateLimit(key, 2, 30_000, t0).allowed).toBe(true);
	});
});
