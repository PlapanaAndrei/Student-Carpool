export type ThemeMode = 'light' | 'dark' | 'system';

const STORAGE_KEY = 'sc_theme';

class ThemeManager {
	mode = $state<ThemeMode>('system');
	systemDark = $state(false);
	private initialized = false;

	resolved = $derived<'light' | 'dark'>(
		this.mode === 'system' ? (this.systemDark ? 'dark' : 'light') : this.mode
	);

	constructor() {
		if (typeof window !== 'undefined') {
			this.init();
		}
	}

	init() {
		if (this.initialized || typeof window === 'undefined') return;
		this.initialized = true;

		const mq = window.matchMedia('(prefers-color-scheme: dark)');
		this.systemDark = mq.matches;

		try {
			const stored = localStorage.getItem(STORAGE_KEY);
			if (stored === 'light' || stored === 'dark' || stored === 'system') {
				this.mode = stored;
			}
		} catch {
			// Ignore storage errors
		}

		this.apply();

		mq.addEventListener('change', (e) => {
			this.systemDark = e.matches;
			if (this.mode === 'system') {
				this.apply();
			}
		});
	}

	setMode(next: ThemeMode) {
		this.init();
		this.mode = next;
		if (typeof window !== 'undefined') {
			try {
				localStorage.setItem(STORAGE_KEY, next);
			} catch {
				// Ignore storage errors
			}
		}
		this.apply();
	}

	toggle() {
		this.init();
		this.setMode(this.resolved === 'dark' ? 'light' : 'dark');
	}

	private apply() {
		if (typeof document === 'undefined') return;
		const isDark = this.mode === 'dark' || (this.mode === 'system' && this.systemDark);
		document.documentElement.classList.toggle('dark', isDark);
		document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
	}
}

export const theme = new ThemeManager();
