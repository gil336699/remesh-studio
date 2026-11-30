import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Relative asset paths, so the built site works from any address: a GitHub Pages
  // subfolder such as /growth-studio/, another host, or a custom domain.
  base: './',
  plugins: [react()],
  test: {
    environment: 'node',
    // Only the app's tests; scratch scripts in local/ (gitignored) stay out.
    include: ['src/**/*.test.ts'],
    // Engine tests run real remeshes; CI machines take about twice as long as a laptop.
    testTimeout: 30_000,
  },
})
