import { defineConfig } from 'vitest/config'
import { iconData } from './plugins/iconData.ts'

// Separate from vite.config.ts on purpose: the PWA plugin and the Vue SFC
// pipeline have nothing to do with unit tests of plain TS modules (the sync
// layer), and would only slow every run down. The icon data plugin is the
// exception: modules import its generated `virtual:` icon data.
export default defineConfig({
  plugins: [iconData()],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    setupFiles: ['src/test/setup.ts'],
  },
})
