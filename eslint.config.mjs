// ESLint flat config (ESLint 9). Formatting is Prettier's job; this config
// only reports code-quality, React Hooks and accessibility problems.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'dist-electron/**',
      'dist-demo/**',
      'release/**',
      'build/**',
      'node_modules/**',
      'coverage/**',
      // Vendored, minified Tesseract OCR runtime (third-party code).
      'public/tesseract/**',
    ],
  },

  js.configs.recommended,

  // TypeScript sources: type-aware rules. Each area points at its own tsconfig
  // so one TypeScript program is built per area and reused for every file
  // (the root tsconfig.json only holds project references).
  {
    files: ['src/**/*.{ts,tsx}'],
    extends: [...tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' },
      ],
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      // Event handlers commonly pass async functions to React props.
      '@typescript-eslint/no-misused-promises': [
        'error',
        { checksVoidReturn: { attributes: false } },
      ],
      // Off: many functions are `async` to satisfy a Promise-returning contract
      // (every IPC handler, the Excel import/export services) so that thrown
      // errors and return values travel the same rejected/resolved path.
      '@typescript-eslint/require-await': 'off',
    },
  },

  // Main process and preload: Node globals.
  {
    files: ['src/main/**/*.ts', 'src/preload/**/*.ts'],
    languageOptions: {
      globals: { ...globals.node },
      parserOptions: { project: './tsconfig.main.json' },
    },
  },

  // Shared domain code runs in both processes: no environment globals. It is
  // part of both tsconfigs; the main one is used for linting.
  {
    files: ['src/shared/**/*.ts'],
    languageOptions: { parserOptions: { project: './tsconfig.main.json' } },
  },

  // Renderer: browser globals, React Hooks and accessibility rules.
  {
    files: ['src/renderer/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended, jsxA11y.flatConfigs.recommended],
    languageOptions: {
      globals: { ...globals.browser },
      parserOptions: { project: './tsconfig.renderer.json' },
    },
  },

  // Browser demo (in-memory window.api and its bootstrap): browser globals.
  {
    files: ['src/demo/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended, jsxA11y.flatConfigs.recommended],
    languageOptions: {
      globals: { ...globals.browser },
      parserOptions: { project: './tsconfig.demo.json' },
    },
  },

  // End-to-end tests (Playwright against the packaged app): Node + DOM types.
  {
    files: ['e2e/**/*.ts'],
    extends: [...tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      globals: { ...globals.node },
      parserOptions: { project: './tsconfig.e2e.json', tsconfigRootDir: import.meta.dirname },
    },
    rules: { '@typescript-eslint/no-non-null-assertion': 'off' },
  },
  // Tests: allow the usual test-only looseness.
  {
    files: ['src/**/*.test.{ts,tsx}', 'src/test/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/unbound-method': 'off',
    },
  },

  // Tooling files (configs, scripts): plain JS/TS rules without type information.
  {
    files: ['*.{js,mjs,cjs,ts,mts}', 'scripts/**/*.{js,mjs,cjs}'],
    extends: [tseslint.configs.recommended],
    languageOptions: { globals: { ...globals.node } },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },

  // Last: turn off rules that would fight Prettier's formatting.
  prettier,
);
