import type { RunnerTurnRequest, TurnOutcome } from "@grok/agent-sdk";

type SessionTool = RunnerTurnRequest["customTools"][string];
export type ToolArgs = Parameters<SessionTool["execute"]>[0];
export type ToolOutput = Record<string, any>;

type QueuedAction =
  | {
      kind: "call";
      tool: string;
      input: ToolArgs;
      callId: string;
      settle: (output: ToolOutput) => void;
      fail: (error: unknown) => void;
    }
  | {
      kind: "turn";
      run: (request: RunnerTurnRequest) => Promise<ToolOutput>;
      settle: (output: ToolOutput) => void;
      fail: (error: unknown) => void;
    };

/**
 * Stands in for the model. Each turn runs the queued action: either a server
 * tool call through `customTools` (the same in-process callbacks the Cursor SDK
 * harness invokes, so the engine's approval gate parks the call for real) or a
 * callback that inspects the `RunnerTurnRequest` (such as its confined `fs` and
 * `tools`). A turn with nothing queued just answers. No credential, no network.
 */
export class ScriptedRunner {
  private queue: QueuedAction[] = [];
  private calls = 0;

  /** The next turn calls `tool` with `input`. `result` is what the tool returned to the model. */
  queueCall(tool: string, input: ToolArgs): { callId: string; result: Promise<ToolOutput> } {
    const callId = `call_scripted_${(this.calls += 1)}`;
    let settle: (output: ToolOutput) => void = () => {};
    let fail: (error: unknown) => void = () => {};
    const result = new Promise<ToolOutput>((resolve, reject) => {
      settle = resolve;
      fail = reject;
    });
    this.queue.push({ kind: "call", tool, input, callId, settle, fail });
    return { callId, result };
  }

  /** The next turn executes `run(request)` against the turn request handed to the runner. */
  queueTurn(run: (request: RunnerTurnRequest) => Promise<ToolOutput>): { result: Promise<ToolOutput> } {
    let settle: (output: ToolOutput) => void = () => {};
    let fail: (error: unknown) => void = () => {};
    const result = new Promise<ToolOutput>((resolve, reject) => {
      settle = resolve;
      fail = reject;
    });
    this.queue.push({ kind: "turn", run, settle, fail });
    return { result };
  }

  reset(): void {
    this.queue = [];
  }

  async runTurn(request: RunnerTurnRequest): Promise<TurnOutcome> {
    const action = this.queue.shift();
    if (action === undefined) {
      return { status: "finished", result: "Nothing to do." };
    }
    if (action.kind === "turn") {
      try {
        const output = await action.run(request);
        action.settle(output);
        return { status: "finished", result: JSON.stringify(output) };
      } catch (error) {
        action.fail(error);
        throw error;
      }
    }
    const tool = request.customTools[action.tool];
    if (tool === undefined) {
      const errorMessage = `${action.tool} is not a server tool of this agent`;
      action.fail(new Error(errorMessage));
      return { status: "error", errorMessage };
    }
    try {
      const output = await tool.execute(action.input, { toolCallId: action.callId, sessionId: request.sessionId });
      action.settle(output as ToolOutput);
      return { status: "finished", result: JSON.stringify(output) };
    } catch (error) {
      action.fail(error);
      throw error;
    }
  }
}
