import { afterEach, describe, expect, it, vi } from 'vitest';

import { FetchHttpAdapter } from '../fetch-adapter.js';

/** 构造固定 transform 的 adapter（全局 fetch 由各用例 vi.stubGlobal 打桩） */
function createAdapter(overrides?: Partial<ConstructorParameters<typeof FetchHttpAdapter>[0]>) {
  return new FetchHttpAdapter({
    baseUrl: 'https://api.test',
    transformRequest: (d) => d,
    transformResponse: ((d: unknown) => d) as <T>(data: unknown) => T,
    ...overrides,
  });
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('FetchHttpAdapter 瞬时错误重试（retry 契约平权，0.7.1）', () => {
  it('GET 503 → 503 → 200：按默认面重试两次后成功，共三次调用', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(jsonResponse(200, { ok: true }));
    vi.stubGlobal('fetch', fetchMock);

    const adapter = createAdapter();
    const result = await adapter.get<{ ok: boolean }>('/health');

    expect(result).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('非重试面状态（403）不重试：单次调用即抛 ApiError', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(403, { code: 'FORBIDDEN' }));
    vi.stubGlobal('fetch', fetchMock);

    const adapter = createAdapter();
    await expect(adapter.get('/secret')).rejects.toMatchObject({ status: 403 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('POST 5xx 不在默认 methods 面：不重试', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 502 }));
    vi.stubGlobal('fetch', fetchMock);

    const adapter = createAdapter();
    await expect(adapter.post('/orders', { id: 1 })).rejects.toMatchObject({ status: 502 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retry.limit: 0 关闭重试：503 单次调用即抛', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 503 }));
    vi.stubGlobal('fetch', fetchMock);

    const adapter = createAdapter({ retry: { limit: 0 } });
    await expect(adapter.get('/health')).rejects.toMatchObject({ status: 503 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('FetchHttpAdapter 超时强制（timeout 契约平权，0.7.1）', () => {
  // 老环境（jsdom/旧浏览器）无 AbortSignal.timeout，超时路径退化为不限时——仅在有实现的运行时验证
  const hasNativeTimeout = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function';

  it.skipIf(!hasNativeTimeout)('timeout 到点以 TimeoutError 拒绝（挂起 fetch + 5ms 超时）', async () => {
    vi.stubGlobal('fetch', (_url: unknown, init: { signal?: AbortSignal }) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
    }));

    const adapter = createAdapter({ timeout: 5 });

    await expect(adapter.get('/hang')).rejects.toMatchObject({ name: 'TimeoutError' });
  });
});

describe('FetchHttpAdapter 端点级契约转换', () => {
  it('端点转换优先于全局转换器', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, { field_key: 'id_card' })));
    const adapter = createAdapter({ transformResponse: (<T>() => ({ global: true } as T)) });

    const result = await adapter.get('/customer', undefined, {
      transformResponse: (<T>(data: unknown) => ({ endpoint: (data as { field_key: string }).field_key } as T)),
    });

    expect(result).toEqual({ endpoint: 'id_card' });
  });
});
