/**
 * History（原方案 §15）：命令快照栈，undo/redo。V1 单人文档，不做 CRDT。
 * execute 必须可重入（redo 复用同一命令对象）。
 */
export interface Command {
  readonly type: string;
  execute: () => void;
  undo: () => void;
}

export class History {
  private stack: Array<Command> = [];
  private pointer = -1;

  push(command: Command): void {
    this.stack = this.stack.slice(0, this.pointer + 1);
    this.stack.push(command);
    this.pointer = this.stack.length - 1;
  }

  get canUndo(): boolean {
    return this.pointer >= 0;
  }

  get canRedo(): boolean {
    return this.pointer < this.stack.length - 1;
  }

  get size(): number {
    return this.stack.length;
  }

  undo(): void {
    if (!this.canUndo) return;
    const command = this.stack[this.pointer]!;
    this.pointer -= 1;
    command.undo();
  }

  redo(): void {
    if (!this.canRedo) return;
    this.pointer += 1;
    this.stack[this.pointer]!.execute();
  }

  clear(): void {
    this.stack = [];
    this.pointer = -1;
  }
}
