import '@testing-library/jest-dom';

// Mock import.meta.env for Vite env variables
(globalThis as any).import = { meta: { env: {
  VITE_MAIN_BACKEND_URL: 'http://localhost:9000',
  VITE_SUPABASE_URL: 'https://test.supabase.co',
  VITE_SUPABASE_ANON_KEY: 'test-anon-key',
  VITE_VEO_SERVICE_URL: 'http://localhost:9001',
  VITE_VOICE_SERVICE_URL: 'http://localhost:9002',
}}};
