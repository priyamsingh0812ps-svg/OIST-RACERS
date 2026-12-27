import '@testing-library/jest-dom/vitest';
import { createElement } from 'react';
import { vi } from 'vitest';

// UI tests exercise the menu without requiring browser video playback.
vi.mock('../components/ui/StartupSplash', () => ({
  StartupSplash: () => null,
}));

// Mock WebGL / R3F canvases in jsdom unit tests (real 3D rendering is tested in browser)
vi.mock('../components/three/ShowroomCanvas', () => ({
  ShowroomCanvas: () => createElement('div', { 'data-testid': 'mock-showroom-canvas' }),
}));

vi.mock('../components/three/track/TrackCanvas', () => ({
  TrackCanvas: () => createElement('div', { 'data-testid': 'mock-track-canvas' }),
}));

vi.mock('../network/multiplayerClient', () => ({
  multiplayerClient: {
    connected: false,
    playerId: null,
    room: null,
    remoteBuffers: new Map(),
    setCallbacks: vi.fn(),
    connect: vi.fn(),
    createPrivateRoom: vi.fn(),
    joinPrivateRoom: vi.fn(),
    toggleReady: vi.fn(),
    updateVehicle: vi.fn(),
    updateSettings: vi.fn(),
    startRace: vi.fn(),
    returnToLobby: vi.fn(),
    leaveRoom: vi.fn(),
    emitTransform: vi.fn(),
  },
}));
