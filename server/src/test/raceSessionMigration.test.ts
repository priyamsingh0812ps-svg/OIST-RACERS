import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  new URL('../../../supabase/migrations/005_race_sessions.sql', import.meta.url),
  'utf8'
);

describe('race session migration contract', () => {
  it('creates persistent session and player records with server-issued session IDs', () => {
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS public\.race_sessions/);
    expect(migration).toMatch(/id uuid PRIMARY KEY[\s\S]*room_code text NOT NULL/);
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS public\.race_session_players/);
    expect(migration).toContain('UNIQUE (race_session_id, player_id)');
    expect(migration).toContain('user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL');
    expect(migration).toContain("'disconnected', 'left', 'finished', 'dnf'");
  });

  it('keeps session tables private and limits finalization to the server role', () => {
    expect(migration).toContain('ALTER TABLE public.race_sessions ENABLE ROW LEVEL SECURITY');
    expect(migration).toContain('ALTER TABLE public.race_session_players ENABLE ROW LEVEL SECURITY');
    expect(migration).toContain('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.race_sessions TO service_role');
    expect(migration).toContain("IF auth.role() IS DISTINCT FROM 'service_role' THEN");
    expect(migration).toContain('GRANT EXECUTE ON FUNCTION public.finalize_race_session(uuid, jsonb) TO service_role');
  });

  it('stores compact lifecycle/final data and does not define per-frame movement storage', () => {
    expect(migration).toContain('finish_position');
    expect(migration).toContain('finish_time_ms');
    expect(migration).not.toMatch(/CREATE TABLE IF NOT EXISTS public\.(?:race_session_transforms|race_snapshots)/i);
  });
});
