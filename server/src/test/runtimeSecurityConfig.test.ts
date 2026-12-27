import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const example = readFileSync(new URL('../../../.env.example', import.meta.url), 'utf8');
const serverAdmin = readFileSync(new URL('../db/supabaseAdmin.ts', import.meta.url), 'utf8');
const browserClient = readFileSync(new URL('../../../client/src/lib/supabaseClient.ts', import.meta.url), 'utf8');
const serverEntry = readFileSync(new URL('../index.ts', import.meta.url), 'utf8');
const serverDevBootstrap = readFileSync(new URL('../dev.ts', import.meta.url), 'utf8');
const rootPackage = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as {
  scripts: { dev: string };
};

describe('runtime secret and origin configuration', () => {
  it('keeps the service-role key server-only and exposes only anon browser credentials', () => {
    expect(example).toContain('SUPABASE_SERVICE_ROLE_KEY=');
    expect(example).not.toContain('VITE_SUPABASE_SERVICE_ROLE_KEY');
    expect(serverAdmin).toContain('process.env.SUPABASE_SERVICE_ROLE_KEY');
    expect(browserClient).toContain('VITE_SUPABASE_ANON_KEY');
    expect(browserClient).not.toContain('SERVICE_ROLE');
  });

  it('requires explicit production origins and server Supabase credentials', () => {
    expect(serverEntry).toContain("process.env.NODE_ENV === 'production'");
    expect(serverEntry).toContain("CLIENT_ORIGINS.includes('*')");
    expect(serverEntry).toContain('if (!isSupabaseAdminReady)');
  });

  it('starts both local processes and allows Vite fallback port 5174 in development', () => {
    expect(rootPackage.scripts.dev).toBe('node scripts/dev.mjs');
    expect(serverEntry).toContain('http://localhost:5174');
    expect(serverEntry).toContain('http://127.0.0.1:5174');
    expect(serverDevBootstrap).toContain("process.loadEnvFile('.env')");
    expect(serverDevBootstrap.indexOf("process.loadEnvFile('.env')")).toBeLessThan(
      serverDevBootstrap.indexOf("await import('./index.js')")
    );
  });
});
