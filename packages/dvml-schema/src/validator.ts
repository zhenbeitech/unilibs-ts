/**
 * AJV 校验器（Draft 2020-12）。协议校验唯一入口：
 * - validatePageJson：页面 JSON（保存/发布前 console 侧第一道，服务端另有权威校验）
 * - validateManifestJson：物料 Manifest（registry 注册时把关）
 * - compilePropsValidator：按物料 propsSchema 编译 props 校验器（x-* 非标准关键字，strict 关闭）
 */
import Ajv2020 from 'ajv/dist/2020.js';
import {
  DVML_ROUTE_PATTERN,
  actionSchemaJson,
  componentManifestSchemaJson,
  dataSchemaJson,
  dataSourceSchemaJson,
  nodeSchemaJson,
  pageSchemaJson,
  themeSchemaJson,
} from './schemas.js';
import type { ErrorObject } from 'ajv';

import type { DvmlAction, SchemaIssue, SchemaResult } from './types.js';

/**
 * AJV 依赖 new Function 动态生成校验代码；小程序运行时（weapp）禁动态代码生成，
 * 任何一次 compile 都会抛错。因此 AJV 实例与 schema 编译一律惰性 + 失败闩：
 * 不可用时协议层降级放行（degraded），页面合法性由服务端发布前的权威校验保证，
 * 渲染侧另有 UnknownNode 兜底。
 */
type AjvValidateFn = ((data: unknown) => boolean) & { errors?: Array<ErrorObject> | null };
type AjvInstance = {
  addSchema: (schema: unknown) => unknown;
  compile: (schema: unknown) => unknown;
};

let codegenUnavailable = false;
let ajvInstance: AjvInstance | null = null;
let addedSharedSchemas = false;
const compiledCache = new Map<string, AjvValidateFn | null>();

function getAjv(): AjvInstance {
  if (!ajvInstance) {
    ajvInstance = new Ajv2020({ allErrors: true, strict: false }) as unknown as AjvInstance;
  }
  return ajvInstance;
}

function compileOrLatch(cacheKey: string, schema: object): AjvValidateFn | null {
  if (codegenUnavailable) return null;
  if (compiledCache.has(cacheKey)) return compiledCache.get(cacheKey)!;
  let compiled: AjvValidateFn | null = null;
  try {
    const ajv = getAjv();
    if (!addedSharedSchemas) {
      ajv.addSchema(nodeSchemaJson);
      ajv.addSchema(themeSchemaJson);
      ajv.addSchema(actionSchemaJson);
      ajv.addSchema(dataSchemaJson);
      ajv.addSchema(dataSourceSchemaJson);
      addedSharedSchemas = true;
    }
    const candidate = ajv.compile(schema) as unknown;
    compiled = typeof candidate === 'function' ? (candidate as AjvValidateFn) : null;
  } catch {
    compiled = null;
  }
  if (!compiled) {
    codegenUnavailable = true;
  }
  compiledCache.set(cacheKey, compiled);
  return compiled;
}

/** 运行时 schema 校验是否可用（false = 已降级放行；编辑器/测试环境恒为 true） */
export function schemaCodegenAvailable(): boolean {
  return !codegenUnavailable;
}

function validateCompiled(cacheKey: string, schema: object, input: unknown): SchemaResult {
  const compiled = compileOrLatch(cacheKey, schema);
  if (!compiled) {
    return { ok: true, issues: [], degraded: true };
  }
  const ok = compiled(input) === true;
  return ok ? { ok: true, issues: [] } : { ok: false, issues: toIssues(compiled.errors) };
}

function toIssues(errors: Array<ErrorObject> | null | undefined): Array<SchemaIssue> {
  return (errors ?? []).map((error) => ({
    path: error.instancePath || '/',
    message: String(error.message ?? 'invalid'),
  }));
}

export function validatePageJson(input: unknown): SchemaResult {
  return validateCompiled('page', pageSchemaJson, input);
}

export function validateManifestJson(input: unknown): SchemaResult {
  return validateCompiled('manifest', componentManifestSchemaJson, input);
}

export type PropsValidator = (props: unknown) => SchemaResult;

const propsValidatorCache = new Map<string, PropsValidator>();

/**
 * 按物料 propsSchema 编译 props 校验器（同 schema 复用缓存）。
 * 抛错 = schema 本身不合法，应在物料契约测试期暴露。
 */
export function compilePropsValidator(type: string, propsSchema: Record<string, unknown>): PropsValidator {
  const cached = propsValidatorCache.get(type);
  if (cached) return cached;
  const compiled = compileOrLatch(`props:${type}`, propsSchema);
  const validator: PropsValidator = compiled
    ? (props) => {
        const ok = compiled(props) === true;
        return ok ? { ok: true, issues: [] } : { ok: false, issues: toIssues(compiled.errors) };
      }
    : // codegen 不可用（小程序）：跳过 props 协议校验，服务端发布校验兜底
      () => ({ ok: true, issues: [], degraded: true });
  propsValidatorCache.set(type, validator);
  return validator;
}

/** 校验任意 schema 文档本身是否为合法 2020-12（测试/CI 用） */
export function isJsonSchemaValid(schema: unknown): boolean {
  const ajv = getAjv() as unknown as { validateSchema: (schema: unknown) => boolean | null };
  return ajv.validateSchema(schema) === true;
}

const routePattern = new RegExp(DVML_ROUTE_PATTERN);

/** 路由注册表目标合法性（navigate.target / jump setter 共用；dvml:/app:/http(s)） */
export function isValidRouteTarget(target: unknown): boolean {
  return typeof target === 'string' && routePattern.test(target);
}

/** Action 结构校验（Inspector action setter 保存前把关；页面 JSON 校验走 node schema $ref） */
export function validateActionJson(input: unknown): SchemaResult {
  return validateCompiled('action', actionSchemaJson, input);
}

/** 动作类型窄化：形状非法返回 null（渲染侧安全下钻用） */
export function asDvmlAction(input: unknown): DvmlAction | null {
  return input !== null && typeof input === 'object' && validateActionJson(input).ok ? (input as DvmlAction) : null;
}
