/**
 * SSE（text/event-stream）帧解析。
 *
 * 家族正本：与原宿主应用手写实现逐行为等价（2026-09-09 在家族
 * api-sdk 收敛为唯一定义，2026-10-07 上移 @zhenbei/unilibs-http）：
 * - 缓冲区按 `\n\n` 切帧；
 * - 每帧收集所有 `data:` 行（slice(5).trim()）以 `\n` 拼接后 JSON.parse；
 * - 事件类型以 data JSON 内的 type 字段为准，不依赖 `event:` 行（event:/id:/注释行天然被过滤）；
 * - 跳过空载荷与 `[DONE]` 哨兵，解析失败的帧静默忽略；
 * - 流结束后 flush 尾部残帧（trim 后整体派发）。
 *
 * 注意：`data:` 行的 trim 是既有线上契约（载荷为 JSON，无前后空格语义），勿"修复"。
 */
export async function consumeSseStream<TEvent = unknown>(body: ReadableStream<Uint8Array>, onEvent: (event: TEvent) => void): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const dispatchFrame = (frame: string) => {
    const dataLines = frame
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim());
    if (dataLines.length === 0) return;
    const rawPayload = dataLines.join('\n');
    if (!rawPayload || rawPayload === '[DONE]') return;
    try {
      onEvent(JSON.parse(rawPayload) as TEvent);
    } catch {
      // 忽略无法解析的帧（如代理注入的注释）
    }
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let separatorIndex: number;
      while ((separatorIndex = buffer.indexOf('\n\n')) !== -1) {
        const frame = buffer.slice(0, separatorIndex);
        buffer = buffer.slice(separatorIndex + 2);
        dispatchFrame(frame);
      }
    }

    if (buffer.trim()) {
      dispatchFrame(buffer.trim());
    }
  } finally {
    reader.releaseLock();
  }
}
