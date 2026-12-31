import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    files: ['src/components/ui/**/*.{ts,tsx}'],
    // shadcn exports component variants alongside components by design.
    rules: { 'react-refresh/only-export-components': 'off' },
  },
  {
    files: ['src/components/Circuit3D.tsx', 'src/components/overdrive/CircuitWorld.tsx'],
    // Three.js objects are mutated once per frame outside React state.
    rules: { 'react-hooks/immutability': 'off' },
  },
])
