import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * 小程序运行时降级路径（M12 实测回归）：weapp 禁动态代码生成（new Function），
 * AJV 编译必然失败。模块加载期的急切 compile 曾直接炸掉 dvml 页 bundle——
 * 现在编译惰性 + 失败闩，协议校验降级放行（degraded: true），合法性由
 * 服务端发布前权威校验保证。本文件模拟 codegen 全灭的运行时断言该语义。
 */
vi.mock('ajv/dist/2020.js', () => {
  class Ajv2020 {
    addSchema(): void {}

    compile(): unknown {
      throw new Error('new Function is not supported in this runtime');
    }

    validateSchema(): boolean {
      return true;
    }
  }
  return { Ajv2020, default: Ajv2020 };
});

afterEach(() => {
  vi.resetModules();
});

describe('schema 校验降级（codegen 不可用运行时）', () => {
  it('validatePageJson 降级放行并带 degraded 标记', async () => {
    const validator = await import('./validator.js');
    expect(validator.schemaCodegenAvailable()).toBe(true); // 尚未触发编译
    const result = validator.validatePageJson({ garbage: true });
    expect(result.ok).toBe(true);
    expect(result.degraded).toBe(true);
    expect(result.issues).toEqual([]);
    expect(validator.schemaCodegenAvailable()).toBe(false); // 失败闩已落下
  });

  it('validateManifestJson 与 validateActionJson 同样降级放行', async () => {
    const validator = await import('./validator.js');
    expect(validator.validateManifestJson({ garbage: true }).degraded).toBe(true);
    expect(validator.validateActionJson({ garbage: true }).degraded).toBe(true);
  });

  it('asDvmlAction 降级时保留对象窄化（渲染侧按 type 安全分发）', async () => {
    const validator = await import('./validator.js');
    const action = { type: 'toast', message: 'hi' };
    expect(validator.asDvmlAction(action)).toEqual(action);
    expect(validator.asDvmlAction('not-an-object')).toBeNull();
  });

  it('compilePropsValidator 降级为放行校验器（不抛错）', async () => {
    const validator = await import('./validator.js');
    const propsValidator = validator.compilePropsValidator('text', { type: 'object' });
    const result = propsValidator({ any: 'value' });
    expect(result.ok).toBe(true);
    expect(result.degraded).toBe(true);
  });

  it('失败闩只落一次：后续所有编译直接降级（不再触发 ajv）', async () => {
    const validator = await import('./validator.js');
    validator.validatePageJson({});
    expect(validator.schemaCodegenAvailable()).toBe(false);
    // 首次失败后再触发 props 编译也直接走降级分支
    const result = validator.compilePropsValidator('text', { type: 'object' })({});
    expect(result.degraded).toBe(true);
  });
});
