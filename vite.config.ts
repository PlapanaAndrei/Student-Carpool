import tailwindcss from '@tailwindcss/vite';
import { Server as SocketIOServer } from 'socket.io';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { sveltekit } from '@sveltejs/kit/vite';
import { paraglideVitePlugin } from '@inlang/paraglide-js';

const RAW_IO_KEY = Symbol.for('studentcarpool.rawSocketIo');
const RAW_IO_HTTP_KEY = Symbol.for('studentcarpool.rawSocketIoHttpServer');
const GATE_KEY = Symbol.for('studentcarpool.socketIoGate');
const AUTH_FN_KEY = Symbol.for('studentcarpool.socketAuthFn');

function getOrCreateSocketIo(httpServer: ConstructorParameters<typeof SocketIOServer>[0]): SocketIOServer {
	const g = globalThis as Record<symbol, unknown>;
	const existingIo = g[RAW_IO_KEY] as SocketIOServer | undefined;
	const existingHttp = g[RAW_IO_HTTP_KEY];

	// If Vite restarted in-process with a new httpServer (e.g. after editing vite.config.ts),
	// detach the stale Socket.IO instance and attach a fresh one to the new httpServer.
	if (existingIo && existingHttp === httpServer) {
		return existingIo;
	}

	if (existingIo) {
		try {
			existingIo.removeAllListeners();
			void existingIo.close();
		} catch {
			// Ignore cleanup error on already-closed previous server
		}
	}

	const io = new SocketIOServer(httpServer, {
		path: '/socket.io',
		pingInterval: 20_000,
		pingTimeout: 20_000
	});

	g[RAW_IO_KEY] = io;
	g[RAW_IO_HTTP_KEY] = httpServer;
	return io;
}

function attachHandshakeGate(io: SocketIOServer, ensureBound: () => Promise<void>): void {
	const g = globalThis as Record<symbol, unknown>;
	const ioRec = io as unknown as Record<symbol, boolean | undefined>;
	if (ioRec[GATE_KEY]) return;
	ioRec[GATE_KEY] = true;

	io.use((socket, next) => {
		ensureBound()
			.then(() => {
				const boundAuth = g[AUTH_FN_KEY] as
					| ((s: typeof socket, n: typeof next) => void)
					| undefined;
				if (!boundAuth) {
					next(new Error('SERVER_NOT_READY'));
					return;
				}
				boundAuth(socket, next);
			})
			.catch((err) => next(err instanceof Error ? err : new Error('INIT_FAILED')));
	});
}

function socketIoPlugin(): Plugin {
	return {
		name: 'studentcarpool-socket-io',
		configureServer(server) {
			const httpServer = server.httpServer;
			if (!httpServer) return;

			const io = getOrCreateSocketIo(httpServer);

			let bindPromise: Promise<void> | null = null;
			const ensureBound = (): Promise<void> => {
				if (!bindPromise) {
					bindPromise = server
						.ssrLoadModule('/src/lib/server/realtime/bindSocketServer.ts')
						.then((mod) => {
							mod.bindSocketServerIfReady();
						})
						.catch((err) => {
							bindPromise = null;
							console.error('[socket.io] failed to bind server handlers:', err);
							throw err;
						});
				}
				return bindPromise;
			};

			attachHandshakeGate(io, ensureBound);

			// Re-bind fresh SSR module closures after server-side edits (HMR)
			server.watcher.on('change', (file) => {
				if (file.includes('/src/lib/server/') || file.includes('/src/lib/domain/')) {
					bindPromise = null;
					void ensureBound();
				}
			});

			if (httpServer.listening) {
				void ensureBound();
			} else {
				httpServer.once('listening', () => {
					void ensureBound();
				});
			}
		},
		configurePreviewServer(server) {
			const httpServer = server.httpServer;
			if (!httpServer) return;

			const io = getOrCreateSocketIo(httpServer);
			// In preview mode, SvelteKit hooks.server.ts binds handlers on the first request;
			// the gate ensures no unauthenticated socket slips in before hooks initialize.
			attachHandshakeGate(io, async () => {});
		}
	};
}

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit(),
		paraglideVitePlugin({
			project: './project.inlang',
			outdir: './src/lib/paraglide',
			strategy: ['cookie', 'baseLocale']
		}),
		socketIoPlugin()
	],
	ssr: {
		noExternal: ['@lucide/svelte']
	},
	test: {
		include: ['src/**/*.{test,spec}.{js,ts}', 'tdd/**/*.{test,spec}.{js,ts}']
	}
});
