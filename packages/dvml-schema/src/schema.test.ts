import { describe, expect, it } from 'vitest';

import portalHomeExample from './examples/portal-home.json';
import { BUILTIN_MATERIALS } from './materials/index.js';
import { actionSchemaJson, componentManifestSchemaJson, dataSchemaJson, dataSourceSchemaJson, nodeSchemaJson, pageSchemaJson, themeSchemaJson } from './schemas.js';
import { compilePropsValidator, isJsonSchemaValid, validateManifestJson, validatePageJson } from './validator.js';

const PROTOCOL_SCHEMAS = [
  ['node', nodeSchemaJson],
  ['page', pageSchemaJson],
  ['theme', themeSchemaJson],
  ['component-manifest', componentManifestSchemaJson],
  ['action', actionSchemaJson],
  ['data', dataSchemaJson],
  ['data-source', dataSourceSchemaJson],
] as const;

describe('DVML 协议 Schema', () => {
  it('七套协议文档本身都是合法 JSON Schema 2020-12', () => {
    for (const [name, schema] of PROTOCOL_SCHEMAS) {
      expect(isJsonSchemaValid(schema), `${name} schema 非法`).toBe(true);
    }
  });

  it('示例页 portal-home 通过页面校验', () => {
    const result = validatePageJson(portalHomeExample);
    expect(result.issues).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('全部内置物料 manifest 合法，且 scaffold 的 props 过各自 propsSchema', () => {
    expect(BUILTIN_MATERIALS.length).toBe(37);
    for (const manifest of BUILTIN_MATERIALS) {
      const manifestResult = validateManifestJson(manifest);
      expect(manifestResult.issues, `${manifest.type} manifest 非法`).toEqual([]);

      const validator = compilePropsValidator(manifest.type, manifest.propsSchema);
      const scaffoldProps = manifest.editor?.scaffold?.props ?? {};
      const propsResult = validator(scaffoldProps);
      expect(propsResult.issues, `${manifest.type} scaffold props 非法`).toEqual([]);

      if (manifest.uiSchema) {
        for (const field of manifest.uiSchema) {
          // events.* 前缀寻址节点 events（Action DSL），不在 propsSchema 里
          if (field.prop.startsWith('events.')) continue;
          // 点分路径（嵌套段，如 card.layout）沿 properties 逐段下钻；单段即顶层键
          let cursor: unknown = manifest.propsSchema;
          for (const segment of field.prop.split('.')) {
            const properties = (cursor as { properties?: Record<string, unknown> })?.properties;
            expect(properties, `${manifest.type} uiSchema.prop=${field.prop} 无对应 propsSchema 属性`).toHaveProperty(segment);
            cursor = properties?.[segment];
          }
        }
      }
    }
  });
});

describe('页面 JSON 拒绝矩阵', () => {
  const base = () => JSON.parse(JSON.stringify(portalHomeExample));

  it('缺少 schemaVersion 拒绝', () => {
    const page = base();
    delete page['schemaVersion'];
    expect(validatePageJson(page).ok).toBe(false);
  });

  it('schemaVersion 非 1.0 拒绝（协议升级必须走 Migrator）', () => {
    const page = base();
    page['schemaVersion'] = '2.0';
    expect(validatePageJson(page).ok).toBe(false);
  });

  it('节点缺 id 拒绝', () => {
    const page = base();
    delete (page['page'] as Record<string, unknown>)['root'];
    expect(validatePageJson(page).ok).toBe(false);
  });

  it('节点 type 带大写/下划线拒绝（type 只允许 kebab-case）', () => {
    const page = base();
    const root = (page['page'] as Record<string, unknown>)['root'] as Record<string, unknown>;
    root['type'] = 'My_Page';
    expect(validatePageJson(page).ok).toBe(false);
  });

  it('节点未知字段拒绝（不允许静默吞不兼容字段，原方案 §58）', () => {
    const page = base();
    const root = (page['page'] as Record<string, unknown>)['root'] as Record<string, unknown>;
    root['hotelId'] = '123';
    expect(validatePageJson(page).ok).toBe(false);
  });

  it('children 非数组拒绝', () => {
    const page = base();
    const root = (page['page'] as Record<string, unknown>)['root'] as Record<string, unknown>;
    root['children'] = 'not-an-array';
    expect(validatePageJson(page).ok).toBe(false);
  });

  it('顶层混入 components 拒绝（组件清单属于 Material Registry，不属于页面 JSON）', () => {
    const page = base();
    page['components'] = [];
    expect(validatePageJson(page).ok).toBe(false);
  });

  it('M5 节点 data/events 合法通过（Action/Data DSL 并入 node schema）', () => {
    const page = base();
    const root = (page['page'] as Record<string, unknown>)['root'] as Record<string, unknown>;
    root['data'] = { source: 'contentFeed' };
    root['events'] = { tap: { type: 'navigate', target: 'dvml:about' } };
    expect(validatePageJson(page).ok).toBe(true);
  });

  it('events.tap 动作类型未知拒绝', () => {
    const page = base();
    const root = (page['page'] as Record<string, unknown>)['root'] as Record<string, unknown>;
    root['events'] = { tap: { type: 'call', target: 'x' } };
    expect(validatePageJson(page).ok).toBe(false);
  });

  it('openUrl 非 http(s) 拒绝（安全红线）', () => {
    const page = base();
    const root = (page['page'] as Record<string, unknown>)['root'] as Record<string, unknown>;
    root['events'] = { tap: { type: 'openUrl', url: 'javascript:alert(1)' } };
    expect(validatePageJson(page).ok).toBe(false);
  });

  it('navigate 缺 target 拒绝', () => {
    const page = base();
    const root = (page['page'] as Record<string, unknown>)['root'] as Record<string, unknown>;
    root['events'] = { tap: { type: 'navigate' } };
    expect(validatePageJson(page).ok).toBe(false);
  });

  it('dataSources request 合法（GET + http(s)/根相对 url，端内直连）', () => {
    const page = base();
    page['dataSources'] = {
      remote: { type: 'request', method: 'GET', url: 'https://api.example.com/recommend' },
      local: { type: 'request', url: '/api/v1/public/widgets' },
    };
    expect(validatePageJson(page).ok).toBe(true);
  });

  it('dataSources request 非法 url/方法拒绝（非 http(s)、POST、多余字段）', () => {
    const makeBase = () => base();
    const cases = [
      { type: 'request', url: 'ftp://x/y' },
      { type: 'request', url: 'javascript:alert(1)' },
      { type: 'request', method: 'POST', url: 'https://api.example.com/x' },
      { type: 'request' },
      { type: 'request', url: 'https://api.example.com/x', extra: 1 },
    ];
    for (const [index, source] of cases.entries()) {
      const page = base();
      page['dataSources'] = { bad: source };
      expect(validatePageJson(page).ok, `case ${index}`).toBe(false);
    }
  });

  it('dataSources 源类型未知拒绝', () => {
    const page = base();
    page['dataSources'] = { evil: { type: 'graphql', url: 'http://intranet' } };
    expect(validatePageJson(page).ok).toBe(false);
  });

  it('dataSources contentFeed limit 越界拒绝', () => {
    const page = base();
    page['dataSources'] = { contentFeed: { type: 'contentFeed', limit: 999 } };
    expect(validatePageJson(page).ok).toBe(false);
  });

  it('dataSources productFeed 合法（绑定公开产品流，全字段）', () => {
    const page = base();
    page['dataSources'] = {
      goodsFeed: { type: 'productFeed', catalogUuid: 'cat-1', keyword: '衬衫', sort: 'title', limit: 20 },
    };
    expect(validatePageJson(page).ok).toBe(true);
  });

  it('dataSources productFeed 仅 type 通过（其余字段走运行时缺省）', () => {
    const page = base();
    page['dataSources'] = { goodsFeed: { type: 'productFeed' } };
    expect(validatePageJson(page).ok).toBe(true);
  });

  it('dataSources productFeed sort 扩展四值：price_asc / price_desc 通过', () => {
    const page = base();
    page['dataSources'] = {
      asc: { type: 'productFeed', sort: 'price_asc' },
      desc: { type: 'productFeed', sort: 'price_desc' },
    };
    expect(validatePageJson(page).ok).toBe(true);
  });

  it('dataSources productFeed 非法拒绝（limit 越界/sort 越界/多余字段）', () => {
    const cases = [
      { type: 'productFeed', limit: 0 },
      { type: 'productFeed', limit: 999 },
      { type: 'productFeed', sort: 'price' },
      { type: 'productFeed', sort: 'popular' },
      { type: 'productFeed', url: 'https://api.example.com/x' },
    ];
    for (const [index, source] of cases.entries()) {
      const page = base();
      page['dataSources'] = { bad: source };
      expect(validatePageJson(page).ok, `case ${index}`).toBe(false);
    }
  });
});

describe('Manifest 拒绝矩阵', () => {
  it('缺 propsSchema 拒绝', () => {
    const manifest = { ...BUILTIN_MATERIALS[0] } as Record<string, unknown>;
    delete manifest['propsSchema'];
    expect(validateManifestJson(manifest).ok).toBe(false);
  });

  it('category 越界拒绝', () => {
    const manifest = { ...BUILTIN_MATERIALS[0], category: 'whatever' } as unknown;
    expect(validateManifestJson(manifest).ok).toBe(false);
  });

  it('type 带大写拒绝', () => {
    const manifest = { ...BUILTIN_MATERIALS[0], type: 'Banner' } as unknown;
    expect(validateManifestJson(manifest).ok).toBe(false);
  });
});
