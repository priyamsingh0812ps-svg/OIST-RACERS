import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { computeAuthoritativeRaceRewards } from '../db/supabaseAdmin.js';

const server = readFileSync(new URL('../index.ts', import.meta.url), 'utf8');
const client = readFileSync(new URL('../../../client/src/network/accountService.ts', import.meta.url), 'utf8');
const migration = readFileSync(
  new URL('../../../supabase/migrations/007_verified_rewards_and_lap_times.sql', import.meta.url),
  'utf8',
);

describe('verified reward settlement contract', () => {
  it('keeps current reward balancing on the server', () => {
    expect(computeAuthoritativeRaceRewards({
      modeId: 'solo', position: 1, totalRacers: 6, driftScore: 0, isMultiplayer: true,
    })).toEqual({ credits: 29970, xp: 2511 });
    expect(computeAuthoritativeRaceRewards({
      modeId: 'solo', position: 2, totalRacers: 6, driftScore: 0, isMultiplayer: true,
    })).toEqual({ credits: 19481, xp: 1632 });
    expect(computeAuthoritativeRaceRewards({
      modeId: 'drag', position: 1, totalRacers: 2, driftScore: 0, isMultiplayer: true,
    })).toEqual({ credits: 22000, xp: 1600 });
  });

  it('accepts only a session ID and settles only from database final standings', () => {
    expect(client).toContain('JSON.stringify({ sessionId })');
    expect(server).toContain("parseRaceSessionClaim(req.body)");
    expect(server).toContain("'record_verified_session_race_reward'");
    expect(server).not.toContain('raceCompleteSchema');
    expect(migration).toContain('CREATE UNIQUE INDEX IF NOT EXISTS idx_race_history_session_user');
    expect(migration).toContain('reward_claimed_at');
    expect(migration).toContain('FOR UPDATE');
  });

  it('rejects repeat payouts and updates progression, wallet, ledger, history and records atomically', () => {
    expect(migration).toContain("RAISE EXCEPTION 'Race reward has already been claimed'");
    expect(migration).toContain('INSERT INTO public.race_history');
    expect(migration).toContain('INSERT INTO public.transactions');
    expect(migration).toContain('UPDATE public.wallets');
    expect(migration).toContain('UPDATE public.player_progression');
    expect(migration).toContain('INSERT INTO public.lap_records');
  });
});
