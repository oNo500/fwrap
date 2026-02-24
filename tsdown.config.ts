import { defineConfig } from 'tsdown'

import type { UserConfigExport } from 'tsdown'

const config: UserConfigExport = defineConfig({
  entry: ['src/index.ts'],
  format: 'esm',
  clean: true,
  dts: true,
  exports: true,
})

export default config
