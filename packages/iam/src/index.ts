/**
 * @zhenbei/unilibs-ts-iam —— unilibs IAM 认证域 kit（对位 unilibs-go/iam 的 api/local 层）。
 *
 * 单一导出（0.3.0 起）：根入口聚合 api + local + uiam + facade，是唯一代码口；
 * `/nest`（NestJS guard 骨架，REST_API_STANDARD §九）是唯一豁免子路径——其
 * peer `@nestjs/common` 为 optional，桶式再导出会把纯 DI 消费方的根入口一并
 * 炸掉，故 Nest 消费方显式 `import ... from '@zhenbei/unilibs-ts-iam/nest'`。
 */

export * from './api/index.ts';
export * from './local/index.ts';
export * from './uiam/index.ts';
export * from './facade.ts';
