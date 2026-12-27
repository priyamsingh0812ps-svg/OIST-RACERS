import { useEffect, useState } from 'react';
import { Medal, Play, Trophy, Users } from 'lucide-react';
import {
  GAME_MODES,
  TRACK_CATALOG,
  type GameModeId,
} from '@oist-racers/shared';
import { audioEngine } from '../engine/audioEngine';
import {
  fetchFriendsXpLeaderboard,
  fetchGlobalXpLeaderboard,
  fetchTrackTimesLeaderboard,
  type CloudXpLeaderboardEntry,
  type CloudTrackTimeEntry,
} from '../network/accountService';
import { useGameStore } from '../state/useGameStore';

export function LeaderboardsScreen() {
  const pageSize = 25;
  const [boardTab, setBoardTab] = useState<'global-xp' | 'friends-xp' | 'track-times'>(
    'global-xp'
  );
  const [modeFilter, setModeFilter] = useState<'all' | GameModeId>('all');
  const [trackFilter, setTrackFilter] = useState('all');
  const [globalRows, setGlobalRows] = useState<CloudXpLeaderboardEntry[]>([]);
  const [friendRows, setFriendRows] = useState<CloudXpLeaderboardEntry[]>([]);
  const [trackRows, setTrackRows] = useState<CloudTrackTimeEntry[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const authUserId = useGameStore((s) => s.authUserId);
  const friends = useGameStore((s) => s.friends);
  const settings = useGameStore((s) => s.settings);
  const launchModePreview = useGameStore((s) => s.launchModePreview);
  const navigate = useGameStore((s) => s.navigate);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setLoadError(null);
      if (page === 0) {
        if (boardTab === 'global-xp') setGlobalRows([]);
        if (boardTab === 'friends-xp') setFriendRows([]);
        if (boardTab === 'track-times') setTrackRows([]);
      }
      try {
        const offset = page * pageSize;
        const result = boardTab === 'track-times'
          ? await fetchTrackTimesLeaderboard({ modeId: modeFilter, trackId: trackFilter, offset, pageSize, currentUserId: authUserId })
          : boardTab === 'global-xp'
            ? await fetchGlobalXpLeaderboard(authUserId, offset, pageSize)
            : authUserId
              ? await fetchFriendsXpLeaderboard(authUserId, friends.map((f) => f.friendId), offset, pageSize)
              : { rows: [], hasMore: false };
        if (!active) return;
        setHasMore(result.hasMore);
        setLoadError(result.error ?? null);
        if (boardTab === 'track-times') {
          setTrackRows((previous) => page === 0 ? result.rows as CloudTrackTimeEntry[] : [...previous, ...result.rows as CloudTrackTimeEntry[]]);
        } else {
          const rows = result.rows as CloudXpLeaderboardEntry[];
          if (boardTab === 'global-xp') setGlobalRows((previous) => page === 0 ? rows : [...previous, ...rows]);
          else setFriendRows((previous) => page === 0 ? rows : [...previous, ...rows]);
        }
      } catch (error) {
        if (active) setLoadError(error instanceof Error ? error.message : 'Could not load leaderboard data.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [boardTab, authUserId, friends, modeFilter, trackFilter, page]);

  const clickSfx = (pitch = 600) =>
    audioEngine.playUiClick(settings.masterVolume, settings.sfxVolume, pitch);

  return (
    <div className="animate-screen-in relative z-10 mx-auto max-w-6xl space-y-5 px-5 pb-10 md:px-8">
      {/* Header & Board Type Tabs */}
      <div className="glass-panel flex flex-col justify-between gap-4 rounded-2xl p-5 md:flex-row md:items-center">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500/20 border border-emerald-400/40">
            <Trophy className="h-6 w-6 text-emerald-400" />
          </div>
          <div>
            <h2 className="font-display text-xl font-black uppercase text-white">
              Street Leaderboards
            </h2>
            <p className="font-tech text-xs uppercase tracking-wider text-slate-400">
              Global XP Rankings, Crew Friends & Track Benchmarks
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'global-xp', label: 'Global XP' },
            { id: 'friends-xp', label: 'Friends Crew' },
            { id: 'track-times', label: 'Track Times' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                clickSfx(620);
                setBoardTab(tab.id as typeof boardTab);
                setPage(0);
              }}
              className={`rounded-lg px-3.5 py-2 font-tech text-xs font-bold uppercase tracking-wider transition ${
                boardTab === tab.id
                  ? 'bg-cyan-400 text-slate-950'
                  : 'bg-slate-900/80 text-slate-300 hover:bg-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Global XP or Friends XP Leaderboard */}
      {loadError && (
        <div role="status" className="glass-panel rounded-xl border border-rose-400/30 px-4 py-3 text-xs text-rose-200">
          Leaderboard sync failed: {loadError}
        </div>
      )}

      {boardTab !== 'track-times' ? (
        <div className="glass-panel overflow-hidden rounded-2xl">
          {boardTab === 'friends-xp' && !authUserId ? (
            <div className="p-8 text-center space-y-3">
              <Users className="mx-auto h-8 w-8 text-pink-400" />
              <p className="text-sm text-slate-300">
                Sign in to your OIST Driver Account to view and compete on your Friends Crew
                leaderboard.
              </p>
              <button
                type="button"
                onClick={() => navigate('account')}
                className="rounded-lg bg-cyan-400 px-4 py-2 font-display text-xs font-black uppercase text-slate-950"
              >
                Sign In / Register
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-700/70 bg-slate-900/80 font-tech text-xs uppercase tracking-[0.18em] text-slate-400">
                    <th className="px-5 py-3.5">Rank</th>
                    <th className="px-5 py-3.5">Driver</th>
                    <th className="px-5 py-3.5">Level</th>
                    <th className="px-5 py-3.5">Wins / Races</th>
                    <th className="px-5 py-3.5 text-right">Driver XP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {loading ? (
                    <tr>
                      <td colSpan={5} className="px-5 py-8 text-center text-xs text-slate-400">
                        Loading cloud rankings...
                      </td>
                    </tr>
                ) : (boardTab === 'global-xp' ? globalRows : friendRows).length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-5 py-8 text-center text-xs text-slate-400">
                        No cloud records found yet. Register an account and complete races to claim
                        the #1 spot!
                      </td>
                    </tr>
                  ) : (
                    (boardTab === 'global-xp' ? globalRows : friendRows).map((row) => (
                      <tr
                        key={row.userId}
                        className={row.isSelf ? 'bg-cyan-500/10' : 'hover:bg-slate-900/60'}
                      >
                        <td className="px-5 py-3.5 font-display font-black text-amber-300">
                          #{row.rank}
                        </td>
                        <td className="px-5 py-3.5">
                          <span className="mr-2 rounded bg-slate-800 px-1.5 py-0.5 font-tech text-[11px] font-bold text-cyan-300">
                            [{row.clubTag}]
                          </span>
                          <span className="font-semibold text-white">{row.username}</span>
                        </td>
                        <td className="px-5 py-3.5 font-tech font-bold text-fuchsia-300">
                          Lv.{row.level}
                        </td>
                        <td className="px-5 py-3.5 text-slate-300">
                          {row.wins} / {row.totalRaces}
                        </td>
                        <td className="px-5 py-3.5 text-right font-display font-bold text-emerald-300">
                          {row.xp.toLocaleString()} XP
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        /* Track Times Tab */
        <div className="space-y-3">
          <label className="flex items-center gap-2 font-tech text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Track
            <select value={trackFilter} onChange={(event) => { setTrackFilter(event.target.value); setPage(0); }}
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200">
              <option value="all">All Tracks</option>
              {TRACK_CATALOG.map((track) => <option key={track.id} value={track.id}>{track.name}</option>)}
            </select>
          </label>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => {
                clickSfx(580);
                setModeFilter('all');
                setPage(0);
              }}
              className={`rounded-lg px-3 py-1.5 font-tech text-xs font-bold uppercase tracking-wider transition ${
                modeFilter === 'all'
                  ? 'bg-cyan-400 text-slate-950'
                  : 'bg-slate-900/80 text-slate-300 hover:bg-slate-800'
              }`}
            >
              All Modes
            </button>
            {GAME_MODES.filter((m) => m.id !== 'multiplayer').map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => {
                  clickSfx(600);
                  setModeFilter(mode.id);
                  setPage(0);
                }}
                className={`rounded-lg px-3 py-1.5 font-tech text-xs font-bold uppercase tracking-wider transition ${
                  modeFilter === mode.id
                    ? 'bg-cyan-400 text-slate-950'
                    : 'bg-slate-900/80 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {mode.title}
              </button>
            ))}
          </div>

          <div className="glass-panel overflow-hidden rounded-2xl">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-700/70 bg-slate-900/80 font-tech text-xs uppercase tracking-[0.18em] text-slate-400">
                    <th className="px-5 py-3.5">Rank</th>
                    <th className="px-5 py-3.5">Driver</th>
                    <th className="px-5 py-3.5">Vehicle</th>
                    <th className="px-5 py-3.5">Mode & Track</th>
                    <th className="px-5 py-3.5 text-right">Time / Score</th>
                    <th className="px-5 py-3.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {trackRows.map((row, idx) => {
                    const mode = GAME_MODES.find((m) => m.id === row.modeId);
                    const track = TRACK_CATALOG.find((t) => t.id === row.trackId);
                    return (
                      <tr
                        key={row.id}
                        className={`transition ${
                          row.isPlayer
                            ? 'bg-cyan-500/10 hover:bg-cyan-500/15'
                            : 'hover:bg-slate-900/60'
                        }`}
                      >
                        <td className="px-5 py-3.5 font-display font-black">
                          <span
                            className={`inline-flex items-center gap-1 ${
                              idx === 0
                                ? 'text-amber-300'
                                : idx === 1
                                  ? 'text-slate-200'
                                  : idx === 2
                                    ? 'text-orange-400'
                                    : 'text-slate-400'
                            }`}
                          >
                            {idx < 3 && <Medal className="h-4 w-4" />}#{row.rank}
                          </span>
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-2">
                            <span className="rounded bg-slate-800 px-1.5 py-0.5 font-tech text-[11px] font-bold text-cyan-300">
                              [{row.clubTag}]
                            </span>
                            <span
                              className={`font-semibold ${
                                row.isPlayer ? 'text-cyan-300' : 'text-white'
                              }`}
                            >
                              {row.driver}
                            </span>
                          </div>
                        </td>
                        <td className="px-5 py-3.5">
                          <span className="mr-2 rounded bg-slate-800 px-1.5 py-0.5 font-display text-[10px] font-bold text-fuchsia-300">
                            {row.carClass}
                          </span>
                          <span className="text-slate-200">{row.carName}</span>
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="font-tech text-xs font-bold uppercase text-slate-300">
                            {mode?.title}
                          </div>
                          <div className="text-xs text-slate-400">{track?.name}</div>
                        </td>
                        <td className="px-5 py-3.5 text-right font-display text-sm font-bold text-emerald-300">
                          {row.scoreLabel}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              clickSfx(700);
                              launchModePreview({
                                modeId: row.modeId,
                                trackId: row.trackId,
                              });
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-cyan-400/40 bg-cyan-500/10 px-3 py-1.5 font-tech text-xs font-bold uppercase tracking-wider text-cyan-300 transition hover:bg-cyan-400 hover:text-slate-950"
                          >
                            <Play className="h-3 w-3" />
                            Challenge
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {!loading && trackRows.length === 0 && (
                    <tr><td colSpan={6} className="px-5 py-8 text-center text-xs text-slate-400">
                      No verified lap records are available for this filter yet.
                    </td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {hasMore && (
        <div className="flex justify-center">
          <button type="button" disabled={loading} onClick={() => setPage((value) => value + 1)}
            className="rounded-lg border border-cyan-400/40 bg-cyan-500/10 px-5 py-2 font-tech text-xs font-bold uppercase tracking-wider text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-50">
            {loading ? 'Loading...' : 'Load More'}
          </button>
        </div>
      )}
    </div>
  );
}
