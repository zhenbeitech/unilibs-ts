/**
 * JWT 令牌模式测试（对位 Go 侧 token_internal_test.go / engine_test.go 的 jwt 分支）：
 * claims 键形（跨实现互操作契约）、验签时现解析权限码、无吊销语义、
 * 篡改签名 / alg 替换 / 过期 / 缺 subject 攻击面。
 */

import { createHmac } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { IamError, PermissionRegistry, ROLE_SUPER_ADMIN } from './api/index.ts';
import { LocalIamEngine } from './local/engine.ts';
import { MemoryIdentityStore, MemoryRoleAssignmentStore } from './local/memory-stores.ts';
import { JwtIssuer } from './local/token.ts';

const HOUR = 3600_000;
const SECRET = 'test-secret';

function b64url(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function newClockJwtEngine(ttlMs = HOUR, roles?: MemoryRoleAssignmentStore, registry?: PermissionRegistry) {
  let now = new Date('2026-10-06T10:00:00Z');
  const identities = new MemoryIdentityStore(() => now);
  const roleStore = roles ?? new MemoryRoleAssignmentStore();
  const engine = new LocalIamEngine(
    { bcryptCost: 4, tokenMode: 'jwt', jwtSecret: SECRET, tokenTtlMs: ttlMs },
    { identities, issuer: new JwtIssuer(SECRET, ttlMs), roles: roleStore, registry, now: () => now },
  );
  return {
    engine,
    identities,
    roles: roleStore,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
    nowRef: () => now,
  };
}

async function expectIam(p: Promise<unknown>, code: number): Promise<void> {
  await p.then(
    () => {
      throw new Error(`expected IamError ${code}, got success`);
    },
    (err: unknown) => {
      expect(err).toBeInstanceOf(IamError);
      expect((err as IamError).code).toBe(code);
    },
  );
}

function decodeClaims(token: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
}

describe('JWT 签发与还原', () => {
  it('令牌为三段 HS256 JWS；claims 键形与 Go 侧逐字节对齐（sub/iat/exp，空扩展键省略）', async () => {
    const { engine } = newClockJwtEngine();
    const identity = await engine.register({ identifier: 'alice', password: 'secret12' });
    const sess = await engine.login({ identifier: 'alice', password: 'secret12' });
    const [head, , sig] = sess.token.split('.');
    expect(sess.token.split('.')).toHaveLength(3);
    expect(JSON.parse(Buffer.from(head, 'base64url').toString('utf8'))).toEqual({
      alg: 'HS256',
      typ: 'JWT',
    });
    expect(sig).toHaveLength(43); // HS256 → 32 字节 base64url
    const claims = decodeClaims(sess.token);
    expect(claims.sub).toBe(identity.id);
    expect(claims.iat).toBe(Math.floor(new Date('2026-10-06T10:00:00Z').getTime() / 1000));
    expect(claims.exp).toBe(Math.floor(new Date('2026-10-06T11:00:00Z').getTime() / 1000));
    // 空值省略——旧令牌不含这些键（契约）。
    expect('tier' in claims).toBe(false);
    expect('tenant_code' in claims).toBe(false);
    expect('data_scope' in claims).toBe(false);
    expect('ptype' in claims).toBe(false);
  });

  it('verify 还原主体：sessionId 为空；权限码验签时现解析（角色变更即时生效）', async () => {
    const registry = new PermissionRegistry();
    registry.registerRole('editor', ['doc:write']);
    const { engine, roles } = newClockJwtEngine(HOUR, undefined, registry);
    await engine.register({ identifier: 'alice', password: 'secret12' });
    const sess = await engine.login({ identifier: 'alice', password: 'secret12' });
    expect(decodeClaims(sess.token).sub).toBeTruthy();

    // 登录后授角色：jwt 会话下次 verify 即见（opaque 是冻结的——见 permissions spec）。
    await roles.setRoleNames(sess.principal.id, ['editor']);
    const p = await engine.verify(sess.token);
    expect(p.sessionId).toBe('');
    expect(p.permissionCodes).toEqual(['doc:write']);
  });

  it('logout 恒 no-op：jwt 无吊销能力，令牌仍有效', async () => {
    const { engine } = newClockJwtEngine();
    await engine.register({ identifier: 'alice', password: 'secret12' });
    const sess = await engine.login({ identifier: 'alice', password: 'secret12' });
    await engine.logout(sess.token);
    await expect(engine.verify(sess.token)).resolves.toBeTruthy();
  });

  it('过期 → 401（exp 以注入时钟校验）', async () => {
    const { engine, advance } = newClockJwtEngine(HOUR);
    await engine.register({ identifier: 'alice', password: 'secret12' });
    const sess = await engine.login({ identifier: 'alice', password: 'secret12' });
    advance(HOUR + 1);
    await expectIam(engine.verify(sess.token), 401);
  });
});

describe('JWT 攻击面', () => {
  it('篡改 payload（签名失配）→ 401', async () => {
    const { engine } = newClockJwtEngine();
    await engine.register({ identifier: 'alice', password: 'secret12' });
    const sess = await engine.login({ identifier: 'alice', password: 'secret12' });
    const [head, body, sig] = sess.token.split('.');
    const forgedPayload = b64url({ ...decodeClaims(sess.token), sub: 'attacker' });
    await expectIam(engine.verify(`${head}.${forgedPayload}.${sig}`), 401);
  });

  it('alg 替换（none / RS256 伪造头）→ 401', async () => {
    const { engine } = newClockJwtEngine();
    await engine.register({ identifier: 'alice', password: 'secret12' });
    const sess = await engine.login({ identifier: 'alice', password: 'secret12' });
    const [, body, sig] = sess.token.split('.');
    const noneHead = b64url({ alg: 'none', typ: 'JWT' });
    await expectIam(engine.verify(`${noneHead}.${body}.`), 401);
    await expectIam(engine.verify(`${noneHead}.${body}.${sig}`), 401);
    const rsHead = b64url({ alg: 'RS256', typ: 'JWT' });
    await expectIam(engine.verify(`${rsHead}.${body}.${sig}`), 401);
  });

  it('异密钥签发的令牌 → 401；垃圾输入 → 401；缺 subject → 401', async () => {
    const { engine } = newClockJwtEngine();
    const other = new JwtIssuer('other-secret', HOUR);
    const issued = await other.issue(fakePrincipal('i-9'), new Date('2026-10-06T10:00:00Z'));
    await expectIam(engine.verify(issued.token), 401);
    await expectIam(engine.verify('garbage'), 401);
    await expectIam(engine.verify('a.b.c'), 401);

    // 正确签名但 sub 为空 → 401（token missing subject）。
    const now = new Date('2026-10-06T10:00:00Z');
    const head = b64url({ alg: 'HS256', typ: 'JWT' });
    const body = b64url({ sub: '', iat: Math.floor(now.getTime() / 1000), exp: Math.floor(now.getTime() / 1000) + 3600 });
    const sig = createHmac('sha256', SECRET).update(`${head}.${body}`).digest('base64url');
    await expectIam(engine.verify(`${head}.${body}.${sig}`), 401);
  });
});

function fakePrincipal(id: string) {
  return {
    id,
    identifier: '',
    displayName: '',
    email: '',
    phone: '',
    avatar: '',
    status: '',
    sessionId: '',
    permissionCodes: [],
    tier: '',
    tenantCode: '',
    dataScope: '',
    principalType: '',
  };
}

// super_admin 在 jwt 模式下的现解析路径（覆盖注册表全集展开）。
describe('JWT × 权限', () => {
  it('super_admin 现解析为注册表全集', async () => {
    const registry = new PermissionRegistry();
    registry.registerRole('editor', ['doc:write']);
    registry.registerRole('billing', ['fee:read']);
    const { engine, roles } = newClockJwtEngine(HOUR, undefined, registry);
    await engine.register({ identifier: 'root', password: 'secret12' });
    const sess = await engine.login({ identifier: 'root', password: 'secret12' });
    await roles.setRoleNames(sess.principal.id, [ROLE_SUPER_ADMIN]);
    const p = await engine.verify(sess.token);
    expect(p.permissionCodes).toEqual(['doc:write', 'fee:read']);
  });
});
