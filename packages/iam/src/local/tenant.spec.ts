/**
 * 租户选择能力面单测（0.6.0）：MemoryPendingTokenStore 一次性票据语义 +
 * SELECTION_TOKEN_TTL_MS 常量。引擎租户门行为见 src/engine-tenant.spec.ts。
 */

import { describe, expect, it } from 'vitest';

import { MemoryPendingTokenStore } from './pending-token.ts';
import { SELECTION_TOKEN_TTL_MS } from './tenant.ts';

describe('MemoryPendingTokenStore（一次性 pending 票据）', () => {
  it('put → take 往返：载荷原样取回；token 逐次唯一', async () => {
    const store = new MemoryPendingTokenStore();
    const t1 = await store.put({ kind: 'tenant-selection', identityId: 'id-1' }, 60_000);
    const t2 = await store.put({ kind: 'tenant-selection', identityId: 'id-2' }, 60_000);
    expect(t1).toBeTruthy();
    expect(t2).toBeTruthy();
    expect(t1).not.toBe(t2);
    expect(await store.take(t1)).toEqual({ kind: 'tenant-selection', identityId: 'id-1' });
    expect(await store.take(t2)).toEqual({ kind: 'tenant-selection', identityId: 'id-2' });
  });

  it('一次性：take 后即删——同 token 二次 take → null', async () => {
    const store = new MemoryPendingTokenStore();
    const token = await store.put({ kind: 'tenant-selection', identityId: 'id-1' }, 60_000);
    expect(await store.take(token)).not.toBeNull();
    expect(await store.take(token)).toBeNull();
  });

  it('未知/空 token → null', async () => {
    const store = new MemoryPendingTokenStore();
    expect(await store.take('no-such-token')).toBeNull();
    expect(await store.take('')).toBeNull();
  });

  it('过期 → null（可拨时钟；到期前一毫秒仍有效）', async () => {
    let now = new Date('2026-11-12T10:00:00Z');
    const store = new MemoryPendingTokenStore(() => now);
    const token = await store.put({ kind: 'tenant-selection', identityId: 'id-1' }, 5 * 60_000);
    // 到期前一毫秒仍可取回
    now = new Date(now.getTime() + 5 * 60_000 - 1);
    expect(await store.take(token)).toEqual({ kind: 'tenant-selection', identityId: 'id-1' });

    const token2 = await store.put({ kind: 'tenant-selection', identityId: 'id-2' }, 5 * 60_000);
    now = new Date(now.getTime() + 5 * 60_000); // 恰好到期
    expect(await store.take(token2)).toBeNull();
  });
});

describe('SELECTION_TOKEN_TTL_MS', () => {
  it('selectionToken 短时效 = 5 分钟（300000ms）', () => {
    expect(SELECTION_TOKEN_TTL_MS).toBe(5 * 60 * 1000);
  });
});
