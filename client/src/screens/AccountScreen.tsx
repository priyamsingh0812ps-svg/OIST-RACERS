import { useState } from 'react';
import {
  Award,
  CheckCircle2,
  Check,
  Clock3,
  Coins,
  Gift,
  History,
  LogIn,
  LogOut,
  Save,
  Shield,
  Trophy,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { audioEngine } from '../engine/audioEngine';
import { isSupabaseConfigured } from '../lib/supabaseClient';
import { signInWithEmail, signUpWithUsername } from '../network/accountService';
import { useGameStore } from '../state/useGameStore';

export function AccountScreen() {
  const authUserId = useGameStore((s) => s.authUserId);
  const authEmail = useGameStore((s) => s.authEmail);
  const cloudSyncing = useGameStore((s) => s.cloudSyncing);
  const cloudError = useGameStore((s) => s.cloudError);
  const driverName = useGameStore((s) => s.driverName);
  const clubTag = useGameStore((s) => s.clubTag);
  const bio = useGameStore((s) => s.bio);
  const avatarColor = useGameStore((s) => s.avatarColor);
  const driverLevel = useGameStore((s) => s.driverLevel);
  const driverXp = useGameStore((s) => s.driverXp);
  const credits = useGameStore((s) => s.credits);
  const totalRaces = useGameStore((s) => s.totalRaces);
  const wins = useGameStore((s) => s.wins);
  const losses = useGameStore((s) => s.losses);
  const dailyReward = useGameStore((s) => s.dailyReward);
  const achievements = useGameStore((s) => s.achievements);
  const raceHistory = useGameStore((s) => s.raceHistory);
  const friends = useGameStore((s) => s.friends);
  const friendRequests = useGameStore((s) => s.friendRequests);
  const settings = useGameStore((s) => s.settings);

  const hydrateFromCloud = useGameStore((s) => s.hydrateFromCloud);
  const logoutAccount = useGameStore((s) => s.logoutAccount);
  const claimDailyReward = useGameStore((s) => s.claimDailyReward);
  const saveProfileDetails = useGameStore((s) => s.saveProfileDetails);
  const addFriend = useGameStore((s) => s.addFriend);
  const removeFriend = useGameStore((s) => s.removeFriend);
  const respondFriendRequest = useGameStore((s) => s.respondFriendRequest);
  const navigate = useGameStore((s) => s.navigate);
  const showToast = useGameStore((s) => s.showToast);

  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [authMsg, setAuthMsg] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [editClub, setEditClub] = useState(clubTag);
  const [editBio, setEditBio] = useState(bio);
  const [editAvatarColor, setEditAvatarColor] = useState(avatarColor);
  const [friendInput, setFriendInput] = useState('');

  const clickSfx = (pitch = 620) =>
    audioEngine.playUiClick(settings.masterVolume, settings.sfxVolume, pitch);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    clickSfx(680);
    setAuthBusy(true);
    setAuthMsg(null);
    const res = await signInWithEmail(email, password);
    if (!res.ok) {
      setAuthBusy(false);
      setAuthMsg(res.error);
      return;
    }
    await hydrateFromCloud(res.userId, email);
    setAuthBusy(false);
    showToast('Welcome back to OIST RACERS!');
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    clickSfx(700);
    setAuthBusy(true);
    setAuthMsg(null);
    const res = await signUpWithUsername(email, password, username);
    if (!res.ok) {
      setAuthBusy(false);
      setAuthMsg(res.error);
      return;
    }
    if (res.needsEmailConfirm) {
      setAuthBusy(false);
      setAuthMsg('Account created! Please check your email to confirm, then sign in.');
      setAuthTab('login');
      return;
    }
    await hydrateFromCloud(res.userId, email);
    setAuthBusy(false);
    showToast('Account created & 125,000 CR granted!');
  };

  const todayUtc = new Date().toISOString().slice(0, 10);
  const claimedToday = dailyReward.last_claimed_date === todayUtc;
  const xpIntoLevel = driverXp % 500;
  const xpProgressPct = Math.min(100, Math.round((xpIntoLevel / 500) * 100));

  if (!authUserId) {
    return (
      <div className="animate-screen-in relative z-10 mx-auto max-w-md px-5 pb-10 pt-4">
        <section className="glass-panel-bright rounded-2xl p-6 space-y-5">
          <div className="text-center space-y-1">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-cyan-500/20 border border-cyan-400/40">
              <Shield className="h-6 w-6 text-cyan-400" />
            </div>
            <h2 className="font-display text-xl font-black uppercase text-white">
              OIST Driver Account
            </h2>
            <p className="text-xs text-slate-300">
              Sign in or register to save your garage, XP, credits, achievements, and leaderboards
              to Supabase.
            </p>
          </div>

          {!isSupabaseConfigured && (
            <div className="rounded-lg border border-amber-400/40 bg-amber-500/15 p-3 text-xs text-amber-200">
              Supabase environment variables are not set. Guest mode remains fully playable.
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                clickSfx(600);
                setAuthTab('login');
                setAuthMsg(null);
              }}
              className={`rounded-lg py-2 font-tech text-xs font-bold uppercase tracking-wider transition ${
                authTab === 'login'
                  ? 'bg-cyan-400 text-slate-950'
                  : 'bg-slate-900/80 text-slate-300 hover:bg-slate-800'
              }`}
            >
              Login
            </button>
            <button
              type="button"
              onClick={() => {
                clickSfx(620);
                setAuthTab('register');
                setAuthMsg(null);
              }}
              className={`rounded-lg py-2 font-tech text-xs font-bold uppercase tracking-wider transition ${
                authTab === 'register'
                  ? 'bg-cyan-400 text-slate-950'
                  : 'bg-slate-900/80 text-slate-300 hover:bg-slate-800'
              }`}
            >
              Register
            </button>
          </div>

          {authMsg && (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/50 bg-rose-500/15 px-3 py-2 text-xs text-rose-200"
            >
              {authMsg}
            </div>
          )}

          <form onSubmit={authTab === 'login' ? handleLogin : handleRegister} className="space-y-3">
            {authTab === 'register' && (
              <label className="block space-y-1">
                <span className="font-tech text-xs uppercase tracking-wider text-slate-300">
                  Unique Username
                </span>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={24}
                  placeholder="e.g. Kaito_Drift"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-950/85 px-3 py-2 text-sm text-white outline-none focus:border-cyan-400"
                />
              </label>
            )}

            <label className="block space-y-1">
              <span className="font-tech text-xs uppercase tracking-wider text-slate-300">
                Email Address
              </span>
              <input
                type="email"
                required
                placeholder="driver@oistracers.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950/85 px-3 py-2 text-sm text-white outline-none focus:border-cyan-400"
              />
            </label>

            <label className="block space-y-1">
              <span className="font-tech text-xs uppercase tracking-wider text-slate-300">
                Password
              </span>
              <input
                type="password"
                required
                minLength={6}
                placeholder="Min 6 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950/85 px-3 py-2 text-sm text-white outline-none focus:border-cyan-400"
              />
            </label>

            <button
              type="submit"
              disabled={authBusy || !isSupabaseConfigured}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 py-3 font-display text-xs font-black uppercase tracking-wider text-slate-950 transition hover:brightness-110 disabled:opacity-50"
            >
              {authTab === 'login' ? (
                <>
                  <LogIn className="h-4 w-4" />
                  {authBusy ? 'Signing In...' : 'Sign In'}
                </>
              ) : (
                <>
                  <UserPlus className="h-4 w-4" />
                  {authBusy ? 'Creating Account...' : 'Create Account'}
                </>
              )}
            </button>
          </form>

          <button
            type="button"
            onClick={() => navigate('menu')}
            className="w-full text-center font-tech text-xs uppercase tracking-wider text-slate-400 hover:text-white"
          >
            Continue as Guest
          </button>
        </section>
      </div>
    );
  }

  return (
    <div className="animate-screen-in relative z-10 mx-auto max-w-6xl space-y-5 px-5 pb-10 md:px-8">
      {cloudError && (
        <div className="rounded-xl border border-amber-400/50 bg-amber-500/15 px-4 py-3 text-xs text-amber-100">
          Cloud sync note: {cloudError}
        </div>
      )}

      {/* Top Profile & Progression Summary */}
      <div className="grid gap-5 lg:grid-cols-12">
        <section className="glass-panel-bright rounded-2xl p-5 lg:col-span-7 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-700/70 pb-4">
            <div className="flex items-center gap-3.5">
              <div
                className="flex h-14 w-14 items-center justify-center rounded-2xl font-display text-xl font-black text-slate-950 shadow-lg"
                style={{ backgroundColor: avatarColor }}
              >
                {driverName.slice(0, 2).toUpperCase()}
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="rounded bg-slate-800 px-2 py-0.5 font-tech text-xs font-bold text-cyan-300">
                    [{clubTag}]
                  </span>
                  <h2 className="font-display text-xl font-black text-white">{driverName}</h2>
                </div>
                <p className="text-xs text-slate-400">{authEmail ?? 'Cloud Synced Driver'}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                clickSfx(500);
                void logoutAccount();
              }}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-tech text-xs font-bold uppercase text-slate-300 hover:border-rose-400 hover:text-rose-200"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>

          {/* Level & XP Bar */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-display font-bold uppercase text-fuchsia-300">
                Rep Level {driverLevel}
              </span>
              <span className="font-tech text-slate-300">
                {driverXp.toLocaleString()} XP ({xpIntoLevel}/500 to Lv.{driverLevel + 1})
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-fuchsia-500 to-cyan-400 transition-all"
                style={{ width: `${xpProgressPct}%` }}
              />
            </div>
          </div>

          {/* Stats Grid */}
          <div className="grid grid-cols-4 gap-2 rounded-xl bg-slate-900/75 p-3 text-center">
            <div>
              <div className="font-tech text-[10px] uppercase text-slate-400">Balance</div>
              <div className="font-display text-sm font-black text-amber-300">
                {credits.toLocaleString()} CR
              </div>
            </div>
            <div>
              <div className="font-tech text-[10px] uppercase text-slate-400">Races</div>
              <div className="font-display text-sm font-black text-white">{totalRaces}</div>
            </div>
            <div>
              <div className="font-tech text-[10px] uppercase text-slate-400">Wins</div>
              <div className="font-display text-sm font-black text-emerald-300">{wins}</div>
            </div>
            <div>
              <div className="font-tech text-[10px] uppercase text-slate-400">Losses</div>
              <div className="font-display text-sm font-black text-rose-300">{losses}</div>
            </div>
          </div>

          {/* Permitted Profile Fields Editor */}
          <div className="grid gap-3 sm:grid-cols-3 pt-1">
            <label className="space-y-1">
              <span className="font-tech text-[11px] uppercase text-slate-300">Club Tag</span>
              <input
                type="text"
                maxLength={6}
                value={editClub}
                onChange={(e) => setEditClub(e.target.value.toUpperCase())}
                className="w-full rounded-lg border border-slate-700 bg-slate-950/80 px-2.5 py-1.5 text-xs font-bold uppercase text-white outline-none focus:border-cyan-400"
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="font-tech text-[11px] uppercase text-slate-300">Driver Bio</span>
              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={120}
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-950/80 px-2.5 py-1.5 text-xs text-white outline-none focus:border-cyan-400"
                />
                <input
                  type="color"
                  aria-label="Avatar Color"
                  value={editAvatarColor}
                  onChange={(e) => setEditAvatarColor(e.target.value)}
                  className="h-8 w-9 cursor-pointer rounded border border-slate-700 bg-slate-950 p-0.5"
                />
                <button
                  type="button"
                  disabled={cloudSyncing}
                  onClick={() => {
                    clickSfx(660);
                    void saveProfileDetails({
                      clubTag: editClub,
                      bio: editBio,
                      avatarColor: editAvatarColor,
                    });
                  }}
                  className="flex items-center gap-1 rounded-lg bg-cyan-400 px-3 py-1.5 font-tech text-xs font-bold uppercase text-slate-950"
                >
                  <Save className="h-3.5 w-3.5" />
                  Save
                </button>
              </div>
            </label>
          </div>
        </section>

        {/* Daily Login Rewards */}
        <section className="glass-panel flex flex-col justify-between rounded-2xl p-5 lg:col-span-5 space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Gift className="h-5 w-5 text-amber-400" />
                <h3 className="font-display text-base font-black uppercase text-white">
                  Daily Login Rewards
                </h3>
              </div>
              <span className="rounded bg-amber-500/20 px-2 py-0.5 font-tech text-xs font-bold text-amber-300">
                Streak: {dailyReward.streak_days}d
              </span>
            </div>
            <p className="text-xs text-slate-300">
              Claim once every UTC day. Consecutive logins build up to a Day 7 mega bonus!
            </p>

            <div className="grid grid-cols-7 gap-1.5">
              {[1, 2, 3, 4, 5, 6, 7].map((day) => {
                const done = day <= dailyReward.streak_days;
                return (
                  <div
                    key={day}
                    className={`rounded-lg border p-2 text-center ${
                      done
                        ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                        : 'border-slate-700 bg-slate-900/70 text-slate-400'
                    }`}
                  >
                    <div className="font-tech text-[10px] uppercase">D{day}</div>
                    <div className="font-display text-[11px] font-bold">
                      {((4000 + day * 2500) / 1000).toFixed(1)}k
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            disabled={claimedToday}
            onClick={() => {
              clickSfx(760);
              void claimDailyReward();
            }}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 py-3 font-display text-xs font-black uppercase tracking-wider text-slate-950 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <Coins className="h-4 w-4" />
            {claimedToday ? 'Claimed Today — Come Back Tomorrow' : 'Claim Today’s Reward'}
          </button>
        </section>
      </div>

      {/* Achievements + Friends + Race History */}
      <div className="grid gap-5 lg:grid-cols-12">
        {/* Achievements */}
        <section className="glass-panel rounded-2xl p-5 lg:col-span-6 space-y-3">
          <div className="flex items-center gap-2">
            <Award className="h-5 w-5 text-cyan-400" />
            <h3 className="font-display text-base font-black uppercase text-white">
              Achievements ({achievements.filter((a) => a.unlocked).length} / {achievements.length})
            </h3>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {achievements.map((ach) => (
              <div
                key={ach.id}
                className={`rounded-xl border p-3 ${
                  ach.unlocked
                    ? 'border-emerald-400/40 bg-emerald-500/10'
                    : 'border-slate-800 bg-slate-900/70 opacity-75'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-display text-xs font-bold text-white">{ach.title}</span>
                  {ach.unlocked && <CheckCircle2 className="h-4 w-4 text-emerald-400" />}
                </div>
                <p className="mt-1 text-[11px] text-slate-300">{ach.description}</p>
                <div className="mt-2 font-tech text-[11px] font-bold text-amber-300">
                  +{ach.reward_credits.toLocaleString()} CR • +{ach.reward_xp} XP
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Friends Crew */}
        <section className="glass-panel rounded-2xl p-5 lg:col-span-6 space-y-3">
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-pink-400" />
            <h3 className="font-display text-base font-black uppercase text-white">
              Crew & Friends ({friends.length})
            </h3>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              placeholder="Add friend by exact username..."
              value={friendInput}
              onChange={(e) => setFriendInput(e.target.value)}
              className="flex-1 rounded-lg border border-slate-700 bg-slate-950/80 px-3 py-2 text-xs text-white outline-none focus:border-cyan-400"
            />
            <button
              type="button"
              onClick={async () => {
                if (!friendInput.trim()) return;
                clickSfx(660);
                const res = await addFriend(friendInput.trim());
                if (res.ok) setFriendInput('');
                else if (res.error) showToast(res.error);
              }}
              className="rounded-lg bg-cyan-400 px-3.5 py-2 font-tech text-xs font-bold uppercase text-slate-950"
            >
              Add
            </button>
          </div>

          {friendRequests.length > 0 && (
            <div className="space-y-2 rounded-xl border border-slate-700/70 bg-slate-950/45 p-3">
              <p className="font-tech text-[11px] font-bold uppercase tracking-wider text-amber-300">
                Friend Requests
              </p>
              {friendRequests.map((request) => (
                <div key={request.requestId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-900/75 px-3 py-2 text-xs">
                  <div>
                    <span className="mr-1.5 text-cyan-300">[{request.clubTag}]</span>
                    <span className="font-bold text-white">{request.username}</span>
                    <span className="ml-2 text-slate-400">
                      {request.direction === 'incoming' ? 'wants to join your crew' : 'request sent'}
                    </span>
                  </div>
                  {request.direction === 'incoming' ? (
                    <div className="flex gap-1.5">
                      <button type="button" onClick={() => void respondFriendRequest(request.requestId, 'accept')}
                        className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-1 font-tech text-[10px] font-bold uppercase text-emerald-300 hover:bg-emerald-500/25">
                        <Check className="h-3 w-3" /> Accept
                      </button>
                      <button type="button" onClick={() => void respondFriendRequest(request.requestId, 'reject')}
                        className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-2 py-1 font-tech text-[10px] font-bold uppercase text-rose-300 hover:bg-rose-500/25">
                        <X className="h-3 w-3" /> Decline
                      </button>
                    </div>
                  ) : (
                    <button type="button" onClick={() => void respondFriendRequest(request.requestId, 'cancel')}
                      className="inline-flex items-center gap-1 rounded-md bg-slate-800 px-2 py-1 font-tech text-[10px] font-bold uppercase text-slate-300 hover:bg-slate-700">
                      <Clock3 className="h-3 w-3" /> Cancel
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="max-h-48 space-y-2 overflow-y-auto">
            {friends.length === 0 ? (
              <p className="text-xs text-slate-400">
                No friends added yet. Add friends by username to compare XP on the Friends
                Leaderboard!
              </p>
            ) : (
              friends.map((f) => (
                <div
                  key={f.friendId}
                  className="flex items-center justify-between rounded-lg bg-slate-900/75 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="mr-1.5 text-cyan-300">[{f.clubTag}]</span>
                    <span className="font-bold text-white">{f.username}</span>
                    <span className="ml-2 text-slate-400">
                      Lv.{f.level} • {f.xp.toLocaleString()} XP
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void removeFriend(f.friendId)}
                    className="font-tech text-[11px] uppercase text-rose-300 hover:underline"
                  >
                    Remove
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Recent Race History */}
      <section className="glass-panel rounded-2xl p-5 space-y-3">
        <div className="flex items-center gap-2">
          <History className="h-5 w-5 text-emerald-400" />
          <h3 className="font-display text-base font-black uppercase text-white">
            Recent Sanctioned Race History
          </h3>
        </div>
        {raceHistory.length === 0 ? (
          <p className="text-xs text-slate-400">
            Complete a race while signed in to record verified race history and lap benchmarks.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-700/70 font-tech uppercase text-slate-400">
                  <th className="py-2 pr-4">Mode</th>
                  <th className="py-2 pr-4">Track</th>
                  <th className="py-2 pr-4">Pos</th>
                  <th className="py-2 pr-4">Time</th>
                  <th className="py-2 text-right">Rewards</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {raceHistory.map((h) => (
                  <tr key={h.id}>
                    <td className="py-2 pr-4 font-bold uppercase text-cyan-300">{h.mode_id}</td>
                    <td className="py-2 pr-4 text-slate-200">{h.track_id}</td>
                    <td className="py-2 pr-4 font-display font-bold text-white">
                      <span className="inline-flex items-center gap-1">
                        {h.position === 1 && <Trophy className="h-3 w-3 text-amber-300" />}P
                        {h.position}/{h.total_racers}
                      </span>
                    </td>
                    <td className="py-2 pr-4 text-slate-300">
                      {(h.race_time_ms / 1000).toFixed(2)}s
                    </td>
                    <td className="py-2 text-right font-tech font-bold text-amber-300">
                      +{h.credits_earned.toLocaleString()} CR / +{h.xp_earned} XP
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
