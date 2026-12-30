import { describe, expect, it, vi } from 'vitest';
import { ArgumentMetadata } from '@nestjs/common';
import { IsNotEmpty, IsString, ValidationError } from 'class-validator';
import { ValidationPipe } from './validation-pipe.ts';

/**
 * ValidationPipe —— 校验失败取首要错误作为单条 msg（REST_API_STANDARD §八.7）：
 * errors 数组形态不启用，统一错误体 { code, msg, trace_id? } 由 GlobalExceptionFilter 渲染。
 */
class DemoReq {
  @IsString()
  @IsNotEmpty({ message: '用户名不能为空' })
  username!: string;

  @IsString()
  password!: string;
}

const bodyMeta: ArgumentMetadata = { type: 'body', metatype: DemoReq, data: '' };

describe('ValidationPipe.pickPrimaryMessage', () => {
  it('校验失败 → msg 取首要错误（首个字段的首条约束）', async () => {
    const pipe = new ValidationPipe();
    let caught: unknown;
    try {
      await pipe.transform({ username: '', password: 123 }, bodyMeta);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    const response = (caught as { getResponse: () => { message: unknown } }).getResponse();
    expect(response.message).toBe('username: 用户名不能为空');
  });

  it('嵌套校验错误（children）→ msg 带字段路径', () => {
    const child = new ValidationError();
    child.property = 'name';
    child.constraints = { isString: 'name must be a string' };
    const parent = new ValidationError();
    parent.property = 'items';
    parent.children = [child];

    const pick = (ValidationPipe as unknown as { pickPrimaryMessage: (errors: ValidationError[], parentPath?: string) => string | undefined }).pickPrimaryMessage([parent]);
    expect(pick).toBe('items.name: name must be a string');
  });

  it('全部字段通过校验 → 不抛错，原值返回', async () => {
    const pipe = new ValidationPipe();
    const value = { username: 'alice', password: 'secret' };
    await expect(pipe.transform(value, bodyMeta)).resolves.toMatchObject(value);
  });

  it('exceptionFactory 可被调用方覆盖（框架能力保留）', async () => {
    const factory = vi.fn(() => new Error('overridden'));
    const pipe = new ValidationPipe({ exceptionFactory: factory });
    try {
      await pipe.transform({ username: '', password: '' }, bodyMeta);
    } catch {
      /* 校验失败即达目的 */
    }
    expect(factory).toHaveBeenCalled();
  });
});
