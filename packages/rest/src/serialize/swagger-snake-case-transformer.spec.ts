import { describe, expect, it } from 'vitest';
import { swaggerSpecToSnakeCase } from './swagger-snake-case-transformer.ts';

/**
 * OpenAPI 入站参数 snake_case 转换（§五 wire 全 snake_case）：
 * 只动请求方向命名（parameters[].name / schema properties / required），
 * OpenAPI 保留字段（type/description/$ref 等）原样。
 */
describe('swaggerSpecToSnakeCase', () => {
  it('path 级与 operation 级 parameters[].name 转 snake_case', () => {
    const out = swaggerSpecToSnakeCase({
      paths: {
        '/api/v1/agents': {
          parameters: [{ name: 'pageSize', in: 'query' }],
          get: { parameters: [{ name: 'agentType', in: 'query' }] },
          post: {},
        },
      },
    });
    const pathItem = (out.paths as Record<string, Record<string, unknown>>)['/api/v1/agents'];
    expect(pathItem.parameters).toEqual([{ name: 'page_size', in: 'query' }]);
    expect((pathItem.get as Record<string, unknown>).parameters).toEqual([{ name: 'agent_type', in: 'query' }]);
  });

  it('schema properties key 与 required 值同步转换；保留字段不动', () => {
    const out = swaggerSpecToSnakeCase({
      components: {
        schemas: {
          CreateAgentReq: {
            type: 'object',
            required: ['displayName', 'modelId'],
            properties: {
              displayName: { type: 'string', description: 'camel 描述保留' },
              modelId: { type: 'string' },
              already_snake: { type: 'number' },
            },
          },
        },
      },
    });
    const schema = ((out.components as Record<string, unknown>).schemas as Record<string, Record<string, unknown>>).CreateAgentReq;
    expect(schema.required).toEqual(['display_name', 'model_id']);
    expect(Object.keys(schema.properties as Record<string, unknown>).sort()).toEqual(['already_snake', 'display_name', 'model_id']);
    expect(schema.type).toBe('object');
    expect((schema.properties as Record<string, Record<string, unknown>>).display_name.description).toBe('camel 描述保留');
  });

  it('嵌套 items / allOf / additionalProperties 内层 properties 递归转换', () => {
    const out = swaggerSpecToSnakeCase({
      components: {
        schemas: {
          BatchReq: {
            type: 'object',
            properties: {
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: { childName: { type: 'string' } },
                },
              },
              meta: {
                allOf: [{ type: 'object', properties: { metaKey: { type: 'string' } } }],
              },
              extra: {
                type: 'object',
                additionalProperties: { type: 'object', properties: { anyKey: { type: 'string' } } },
              },
            },
          },
        },
      },
    });
    const schema = ((out.components as Record<string, unknown>).schemas as Record<string, Record<string, unknown>>).BatchReq;
    const props = schema.properties as Record<string, Record<string, unknown>>;
    expect(Object.keys(((props.items as Record<string, unknown>).items as Record<string, unknown>).properties as Record<string, unknown>)).toEqual(['child_name']);
    const allOf = (props.meta as Record<string, unknown>).allOf as Array<Record<string, unknown>>;
    expect(Object.keys((allOf[0].properties as Record<string, unknown>))).toEqual(['meta_key']);
    const addl = (props.extra as Record<string, unknown>).additionalProperties as Record<string, unknown>;
    expect(Object.keys((addl.properties as Record<string, unknown>))).toEqual(['any_key']);
  });

  it('已是 snake/全小写的名字幂等直通；responses 出站 schema 不在处理面（本函数只管入站）', () => {
    const out = swaggerSpecToSnakeCase({
      paths: { '/health': { get: { parameters: [{ name: 'ready_only' }] } } },
    });
    const pathItem = (out.paths as Record<string, Record<string, unknown>>)['/health'];
    expect(((pathItem.get as Record<string, unknown>).parameters as Array<Record<string, unknown>>)[0].name).toBe('ready_only');
  });
});
