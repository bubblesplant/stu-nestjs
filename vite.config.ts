import { defineConfig } from 'vite-plus'

export default defineConfig({
  staged: {
    '*.{js,jsx,ts,tsx,mjs,cjs,mts,cts,json,jsonc,yaml,yml,md,css,scss}': 'vp check --fix',
    '*.vue': 'vp fmt --write',
  },
  fmt: {
    singleQuote: true,
    semi: false,
    ignorePatterns: [
      '**/dist/**',
      '**/coverage/**',
      '**/.vitepress/cache/**',
      '**/.vitepress/dist/**',
      'apps/template-nestjs-rspack/**',
    ],
  },
  lint: {
    ignorePatterns: [
      '**/dist/**',
      '**/coverage/**',
      '**/.vitepress/cache/**',
      '**/.vitepress/dist/**',
      '**/*.vue',
      'packages/utils/tests/consumer/**',
      'apps/template-nestjs-rspack/**',
    ],
    jsPlugins: [{ name: 'vite-plus', specifier: 'vite-plus/oxlint-plugin' }],
    rules: { 'vite-plus/prefer-vite-plus-imports': 'error' },
    options: { typeAware: true, typeCheck: true },
  },
  run: {
    cache: { scripts: false, tasks: true },
    tasks: {
      quality: {
        command: ['pnpm format:check', 'pnpm lint', 'pnpm typecheck', 'pnpm test'],
        cache: false,
      },
    },
  },
})
