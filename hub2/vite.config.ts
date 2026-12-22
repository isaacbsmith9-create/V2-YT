import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Served at /hub2/ so the legacy pages at the repo root keep working.
export default defineConfig({
  base: '/hub2/',
  plugins: [react()],
  test: { environment: 'jsdom', include: ['src/**/*.test.ts', 'src/**/*.test.tsx'] },
});
