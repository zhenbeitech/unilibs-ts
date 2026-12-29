/**
 * Selection（原方案 §16）。选中/悬停是 UI 态而非文档态（原方案 §61），
 * 不进 History；console 的 zustand 只镜像这里的值。
 */
export class SelectionManager {
  private _selectedNodeId: string | null = null;
  private _hoveredNodeId: string | null = null;

  get selectedNodeId(): string | null {
    return this._selectedNodeId;
  }

  get hoveredNodeId(): string | null {
    return this._hoveredNodeId;
  }

  select(nodeId: string | null): void {
    this._selectedNodeId = nodeId;
  }

  hover(nodeId: string | null): void {
    this._hoveredNodeId = nodeId;
  }

  clear(): void {
    this._selectedNodeId = null;
    this._hoveredNodeId = null;
  }
}
