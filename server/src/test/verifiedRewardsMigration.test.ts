import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  new URL('../../../supabase/migrations/007_verified_rewards_and_lap_times.sql', import.meta.url),
  'utf8',
);

describe('verified race rewards migration', () => {
  it('derives payouts and records from locked server standings in one transaction', () => {
    expect(migration).toContain('CREATE UNIQUE INDEX IF NOT EXISTS idx_race_history_session_user');
    expect(migration).toContain('Expected exactly one verified participant for this account');
    expect(migration).toContain('FOR UPDATE');
    expect(migration).toContain("v_player.reward_claimed_at IS NOT NULL");
    expect(migration).toContain('SET reward_claimed_at = now()');
    expect(migration).toContain("v_session.mode_id = 'drag'");
    expect(migration).toContain('v_player.finish_position');
    expect(migration).toContain('v_player.finish_time_ms');
    expect(migration).toContain('v_player.best_lap_ms');
    expect(migration).toContain('public.record_verified_session_race(');
    expect(migration).toContain("auth.role() IS DISTINCT FROM 'service_role'");
    expect(migration).toMatch(/CREATE OR REPLACE FUNCTION public\.record_verified_session_race_reward\(\s*p_session_id uuid,\s*p_user_id uuid\s*\)/);
  });
});
