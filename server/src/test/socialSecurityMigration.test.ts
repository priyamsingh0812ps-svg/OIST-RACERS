import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const migration = readFileSync(
  new URL('../../../supabase/migrations/008_social_requests_and_leaderboards.sql', import.meta.url),
  'utf8',
);

describe('friend request security migration', () => {
  it('removes direct client relationship writes and binds all actions to auth.uid()', () => {
    expect(migration).toContain('REVOKE ALL ON TABLE public.friends FROM PUBLIC, anon, authenticated');
    expect(migration).toContain('REVOKE UPDATE ON TABLE public.profiles FROM PUBLIC, anon, authenticated');
    expect(migration).toContain('GRANT UPDATE (username, club_tag, avatar_color, bio) ON TABLE public.profiles TO authenticated');
    expect(migration).toContain('DROP POLICY IF EXISTS friends_owner_insert');
    expect(migration).toContain('public.send_friend_request');
    expect(migration).toContain('public.respond_friend_request');
    expect(migration).toContain('public.remove_friend_connection');
    expect(migration.match(/auth\.uid\(\)/g)?.length).toBeGreaterThanOrEqual(3);
    expect(migration).toContain("p_action NOT IN ('accept', 'reject', 'cancel')");
    expect(migration).toContain('TO authenticated');
  });
});
