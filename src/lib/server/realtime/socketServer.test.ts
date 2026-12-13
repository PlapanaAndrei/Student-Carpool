import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Server as SocketIOServer } from 'socket.io';
import { io as createClient, type Socket as ClientSocket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { RideChatMessage } from '$lib/domain/chat';
import type { ClientToServerEvents, ServerToClientEvents } from '$lib/domain/realtime';
import { realtimeHub, setSocketServer, type TypedSocketIOServer } from './hub';
import { parseCookieValue, wireRealtimeServer, type RealtimeRideMeta } from './socketServer';

type TestClient = ClientSocket<ServerToClientEvents, ClientToServerEvents>;

function waitForEvent<T>(socket: TestClient, event: keyof ServerToClientEvents): Promise<T> {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${event}`)), 3000);
		socket.once(event, ((payload: T) => {
			clearTimeout(timer);
			resolve(payload);
		}) as never);
	});
}

describe('Socket.IO Realtime Server (multi-client E2E)', () => {
	let httpServer: http.Server;
	let ioServer: TypedSocketIOServer;
	let baseUrl: string;
	const clients: TestClient[] = [];

	const users: Record<string, { id: string; name: string; email: string }> = {
		'tok-driver': { id: 'driver-1', name: 'Andrei Sofer', email: 'andrei@s.unibuc.ro' },
		'tok-passenger': { id: 'pass-1', name: 'Maria Pasager', email: 'maria@s.unibuc.ro' },
		'tok-outsider': { id: 'outsider-1', name: 'Stray User', email: 'stray@s.unibuc.ro' }
	};

	const testRide: RealtimeRideMeta = {
		id: 'ride-1',
		driverId: 'driver-1',
		origin: 'Grozăvești',
		destination: 'FMI',
		departureAt: new Date(Date.now() + 3600_000),
		totalSeats: 3,
		pricePerSeat: 10,
		status: 'open',
		bookings: [{ id: 'b-1', passengerId: 'pass-1', status: 'accepted' }]
	};

	let savedMessages: RideChatMessage[] = [];
	let notifiedPayloads: Array<{ recipientIds: string[]; content: string }> = [];

	function connectClient(cookieToken?: string): Promise<TestClient> {
		return new Promise((resolve, reject) => {
			const socket: TestClient = createClient(baseUrl, {
				path: '/socket.io',
				transports: ['websocket'],
				forceNew: true,
				reconnection: false,
				extraHeaders: cookieToken ? { cookie: `sc_session=${cookieToken}` } : {}
			});
			clients.push(socket);
			socket.once('connect', () => resolve(socket));
			socket.once('connect_error', (err) => reject(err));
		});
	}

	beforeEach(async () => {
		savedMessages = [];
		notifiedPayloads = [];
		httpServer = http.createServer();
		ioServer = new SocketIOServer(httpServer, { path: '/socket.io' });

		wireRealtimeServer(ioServer, {
			sessionCookieName: 'sc_session',
			resolveSessionUser: async (token) => users[token] ?? null,
			loadRide: async (rideId) => (rideId === testRide.id ? testRide : null),
			saveRideMessage: async (input) => {
				const msg: RideChatMessage = {
					...input,
					id: `msg-${savedMessages.length + 1}`,
					createdAt: new Date().toISOString()
				};
				savedMessages.push(msg);
				return msg;
			},
			markRideAsRead: async () => new Date().toISOString(),
			notifyChatMessage: async (params) => {
				notifiedPayloads.push({
					recipientIds: params.recipientIds,
					content: params.content
				});
			}
		});

		await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
		const addr = httpServer.address() as AddressInfo;
		baseUrl = `http://127.0.0.1:${addr.port}`;
	});

	afterEach(async () => {
		for (const c of clients.splice(0)) {
			c.disconnect();
		}
		setSocketServer(null);
		await new Promise<void>((resolve) => ioServer.close(() => resolve()));
	});

	it('parses session cookies cleanly', () => {
		expect(parseCookieValue('foo=bar; sc_session=abc%20123; x=1', 'sc_session')).toBe('abc 123');
		expect(parseCookieValue(undefined, 'sc_session')).toBeNull();
		expect(parseCookieValue('other=1', 'sc_session')).toBeNull();
	});

	it('rejects unauthenticated handshakes', async () => {
		await expect(connectClient()).rejects.toThrow('UNAUTHORIZED');
		await expect(connectClient('invalid-token')).rejects.toThrow('UNAUTHORIZED');
	});

	it('delivers chat messages, typing, read receipts, and presence in real time between driver and passenger', async () => {
		const driver = await connectClient('tok-driver');
		const passenger = await connectClient('tok-passenger');
		const outsider = await connectClient('tok-outsider');

		// Unauthorized outsider cannot join ride room
		const outsiderJoin = await outsider.emitWithAck('chat:join', testRide.id);
		expect(outsiderJoin.ok).toBe(false);

		// Driver & passenger join ride room
		const driverJoin = await driver.emitWithAck('chat:join', testRide.id);
		expect(driverJoin.ok).toBe(true);
		expect(driverJoin.onlineUserIds).toContain('driver-1');

		const presencePromise = waitForEvent<{ rideId: string; onlineUserIds: string[] }>(
			driver,
			'chat:presence'
		);
		const passJoin = await passenger.emitWithAck('chat:join', testRide.id);
		expect(passJoin.ok).toBe(true);

		const presence = await presencePromise;
		expect(presence.onlineUserIds).toEqual(expect.arrayContaining(['driver-1', 'pass-1']));

		// Passenger sends message -> Driver receives instantly via WebSocket
		const driverMsgPromise = waitForEvent<RideChatMessage>(driver, 'chat:message');
		const sendAck = await passenger.emitWithAck('chat:send', {
			rideId: testRide.id,
			content: 'Salut, sunt la metrou!',
			clientId: 'client-123'
		});

		expect(sendAck.ok).toBe(true);
		expect(sendAck.message?.content).toBe('Salut, sunt la metrou!');
		expect(sendAck.message?.clientId).toBe('client-123');

		const receivedByDriver = await driverMsgPromise;
		expect(receivedByDriver.id).toBe(sendAck.message?.id);
		expect(receivedByDriver.senderName).toBe('Maria Pasager');
		// Driver is actively inside ride-1 room -> should NOT be spammed with chat notifications
		expect(notifiedPayloads).toEqual([]);

		// Typing indicator: Driver types -> Passenger receives, Driver does not
		const typingPromise = waitForEvent<{ userId: string; isTyping: boolean }>(
			passenger,
			'chat:typing'
		);
		driver.emit('chat:typing', { rideId: testRide.id, isTyping: true });
		const typing = await typingPromise;
		expect(typing.userId).toBe('driver-1');
		expect(typing.isTyping).toBe(true);

		// Read receipt: Driver marks read -> Passenger receives chat:read
		const readPromise = waitForEvent<{ rideId: string; userId: string; readAt: string }>(
			passenger,
			'chat:read'
		);
		const readAck = await driver.emitWithAck('chat:read', { rideId: testRide.id });
		expect(readAck.ok).toBe(true);
		const readEvent = await readPromise;
		expect(readEvent.userId).toBe('driver-1');
		expect(readEvent.rideId).toBe(testRide.id);

		// When Driver leaves ride-1 chat room, new messages DO trigger notifications for Driver
		const presenceAfterLeave = waitForEvent<{ onlineUserIds: string[] }>(
			passenger,
			'chat:presence'
		);
		driver.emit('chat:leave', testRide.id);
		await presenceAfterLeave;

		const driverOffRoomMsg = waitForEvent<RideChatMessage>(driver, 'chat:message');
		await passenger.emitWithAck('chat:send', {
			rideId: testRide.id,
			content: 'Mesaj cat timp esti pe alta pagina',
			clientId: 'client-456'
		});
		await driverOffRoomMsg;
		expect(notifiedPayloads).toEqual([
			{ recipientIds: ['driver-1'], content: 'Mesaj cat timp esti pe alta pagina' }
		]);

		// Re-join driver for remaining presence-kick assertion
		await driver.emitWithAck('chat:join', testRide.id);

		// Notifications & booking updates deliver cleanly to user room
		const bookingPromise = waitForEvent<{ rideId: string; action: string }>(
			passenger,
			'booking:updated'
		);
		realtimeHub.publishBookingUpdated(
			{ rideId: testRide.id, action: 'accepted', passengerId: 'pass-1' },
			['pass-1']
		);
		const bookingEvent = await bookingPromise;
		expect(bookingEvent.action).toBe('accepted');

		// Disconnect passenger from ride updates presence
		const presenceAfterKick = waitForEvent<{ onlineUserIds: string[] }>(
			driver,
			'chat:presence'
		);
		realtimeHub.disconnectUserFromRide(testRide.id, 'pass-1');
		const updatedPresence = await presenceAfterKick;
		expect(updatedPresence.onlineUserIds).toEqual(['driver-1']);
	});
});
