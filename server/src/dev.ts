import { existsSync } from 'node:fs';
import process from 'node:process';

// Load the documented server/.env file before importing modules that read
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY during initialization.
if (existsSync('.env')) {
  if (typeof process.loadEnvFile !== 'function') {
    console.warn('This Node.js version cannot load server/.env automatically; provide server variables in the process environment.');
  } else {
    process.loadEnvFile('.env');
  }
}

await import('./index.js');
