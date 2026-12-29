import { describe, expect, it } from 'vitest';
import { consumeSseStream } from './sse.js';

function streamFromChunks(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      chunks.forEach((chunk) => controller.enqueue(encoder.encode(chunk)));
      controller.close();
    },
  });
}

async function collect(chunks: string[]): Promise<unknown[]> {
  const events: unknown[] = [];
  await consumeSseStream(streamFromChunks(chunks), (event) => events.push(event));
  return events;
}

/** 与原宿主应用手写实现逐行为等价（2026-09-09 收敛前的线上契约） */
describe('consumeSseStream 帧解析', () => {
  it('完整帧与跨 chunk 切分的帧均按序派发', async () => {
    const events = await collect(['data: {"type":"run.st', 'arted"}\n\ndata: {"type":"token"}\n\n']);
    expect(events).toEqual([{ type: 'run.started' }, { type: 'token' }]);
  });

  it('多行 data: 以 \\n 拼接为一个 JSON 载荷', async () => {
    const events = await collect(['data: {"a":\ndata: 1}\n\n']);
    expect(events).toEqual([{ a: 1 }]);
  });

  it('[DONE] 哨兵被跳过', async () => {
    const events = await collect(['data: {"type":"token"}\n\ndata: [DONE]\n\n']);
    expect(events).toEqual([{ type: 'token' }]);
  });

  it('无法解析的帧静默忽略（不抛错）', async () => {
    const events = await collect(['data: not-json\n\ndata: {"type":"ok"}\n\n']);
    expect(events).toEqual([{ type: 'ok' }]);
  });

  it('注释行 / event: 行 / id: 行被忽略，类型以 data JSON 的 type 为准', async () => {
    const events = await collect([': keep-alive\nevent: token\nid: 7\ndata: {"type":"token"}\n\n']);
    expect(events).toEqual([{ type: 'token' }]);
  });

  it('空载荷 data: 行被跳过', async () => {
    const events = await collect(['data:\n\n']);
    expect(events).toEqual([]);
  });

  it('流结束时尾部残帧（无结尾空行）被 flush', async () => {
    const events = await collect(['data: {"type":"run.completed"}']);
    expect(events).toEqual([{ type: 'run.completed' }]);
  });
});
