declare global {
	namespace App {
		interface Locals {
			user?: {
				id: string;
				email: string;
				name: string;
				universityShortName?: string;
				universityName?: string;
				emailVerifiedAt?: string | null;
			};
			sessionId?: string;
		}
	}
}

export {};
