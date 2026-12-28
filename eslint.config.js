import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['dist/', '_site/', 'node_modules/'] },
  js.configs.recommended,
  {
    rules: {
      eqeqeq: ['error', 'always'],
      'no-var': 'error',
      'prefer-const': 'error',
      'no-unused-vars': ['error', { caughtErrors: 'none' }],
    },
  },
  // The exporters escape control characters, so their patterns have to name them.
  { files: ['src/io/**'], rules: { 'no-control-regex': 'off' } },
  // The core knows nothing about browsers: no window, document or storage in scope.
  {
    files: ['src/core/**', 'src/io/**'],
    languageOptions: { globals: globals['shared-node-browser'] },
  },
  {
    files: ['src/store/**', 'src/ui/**', 'src/main.js'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['src/theme.js'],
    languageOptions: { globals: globals.browser, sourceType: 'script' },
    rules: { 'no-var': 'off' },
  },
  { files: ['web/**'], languageOptions: { globals: globals.serviceworker } },
  {
    files: ['tools/**', 'test/**', 'eslint.config.js'],
    languageOptions: { globals: globals.node },
  },
  // These also hold functions that are run in the page.
  {
    files: ['test/browser.js', 'test/app*.test.js'],
    languageOptions: { globals: globals.browser },
  },
];
