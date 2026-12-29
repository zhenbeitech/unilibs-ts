import { portalHomeExample } from '@zhenbei/unilibs-dvml-schema';
import { describe, expect, it } from 'vitest';

import { createBuiltinMaterialRegistry } from './registry.js';
import { MAX_NODES, validatePage } from './validator.js';

const registry = createBuiltinMaterialRegistry();

const base = () => JSON.parse(JSON.stringify(portalHomeExample));

function codes(result: ReturnType<typeof validatePage>): Array<string> {
  return result.issues.map((issue) => issue.code);
}

describe('三层 PageValidator（原方案 §34）', () => {
  it('示例页与空页通过', () => {
    expect(validatePage(base(), registry).ok).toBe(true);
    expect(validatePage({ schemaVersion: '1.0', page: { id: 'p', name: 'x', root: { id: 'root', type: 'page' } } }, registry).ok).toBe(true);
  });

  it('Layer3 未知组件类型', () => {
    const page = base();
    page.page.root.children![0]!.type = 'hotel-card';
    const result = validatePage(page, registry);
    expect(codes(result)).toContain('UNKNOWN_TYPE');
  });

  it('Layer2 重复 id', () => {
    const page = base();
    page.page.root.children![0]!.id = 'gap-1';
    expect(codes(validatePage(page, registry))).toContain('DUPLICATE_ID');
  });

  it('Layer2 非容器组件不允许有子节点（原方案 §7：商品卡不能拖进 Button）', () => {
    const page = base();
    page.page.root.children![4]!.children = [{ id: 'x1', type: 'text', props: { text: 'x' } }];
    expect(codes(validatePage(page, registry))).toContain('CHILDREN_NOT_ALLOWED');
  });

  it('Layer3 未知 style 键拒绝（原方案 §25 白名单）', () => {
    const page = base();
    page.page.root.children![0]!.style = { animation: 'spin' };
    expect(codes(validatePage(page, registry))).toContain('UNKNOWN_STYLE');
  });

  it('Layer3 物料未声明的白名单 style 拒绝', () => {
    const page = base();
    page.page.root.children![0]!.style = { position: 'absolute' }; // banner 未声明 position
    expect(codes(validatePage(page, registry))).toContain('STYLE_NOT_ALLOWED');
  });

  it('Layer3 主题 token 引用缺失拒绝', () => {
    const page = base();
    page.page.root.children![0]!.style = { margin: '$theme.spacing.xl' };
    expect(codes(validatePage(page, registry))).toContain('THEME_REF_MISSING');
  });

  it('Layer3 props 违反物料 propsSchema 拒绝（banner.interval 越界）', () => {
    const page = base();
    (page.page.root.children![0]!.props! as Record<string, unknown>)['interval'] = 10;
    expect(codes(validatePage(page, registry))).toContain('INVALID_PROPS');
  });

  it('Layer3 节点数超上限拒绝', () => {
    const root = { id: 'root', type: 'page', children: [] as Array<unknown> };
    for (let i = 0; i <= MAX_NODES; i += 1) {
      root.children.push({ id: `n${i}`, type: 'spacer', props: { height: 4 } });
    }
    const result = validatePage({ schemaVersion: '1.0', page: { id: 'p', name: 'x', root } }, registry);
    expect(codes(result)).toContain('TOO_MANY_NODES');
  });

  it('Layer1 结构非法（缺 schemaVersion）报 SCHEMA', () => {
    const page = base();
    delete page.schemaVersion;
    expect(codes(validatePage(page, registry))).toContain('SCHEMA');
  });
});

describe('M5 Data/Action 校验', () => {
  it('data.source 引用未定义数据源报 MISSING_DATASOURCE', () => {
    const page = base();
    page.page.root.children![0]!.data = { source: 'nope' };
    expect(codes(validatePage(page, registry))).toContain('MISSING_DATASOURCE');
  });

  it('data.source 引用已定义数据源通过', () => {
    const page = base();
    page.page.root.children![0]!.data = { source: 'contentFeed' };
    expect(validatePage(page, registry).ok).toBe(true);
  });

  it('数据源类型未知报 UNKNOWN_DATASOURCE_TYPE', () => {
    const page = base();
    page.dataSources = { evil: { type: 'request', url: 'http://intranet' } };
    expect(codes(validatePage(page, registry))).toContain('UNKNOWN_DATASOURCE_TYPE');
  });

  it('dataSources productFeed 通过（goods-list 绑定公开产品流）', () => {
    const page = base();
    page.dataSources = { goodsFeed: { type: 'productFeed', catalogUuid: 'cat-1', sort: 'latest', limit: 10 } };
    const result = validatePage(page, registry);
    expect(codes(result)).not.toContain('UNKNOWN_DATASOURCE_TYPE');
    expect(result.ok).toBe(true);
  });

  it('navigate 目标不在路由注册表报 INVALID_ROUTE', () => {
    const page = base();
    page.page.root.children![0]!.events = { tap: { type: 'navigate', target: 'javascript:alert(1)' } };
    expect(codes(validatePage(page, registry))).toContain('INVALID_ROUTE');
  });

  it('路由注册表三类目标全部通过', () => {
    const page = base();
    const targets = ['dvml:about', 'app:/pages/content/index?shareUuid=x', 'https://example.com'];
    targets.forEach((target, index) => {
      page.page.root.children![index]!.events = { tap: { type: 'navigate', target } };
    });
    expect(validatePage(page, registry).ok).toBe(true);
  });
});
