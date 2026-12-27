import { Component, lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from 'react';
import { TRACK_CATALOG } from '@oist-racers/shared';
import { ShowroomCanvas } from './components/three/ShowroomCanvas';
import { TopHudBar } from './components/ui/TopHudBar';
import { audioEngine } from './engine/audioEngine';
import { supabase } from './lib/supabaseClient';
import { EventsScreen } from './screens/EventsScreen';
import { GameModesScreen } from './screens/GameModesScreen';
import { GarageScreen } from './screens/GarageScreen';
import { LeaderboardsScreen } from './screens/LeaderboardsScreen';
import { MainMenuScreen } from './screens/MainMenuScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { StartupSplash } from './components/ui/StartupSplash';
import { useGameStore, type ScreenId } from './state/useGameStore';

// Lazy-load heavy 3D/Physics & Auth/Multiplayer modules so Main Menu loads fast
const RacePreviewScreen = lazy(() =>
  import('./screens/RacePreviewScreen').then((m) => ({ default: m.RacePreviewScreen }))
);
const MultiplayerLobbyScreen = lazy(() =>
  import('./screens/MultiplayerLobbyScreen').then((m) => ({
    default: m.MultiplayerLobbyScreen,
  }))
);
const AccountScreen = lazy(() =>
  import('./screens/AccountScreen').then((m) => ({ default: m.AccountScreen }))
);

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-[#060913] p-6 text-center text-slate-100">
          <div className="glass-panel-bright max-w-md rounded-2xl p-6 space-y-4">
            <h1 className="font-display text-xl font-black uppercase text-rose-400">
              Graphics / Runtime Recovery
            </h1>
            <p className="text-xs text-slate-300">
              {this.state.message || 'An unexpected rendering error occurred.'}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-lg bg-cyan-400 px-5 py-2 font-display text-xs font-black uppercase text-slate-950"
            >
              Reload OIST RACERS
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const SCREEN_TITLES: Record<ScreenId, { title?: string; subtitle?: string }> = {
  menu: {},
  garage: { title: 'Garage', subtitle: '3D Vehicle Showcase & Workshop' },
  modes: { title: 'Game Modes', subtitle: 'Choose Race Format & District' },
  multiplayer: { title: 'Multiplayer', subtitle: 'Private Racing Lobbies (Server-Authoritative)' },
  account: { title: 'Driver Profile', subtitle: 'Account, Daily Rewards & Progression' },
  events: { title: 'Festival Events', subtitle: 'Featured Seasonal Challenges' },
  leaderboards: { title: 'Leaderboards', subtitle: 'Track Records & Street Ranks' },
  settings: { title: 'Settings', subtitle: 'Graphics, Audio & Controls' },
  'race-preview': { title: 'OIST Harbor Bay Circuit', subtitle: 'Playable 3D Circuit' },
};

export function App() {
  const [canvasReady, setCanvasReady] = useState(false);
  const [initialCarReady, setInitialCarReady] = useState(false);
  const [videoFinished, setVideoFinished] = useState(false);
  const gameReady = canvasReady && initialCarReady;
  const splashVisible = !(gameReady && videoFinished);
  const markVideoFinished = useCallback(() => setVideoFinished(true), []);
  const markCanvasReady = useCallback(() => setCanvasReady(true), []);
  const markInitialCarReady = useCallback(() => setInitialCarReady(true), []);
  const currentScreen = useGameStore((s) => s.currentScreen);
  const selectedTrackId = useGameStore((s) => s.selectedTrackId);
  const toastMessage = useGameStore((s) => s.toastMessage);
  const navigate = useGameStore((s) => s.navigate);
  const hydrateFromCloud = useGameStore((s) => s.hydrateFromCloud);

  // Restore persistent Supabase session across page refreshes
  useEffect(() => {
    if (!supabase) return;
    void supabase.auth.getSession().then(({ data }) => {
      if (data.session?.user) {
        void hydrateFromCloud(data.session.user.id, data.session.user.email ?? null);
      }
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        void hydrateFromCloud(session.user.id, session.user.email ?? null);
      }
    });
    return () => {
      sub.subscription.unsubscribe();
    };
  }, [hydrateFromCloud]);

  // ESC shortcut returns to Main Menu from sub-screens
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && currentScreen !== 'menu') {
        navigate('menu');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentScreen, navigate]);

  // Cleanup Web Audio on unmount
  useEffect(() => {
    return () => audioEngine.stopAmbientMusic();
  }, []);

  const activeTrack = TRACK_CATALOG.find((t) => t.id === selectedTrackId) ?? TRACK_CATALOG[0];
  const meta =
    currentScreen === 'race-preview'
      ? { title: activeTrack.name, subtitle: `${activeTrack.district} • ${activeTrack.timeOfDay}` }
      : SCREEN_TITLES[currentScreen];

  return (
    <AppErrorBoundary>
      <div className="relative min-h-screen w-full overflow-x-hidden bg-[#060913] text-slate-100">
        {currentScreen !== 'race-preview' && (
          <ShowroomCanvas onCanvasReady={markCanvasReady} onInitialCarReady={markInitialCarReady} />
        )}

        {currentScreen !== 'menu' && currentScreen !== 'garage' && currentScreen !== 'race-preview' && (
          <div className="bg-hud-grid pointer-events-none fixed inset-0 z-0 opacity-60" />
        )}

        {currentScreen !== 'race-preview' && (
          <TopHudBar title={meta.title} subtitle={meta.subtitle} />
        )}

        <main>
          <Suspense
            fallback={
              <div className="relative z-10 flex h-[60vh] items-center justify-center font-display text-sm font-bold uppercase tracking-[0.25em] text-cyan-300">
                Loading Module...
              </div>
            }
          >
            {currentScreen === 'menu' && <MainMenuScreen />}
            {currentScreen === 'garage' && <GarageScreen />}
            {currentScreen === 'modes' && <GameModesScreen />}
            {currentScreen === 'multiplayer' && <MultiplayerLobbyScreen />}
            {currentScreen === 'account' && <AccountScreen />}
            {currentScreen === 'events' && <EventsScreen />}
            {currentScreen === 'leaderboards' && <LeaderboardsScreen />}
            {currentScreen === 'settings' && <SettingsScreen />}
            {currentScreen === 'race-preview' && <RacePreviewScreen />}
          </Suspense>
        </main>

        {toastMessage && (
          <div
            role="status"
            className="glass-panel-bright fixed bottom-6 right-6 z-50 rounded-xl px-4 py-3 font-tech text-xs font-bold uppercase tracking-wider text-cyan-200 shadow-2xl"
          >
            {toastMessage}
          </div>
        )}
      </div>
      <StartupSplash visible={splashVisible} onVideoFinished={markVideoFinished} />
    </AppErrorBoundary>
  );
}

export default App;
