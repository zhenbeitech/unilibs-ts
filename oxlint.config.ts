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
    // 私有成员约定 `_xxx`（dvml-core 编辑器内部状态）与内部重试标记 `_retryWithToken`
    // （auth-hooks 测试断言）是刻意命名，不视为违例
    'no-underscore-dangle': ['warn', { allowAfterThis: true, allow: ['_retryWithToken'] }],
    'no-unused-vars': 'off',
    'no-useless-catch': 'off',
    'no-useless-escape': 'off',
    'no-extraneous-class': 'off',
    'no-empty-file': 'off',
    'no-useless-constructor': 'off', // NestJS decorator class 常见，误报
    'no-unassigned-vars': 'off',
  },
  overrides: [
    {
      // swc AST 最小结构（SwcNode[key: string]: unknown）在窄化前只能 any——已尽量收窄；
      // prisma-pagination 泛化接受任意 Prisma 模型方法，参数边界无法比 any 更窄
      files: ['packages/utils/src/plugin.ts', 'packages/utils/src/transformers.ts', 'packages/rest/src/protocol/prisma-pagination.ts', 'packages/rest/src/protocol/pagination-dto.spec.ts'],
      rules: {
        'typescript/no-explicit-any': 'off',
      },
    },
  ],
  ignorePatterns: ['**/*.js', 'node_modules/**', 'dist/**'],
  env: {
    node: true,
    jest: true,
  },
});
