import { describe, expect, it } from 'vitest';

import { bindValue } from './binding.js';

describe('Data Binding（原方案 §22：V1 仅 ${path} 模板）', () => {
  const scope = { item: { title: '标题', price: 9.9, tags: ['a', 'b'] }, page: { name: '门户' } };

  it('整串模板保留原始类型', () => {
    expect(bindValue('${item.price}', scope)).toBe(9.9);
    expect(bindValue('${item.tags}', scope)).toEqual(['a', 'b']);
  });

  it('内嵌模板做字符串插值', () => {
    expect(bindValue('${item.title} · ${page.name}', scope)).toBe('标题 · 门户');
  });

  it('路径不存在插值为空串、整串为 undefined', () => {
    expect(bindValue('hi ${item.missing}', scope)).toBe('hi ');
    expect(bindValue('${item.missing}', scope)).toBeUndefined();
  });

  it('非字符串原样返回，对象/数组递归绑定', () => {
    expect(bindValue(42, scope)).toBe(42);
    expect(bindValue({ a: '${item.title}', list: ['${item.price}'] }, scope)).toEqual({ a: '标题', list: [9.9] });
  });
});
