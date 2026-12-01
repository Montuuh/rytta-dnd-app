import { defineConfig } from 'vitest/config'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 15_000,
    // A developer's .env.local may point files at the media Worker; tests use Storage by default.
    env: { VITE_MEDIA_URL: '', VITE_MEDIA_PUBLIC_URL: '' },
  },
})
