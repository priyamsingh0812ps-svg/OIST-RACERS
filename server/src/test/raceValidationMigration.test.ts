import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  new URL('../../../supabase/migrations/006_race_validation.sql', import.meta.url),
  'utf8',
);

describe('Phase 4 race validation migration', () => {
  it('makes reward claims one-time and gated by finalized server standings', () => {
    expect(migration).toContain('ADD COLUMN IF NOT EXISTS reward_claimed_at');
    expect(migration).toContain("status = 'finished'");
    expect(migration).toContain("v_player.connection_status <> 'finished'");
    expect(migration).toContain("v_player.reward_claimed_at IS NOT NULL");
    expect(migration).toContain('public.record_verified_race(');
    expect(migration).toContain('TO service_role');
  });
});
