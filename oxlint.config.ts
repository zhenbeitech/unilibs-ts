import { defineConfig } from 'oxlint';

export default defineConfig({
  plugins: ['typescript'],
  categories: {
    correctness: 'error',
    suspicious: 'warn',
  },
  rules: {
    'typescript/explicit-function-return-type': 'off',
    'typescript/explicit-module-boundary-types': 'off',
    'typescript/no-explicit-any': 'warn',
    // swc AST 最小结构（SwcNode[key: string]: unknown）在窄化前只能 any——已尽量收窄
    'no-unused-vars': 'off',
    'no-useless-catch': 'off',
    'no-useless-escape': 'off',
    'no-extraneous-class': 'off',
    'no-empty-file': 'off',
    'no-useless-constructor': 'off', // NestJS decorator class 常见，误报
    'no-unassigned-vars': 'off',
  },
  ignorePatterns: ['**/*.js', 'node_modules/**', 'dist/**'],
  env: {
    node: true,
    jest: true,
  },
});
