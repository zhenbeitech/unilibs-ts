/**
 * 凭证（bcrypt）——对位 unilibs-go/iam 引擎内的 bcrypt 调用。
 *
 * bcryptjs 是纯 JS 实现（无 native 编译），摘要格式与 Go 侧 bcrypt 互通
 * （$2a$/$2b$ 前缀同族）。compare 对畸形/空摘要按「不匹配」处理（不抛错）——
 * EnsureIdentity 建档的空口令摘要身份因此 Login 恒 401。
 */

import bcrypt from 'bcryptjs';

export async function hashPassword(password: string, cost: number): Promise<string> {
  return bcrypt.hash(password, cost);
}

/** 摘要缺失/畸形一律按不匹配（false），不向上抛错。 */
export async function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  if (!passwordHash) return false;
  try {
    return await bcrypt.compare(password, passwordHash);
  } catch {
    return false;
  }
}
