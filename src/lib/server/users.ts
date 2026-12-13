import { eq, inArray } from 'drizzle-orm';
import { isAuthorizedUniversityEmail, resolveUniversityByEmail } from '$lib/domain/university';
import { db } from '$lib/server/db';
import { appUser } from '$lib/server/db/schema.carpool';

export interface AppUser {
	id: string;
	name: string;
	email: string;
	universityShortName: string;
	universityName: string;
	emailVerifiedAt: string | null;
}

function toAppUser(row: typeof appUser.$inferSelect): AppUser {
	return {
		id: row.id,
		name: row.name,
		email: row.email,
		universityShortName: row.universityShortName,
		universityName: row.universityName,
		emailVerifiedAt: row.emailVerifiedAt ? row.emailVerifiedAt.toISOString() : null
	};
}

export async function findUserById(id: string): Promise<AppUser | null> {
	const [row] = await db.select().from(appUser).where(eq(appUser.id, id)).limit(1);
	return row ? toAppUser(row) : null;
}

export async function findUserByEmail(email: string): Promise<AppUser | null> {
	const normalized = email.trim().toLowerCase();
	const [row] = await db.select().from(appUser).where(eq(appUser.email, normalized)).limit(1);
	return row ? toAppUser(row) : null;
}

export async function resolveUserNames(userIds: string[]): Promise<Map<string, string>> {
	const unique = Array.from(new Set(userIds.filter(Boolean)));
	const map = new Map<string, string>();
	if (unique.length === 0) return map;

	const rows = await db
		.select({ id: appUser.id, name: appUser.name })
		.from(appUser)
		.where(inArray(appUser.id, unique));

	for (const row of rows) {
		map.set(row.id, row.name);
	}
	return map;
}

function deriveNameFromEmail(email: string): string {
	const local = email.split('@')[0] ?? 'Student';
	return local
		.split(/[._-]+/)
		.filter(Boolean)
		.map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
		.join(' ');
}

export async function authenticateByInstitutionalEmail(
	rawEmail: string,
	customName?: string
): Promise<AppUser | null> {
	const email = rawEmail.trim().toLowerCase();
	if (!isAuthorizedUniversityEmail(email)) {
		return null;
	}

	const existing = await findUserByEmail(email);
	if (existing) {
		return existing;
	}

	const uni = resolveUniversityByEmail(email);
	const domain = email.split('@')[1] ?? 'universitate';

	const [created] = await db
		.insert(appUser)
		.values({
			name: customName?.trim() || deriveNameFromEmail(email),
			email,
			universityShortName: uni?.shortName ?? domain,
			universityName: uni?.name ?? domain
		})
		.onConflictDoNothing({ target: appUser.email })
		.returning();

	if (created) {
		return toAppUser(created);
	}

	return findUserByEmail(email);
}
