import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, host: true },
  test: { include: ['tests/unit/**/*.test.ts'] },
  build: { chunkSizeWarningLimit: 2000, target: 'es2020' },
});
