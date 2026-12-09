/**
 * TOTP（RFC 6238，SHA-1，6 位码，30s 步长，±1 窗口时钟偏差容忍）。
 * 对位宿主侧 local 的 TOTP 能力；无第三方依赖（Node crypto）。
 * 任何解析/计算异常一律按验证失败处理（fail-closed）。
 */

import crypto from 'node:crypto';

const STEP_SECONDS = 30;
const CODE_DIGITS = 6;
/** 允许的时钟偏差窗口：±1 步（对位常规 Authenticator 容忍度）。 */
const WINDOW = 1;

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Decode(input: string): Buffer {
  const clean = input.replace(/=+$/, '').replace(/\s/g, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) {
      throw new Error(`invalid base32 char: ${ch}`);
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function hotp(secret: Buffer, counter: number): string {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const digest = crypto.createHmac('sha1', secret).update(buf).digest();
  // 动态截断（RFC 4226 §5.3）
  const offset = digest[digest.length - 1]! & 0x0f;
  const bin =
    ((digest[offset]! & 0x7f) << 24) |
    (digest[offset + 1]! << 16) |
    (digest[offset + 2]! << 8) |
    digest[offset + 3]!;
  return String(bin % 10 ** CODE_DIGITS).padStart(CODE_DIGITS, '0');
}

/** 生成当前时刻的 6 位码（测试与 otpauth URL 展示用）。 */
export function generateTotp(secretBase32: string, nowMs: number): string {
  const secret = base32Decode(secretBase32);
  return hotp(secret, Math.floor(nowMs / 1000 / STEP_SECONDS));
}

/** 校验 6 位码（±1 窗口）；secret 非法/码不符一律 false（fail-closed）。 */
export function verifyTotp(secretBase32: string, code: string, nowMs: number): boolean {
  if (!/^\d{6}$/.test(code)) {
    return false;
  }
  let secret: Buffer;
  try {
    secret = base32Decode(secretBase32);
  } catch {
    return false;
  }
  const counter = Math.floor(nowMs / 1000 / STEP_SECONDS);
  for (let drift = -WINDOW; drift <= WINDOW; drift += 1) {
    if (hotp(secret, counter + drift) === code) {
      return true;
    }
  }
  return false;
}
