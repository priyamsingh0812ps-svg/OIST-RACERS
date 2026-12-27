import { createServer } from 'node:http';
import cors from 'cors';
import express from 'express';
import { Server } from 'socket.io';
import { z } from 'zod';
import { VEHICLE_CATALOG } from '@oist-racers/shared';
import {
  isCarOwnedByUser,
  isSupabaseAdminReady,
  supabaseAdmin,
} from './db/supabaseAdmin.js';
import { RoomManager } from './rooms/RoomManager.js';
import { createSocketAuthMiddleware, resolveSupabaseSocketIdentity } from './auth/socketAuth.js';
import { canSelectVehicle } from './auth/vehicleOwnership.js';
import { RaceSessionRepository } from './db/raceSessionRepository.js';
import { parseRaceSessionClaim } from './rooms/raceValidation.js';

const PORT = Number(process.env.PORT ?? 4000);
const vehicleIdSchema = z.string().refine((id) => VEHICLE_CATALOG.some((car) => car.id === id), 'Unknown vehicle');
const CLIENT_ORIGINS = (process.env.CLIENT_ORIGIN ?? 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174')
  .split(',')
  .map((s) => s.trim());

if (process.env.NODE_ENV === 'production') {
  if (!process.env.CLIENT_ORIGIN || CLIENT_ORIGINS.includes('*')) {
    throw new Error('Production requires an explicit CLIENT_ORIGIN allowlist (wildcards are not allowed).');
  }
  if (!isSupabaseAdminReady) {
    throw new Error('Production requires server-only SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  }
}

if (!isSupabaseAdminReady && process.env.NODE_ENV !== 'production') {
  console.warn('Supabase server credentials are not configured; guest multiplayer is available, but authenticated Socket.IO connections will be rejected.');
}

const customizationSchema = z.object({
  paintColor: z.string().max(24),
  accentColor: z.string().max(24),
  paintFinish: z.enum(['metallic', 'matte', 'satin', 'chrome']),
  rimStyle: z.enum(['turbine', 'five-spoke', 'mesh', 'aero-disc']),
  rimColor: z.string().max(24),
  spoilerStyle: z.enum(['none', 'lip', 'gt-wing', 'swan-neck']),
  decalStyle: z.enum(['none', 'racing-stripes', 'side-bolt', 'apex-number']),
  exhaustStyle: z.enum(['dual-chrome', 'quad-titanium', 'center-carbon', 'flame-burnt']),
  plateText: z.string().max(10),
  plateStyle: z.enum(['dark-neon', 'euro-white', 'gold-vip']),
  underglowColor: z.string().max(24),
  underglowEnabled: z.boolean(),
  upgrades: z.object({
    engine: z.number().int().min(0).max(3),
    turbo: z.number().int().min(0).max(3),
    acceleration: z.number().int().min(0).max(3),
    handling: z.number().int().min(0).max(3),
    suspension: z.number().int().min(0).max(3),
    braking: z.number().int().min(0).max(3),
  }),
});

const createRoomSchema = z.object({
  roomName: z.string().min(1).max(40),
  playerName: z.string().min(1).max(24),
  carId: vehicleIdSchema,
  customization: customizationSchema,
  maxPlayers: z.number().int().min(2).max(8).optional(),
});

const joinRoomSchema = z.object({
  roomCode: z.string().min(4).max(10),
  playerName: z.string().min(1).max(24),
  carId: vehicleIdSchema,
  customization: customizationSchema,
});

const reconnectSchema = z.object({
  roomCode: z.string().min(4).max(10),
  playerId: z.string().min(8).max(64),
  reconnectToken: z.string().min(16).max(64),
});

const settingsPatchSchema = z.object({
  trackId: z.enum(['harbor-circuit', 'coastal-expressway', 'alpine-grand-tour', 'off-roading', 'moscow-circuit', 'angel-valley']).optional(),
  modeId: z.enum(['solo', 'drag']).optional(),
  laps: z.number().int().min(1).max(10).optional(),
  maxPlayers: z.number().int().min(2).max(8).optional(),
  classCap: z.enum(['Open', 'A', 'S', 'S+']).optional(),
});

const transformSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().finite(),
  yaw: z.number().finite(),
  speedMs: z.number().finite(),
  steerAngle: z.number().finite(),
  isBraking: z.boolean(),
  isBoosting: z.boolean(),
  seq: z.number().int().nonnegative(),
});

const app = express();
app.use(cors({ origin: CLIENT_ORIGINS }));
app.use(express.json());

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: CLIENT_ORIGINS,
    methods: ['GET', 'POST'],
  },
});

io.use(createSocketAuthMiddleware((accessToken) =>
  resolveSupabaseSocketIdentity(supabaseAdmin, accessToken)
));

const raceSessionRepository = new RaceSessionRepository(supabaseAdmin);
let roomManager: RoomManager;

roomManager = new RoomManager({
  onRoomUpdated: (roomCode, state) => {
    io.to(roomCode).emit('room:state', state);
  },
  onCountdownTick: (roomCode, tick, phase) => {
    io.to(roomCode).emit('race:countdown', { tick, phase });
  },
  onSnapshots: (roomCode, snapshots) => {
    io.to(roomCode).emit('race:snapshots', snapshots);
  },
  onRaceFinished: (roomCode, standings) => {
    const room = roomManager.getPublicRoom(roomCode);
    if (!room) return;
    void raceSessionRepository.flush(room.sessionId).then(() => {
      io.to(roomCode).emit('race:finished', standings);
    });
  },
  onSessionLifecycle: (event) => {
    void raceSessionRepository.record(event);
  },
});

app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    activeRooms: roomManager.getRoomCount(),
    supabaseAdminConfigured: isSupabaseAdminReady,
  });
});

app.post('/api/race/complete', async (req, res) => {
  if (!supabaseAdmin) {
    res.status(503).json({
      ok: false,
      error: 'Server SUPABASE_SERVICE_ROLE_KEY is not configured.',
    });
    return;
  }

  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!token) {
    res.status(401).json({ ok: false, error: 'Missing bearer token.' });
    return;
  }

  const { data: userData, error: userErr } = await supabaseAdmin.auth.getUser(token);
  if (userErr || !userData.user) {
    res.status(401).json({ ok: false, error: 'Invalid or expired session.' });
    return;
  }

  const claim = parseRaceSessionClaim(req.body);
  if (!claim) {
    res.status(400).json({ ok: false, error: 'A valid server-issued race session ID is required.' });
    return;
  }

  const { data: rpcData, error: rpcErr } = await supabaseAdmin.rpc('record_verified_session_race_reward', {
    p_session_id: claim.sessionId,
    p_user_id: userData.user.id,
  });

  if (rpcErr) {
    const status = /already been claimed/i.test(rpcErr.message) ? 409
      : /verified finish|server-finished|server standings/i.test(rpcErr.message) ? 403
        : 500;
    res.status(status).json({
      ok: false,
      error: status === 500 ? 'Could not settle the verified race reward.' : rpcErr.message,
    });
    return;
  }

  const result = rpcData as {
    balance: number; xp: number; level: number; creditsAwarded: number; xpAwarded: number;
  };
  res.json({
    ok: true,
    creditsAwarded: result.creditsAwarded,
    xpAwarded: result.xpAwarded,
    balance: result.balance,
    xp: result.xp,
    level: result.level,
  });
});

io.on('connection', (socket) => {
  const socketIdentity = socket.data.identity ?? { kind: 'guest' as const };
  const verifiedRoomIdentity = socketIdentity.kind === 'authenticated'
    ? { userId: socketIdentity.userId, displayName: socketIdentity.displayName }
    : undefined;

  const selectionAllowed = (carId: string) =>
    canSelectVehicle(socketIdentity, carId, (userId, selectedCarId) =>
      isCarOwnedByUser(supabaseAdmin, userId, selectedCarId)
    );

  socket.on('room:create', (raw, ack) => {
    const parsed = createRoomSchema.safeParse(raw);
    if (!parsed.success) {
      ack?.({ ok: false, error: 'Invalid room creation payload.' });
      return;
    }
    void selectionAllowed(parsed.data.carId).then(async (allowed) => {
      if (!allowed) {
        ack?.({ ok: false, error: 'That vehicle is not unlocked for this account.' });
        return;
      }
      const res = roomManager.createPrivateRoom(socket.id, parsed.data, verifiedRoomIdentity);
      if (res.ok) {
        void socket.join(res.room.roomCode);
        await raceSessionRepository.flush(res.room.sessionId);
      }
      ack?.(res);
    }).catch((error: unknown) => {
      console.error('Could not verify vehicle ownership for room creation.', error);
      ack?.({ ok: false, error: 'Unable to verify vehicle ownership. Please try again.' });
    });
  });

  socket.on('room:join', (raw, ack) => {
    const parsed = joinRoomSchema.safeParse(raw);
    if (!parsed.success) {
      ack?.({ ok: false, error: 'Invalid room join payload.' });
      return;
    }
    void selectionAllowed(parsed.data.carId).then(async (allowed) => {
      if (!allowed) {
        ack?.({ ok: false, error: 'That vehicle is not unlocked for this account.' });
        return;
      }
      const res = roomManager.joinPrivateRoom(socket.id, parsed.data, verifiedRoomIdentity);
      if (res.ok) {
        void socket.join(res.room.roomCode);
        await raceSessionRepository.flush(res.room.sessionId);
      }
      ack?.(res);
    }).catch((error: unknown) => {
      console.error('Could not verify vehicle ownership for room join.', error);
      ack?.({ ok: false, error: 'Unable to verify vehicle ownership. Please try again.' });
    });
  });

  socket.on('room:reconnect', (raw, ack) => {
    const parsed = reconnectSchema.safeParse(raw);
    if (!parsed.success) {
      ack?.({ ok: false, error: 'Invalid reconnect payload.' });
      return;
    }
    const res = roomManager.reconnectPlayer(socket.id, parsed.data, verifiedRoomIdentity);
    if (res.ok) {
      void socket.join(res.room.roomCode);
    }
    ack?.(res);
  });

  socket.on('room:ready', (raw: { ready?: boolean }, ack) => {
    const res = roomManager.toggleReady(socket.id, raw?.ready);
    ack?.(res);
  });

  socket.on(
    'room:vehicle',
    (raw: { carId: string; customization: z.infer<typeof customizationSchema> }, ack) => {
      const cust = customizationSchema.safeParse(raw?.customization);
      if (!cust.success || !VEHICLE_CATALOG.some((car) => car.id === raw?.carId)) {
        ack?.({ ok: false, error: 'Invalid vehicle update.' });
        return;
      }
      void selectionAllowed(raw.carId).then((allowed) => {
        if (!allowed) {
          ack?.({ ok: false, error: 'That vehicle is not unlocked for this account.' });
          return;
        }
        ack?.(roomManager.updatePlayerVehicle(socket.id, raw.carId, cust.data));
      }).catch((error: unknown) => {
        console.error('Could not verify vehicle ownership for vehicle change.', error);
        ack?.({ ok: false, error: 'Unable to verify vehicle ownership. Please try again.' });
      });
    }
  );

  socket.on('room:settings', (raw, ack) => {
    const parsed = settingsPatchSchema.safeParse(raw);
    if (!parsed.success) {
      ack?.({ ok: false, error: 'Invalid race settings.' });
      return;
    }
    ack?.(roomManager.updateRoomSettings(socket.id, parsed.data));
  });

  socket.on('room:start', (ack) => {
    ack?.(roomManager.startRace(socket.id));
  });

  socket.on('room:return_lobby', (ack) => {
    ack?.(roomManager.returnToLobby(socket.id));
  });

  socket.on('room:leave', () => {
    const rooms = Array.from(socket.rooms).filter((r) => r !== socket.id);
    rooms.forEach((r) => void socket.leave(r));
    roomManager.leaveBySocket(socket.id);
  });

  socket.on('player:state', (raw) => {
    const parsed = transformSchema.safeParse(raw);
    if (!parsed.success) return;
    roomManager.handlePlayerTransform(socket.id, parsed.data);
  });

  socket.on('disconnect', () => {
    roomManager.handleDisconnect(socket.id);
  });
});

// 20Hz authoritative snapshot broadcast loop
setInterval(() => {
  roomManager.tickBroadcast();
}, 50);

httpServer.listen(PORT, () => {
  console.log(`OIST RACERS Multiplayer Server listening on http://localhost:${PORT}`);
});
