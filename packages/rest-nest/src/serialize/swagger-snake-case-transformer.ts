/**
 * Swagger OpenAPI spec 入站参数 snake_case 转换（REST_API_STANDARD §五：wire 全 snake_case）
 *
 * OpenAPI 文档即 wire 契约的机器可读形态：DTO/参数在代码侧是 camelCase，
 * 出文档时把入站（请求方向）命名翻成 snake_case，与 RequestCamelizePipe（入站
 * snake→camel）+ ResponseSnakifyInterceptor（出站 camel→snake）组成闭环。
 *
 * 只处理请求方向的参数命名：
 * - parameters[].name（query/path/header 参数）
 * - components/schemas.*.properties（request body DTO 的属性名）
 * - components/schemas.*.required（同步属性名）
 */

import snakecaseKeys from 'snakecase-keys';

/** 将单个字符串从 camelCase 转为 snake_case */
function toSnakeCase(str: string): string {
  // 全小写或已有下划线的不转
  if (str === str.toLowerCase() || str.includes('_')) return str;
  return Object.keys(snakecaseKeys({ [str]: true }, { deep: false }))[0];
}

/**
 * 递归处理 schema：只转 properties 的 key 和 required 数组的值。
 * OpenAPI 保留字段（type/description/allOf/$ref 等）不受影响。
 */
function transformSchemaProperties(schema: Record<string, unknown>): Record<string, unknown> {
  if (!schema || typeof schema !== 'object') return schema;

  const result: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(schema)) {
    switch (key) {
      case 'properties':
        if (typeof value === 'object' && value !== null) {
          // properties 的 key 是 DTO 属性名 → 逐键转 snake_case；值（子 schema）走结构化递归。
          // 不能对整个 value 做 snakecaseKeys({deep:true})：那会把 OpenAPI 结构关键词
          // 一并蛇形（allOf→all_of、additionalProperties→additional_properties），产出非法 OpenAPI。
          const finalProps: Record<string, unknown> = {};
          for (const [pk, pv] of Object.entries(value as Record<string, unknown>)) {
            finalProps[toSnakeCase(pk)] = typeof pv === 'object' && pv !== null ? transformSchemaProperties(pv as Record<string, unknown>) : pv;
          }
          result[key] = finalProps;
        } else {
          result[key] = value;
        }
        break;

      case 'required':
        if (Array.isArray(value)) {
          result[key] = value.map((item: string) => toSnakeCase(item));
        } else {
          result[key] = value;
        }
        break;

      case 'allOf':
      case 'oneOf':
      case 'anyOf':
        result[key] = (value as Array<Record<string, unknown>>).map(transformSchemaProperties);
        break;

      case 'items':
      case 'additionalProperties':
        if (typeof value === 'object' && value !== null) {
          result[key] = transformSchemaProperties(value as Record<string, unknown>);
        } else {
          result[key] = value;
        }
        break;

      default:
        result[key] = value;
    }
  }

  return result;
}

/**
 * 将 OpenAPI spec 中入站参数名从 camelCase 转为 snake_case
 */
export function swaggerSpecToSnakeCase(spec: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = { ...spec };

  // 1. 转换 paths 中所有 parameters[].name
  if (spec.paths && typeof spec.paths === 'object') {
    const newPaths: Record<string, unknown> = {};
    for (const [path, pathValue] of Object.entries(spec.paths as Record<string, unknown>)) {
      const pathItem = { ...(pathValue as Record<string, unknown>) };
      if (Array.isArray(pathItem.parameters)) {
        pathItem.parameters = pathItem.parameters.map((p) => {
          const param = { ...(p as Record<string, unknown>) };
          if (typeof param.name === 'string') {
            param.name = toSnakeCase(param.name);
          }
          return param;
        });
      }
      // per-operation parameters
      for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
        const op = pathItem[method];
        if (op && typeof op === 'object') {
          const opObj = { ...(op as Record<string, unknown>) };
          if (Array.isArray(opObj.parameters)) {
            opObj.parameters = opObj.parameters.map((p) => {
              const param = { ...(p as Record<string, unknown>) };
              if (typeof param.name === 'string') {
                param.name = toSnakeCase(param.name);
              }
              return param;
            });
          }
          pathItem[method] = opObj;
        }
      }
      newPaths[path] = pathItem;
    }
    result.paths = newPaths;
  }

  // 2. 转换 components/schemas 中所有 DTO 的 properties key 和 required 数组
  if (spec.components && typeof spec.components === 'object') {
    const components = { ...(spec.components as Record<string, unknown>) };
    if (components.schemas && typeof components.schemas === 'object') {
      const schemas = components.schemas as Record<string, unknown>;
      const newSchemas: Record<string, unknown> = {};
      for (const [schemaName, schemaValue] of Object.entries(schemas)) {
        newSchemas[schemaName] = transformSchemaProperties(schemaValue as Record<string, unknown>);
      }
      components.schemas = newSchemas;
    }
    result.components = components;
  }

  return result;
}
