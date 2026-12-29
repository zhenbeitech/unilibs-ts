/**
 * 节点 id 分配（同页唯一即可；duplicate/区块子树整体重发 id）。
 * 分配必须以「文档现有 id 全集」为准：id 随草稿持久化，纯进程内计数器在
 * 编辑器重载后归零，再分配就会与历史 n-* 撞号（服务端「节点 id 重复」拦截，
 * 草稿从此存不进去）。
 */
export function createNodeIdAllocator(taken: Iterable<string>): () => string {
  const used = new Set(taken);
  let sequence = 0;
  return () => {
    let candidate: string;
    do {
      sequence += 1;
      candidate = `n-${sequence.toString(36)}`;
    } while (used.has(candidate));
    used.add(candidate);
    return candidate;
  };
}
