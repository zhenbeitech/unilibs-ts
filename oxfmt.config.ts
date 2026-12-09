import { defineConfig } from 'oxfmt';

export default defineConfig({
  semi: true,
  singleQuote: true,
  trailingComma: 'all',
  printWidth: 180,
  tabWidth: 2,
  bracketSpacing: true,
  insertFinalNewline: true,
  ignorePatterns: ['node_modules/**', 'dist/**', '*.js', 'fixtures/**'],
});
