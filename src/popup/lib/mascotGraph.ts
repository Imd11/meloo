import { Annotation, END, START, StateGraph } from '@langchain/langgraph/web';
import type { TodoItem, ToolStepRecord } from './chatDB';
import type { AgentApprovalDraft, AgentApprovalRequest, AgentTask } from './agentRuntime';

export interface MascotPlannedStep {
  id: string;
  title: string;
  toolName: string;
  args: Record<string, any>;
}

export interface MascotAgentPlan {
  mode: 'direct_answer' | 'plan_and_act';
  reply: string;
  thinkingSummary?: string;
  steps: MascotPlannedStep[];
}

export interface MascotAgentContinuation {
  done: boolean;
  reply?: string;
  nextStep?: MascotPlannedStep;
}

export interface MascotToolExecutionResult {
  output: string;
  status: ToolStepRecord['status'];
  approvalDraft?: AgentApprovalDraft;
}

export interface MascotGraphUpdate {
  agentTaskId?: string;
  reasoning?: string;
  text?: string;
  todos?: TodoItem[];
  toolSteps?: ToolStepRecord[];
  approvalRequests?: AgentApprovalRequest[];
}

export interface MascotAgentGraphDeps {
  buildPlan: (userText: string, selectedPlatformNames: string, connectedPlatformNames: string) => Promise<MascotAgentPlan | null>;
  buildContinuation: (
    userText: string,
    executedSteps: Array<{ title: string; output: string; status: string }>
  ) => Promise<MascotAgentContinuation | null>;
  executeTool: (toolName: string, args: Record<string, any>) => Promise<MascotToolExecutionResult>;
  createTaskRecord?: (
    threadId: string,
    goal: string,
    steps: MascotPlannedStep[],
    summary?: string
  ) => Promise<AgentTask>;
  persistTask?: (task: AgentTask) => Promise<void>;
  createApprovalRequest?: (
    draft: AgentApprovalDraft,
    threadId: string,
    taskId?: string
  ) => Promise<AgentApprovalRequest>;
  onUpdate?: (update: MascotGraphUpdate) => void | Promise<void>;
}

export interface MascotAgentGraphInput {
  threadId: string;
  userText: string;
  selectedPlatformNames: string;
  connectedPlatformNames: string;
}

export interface MascotAgentGraphResult {
  agentTaskId?: string;
  text?: string;
  todos?: TodoItem[];
  toolSteps?: ToolStepRecord[];
  approvalRequests?: AgentApprovalRequest[];
}

const GraphState = Annotation.Root({
  threadId: Annotation<string>(),
  userText: Annotation<string>(),
  selectedPlatformNames: Annotation<string>(),
  connectedPlatformNames: Annotation<string>(),
  plan: Annotation<MascotAgentPlan | null>(),
  text: Annotation<string>(),
  todos: Annotation<TodoItem[]>(),
  toolSteps: Annotation<ToolStepRecord[]>(),
  resultLines: Annotation<string[]>(),
  executedSteps: Annotation<Array<{ title: string; output: string; status: string }>>(),
  continuationBudget: Annotation<number>(),
  queuedSteps: Annotation<MascotPlannedStep[]>(),
  currentStepIndex: Annotation<number>(),
  taskRecord: Annotation<AgentTask | null>(),
  approvalRequests: Annotation<AgentApprovalRequest[]>(),
  stopReason: Annotation<'none' | 'done' | 'error' | 'approval'>(),
});

type MascotGraphState = typeof GraphState.State;

const PLAN_NODE = 'plan_node';
const EXECUTE_STEP_NODE = 'execute_step';
const CONTINUE_OR_FINISH_NODE = 'continue_or_finish';
const FINALIZE_NODE = 'finalize';

export const runMascotAgentGraph = async (
  input: MascotAgentGraphInput,
  deps: MascotAgentGraphDeps
): Promise<MascotAgentGraphResult> => {
  const graph = new StateGraph(GraphState)
    .addNode(PLAN_NODE, async (state: MascotGraphState) => {
      const plan = await deps.buildPlan(
        state.userText,
        state.selectedPlatformNames,
        state.connectedPlatformNames
      );

      if (!plan) {
        return {
          stopReason: 'error' as const,
          text: '任务规划失败，请稍后再试。',
        };
      }

      if (plan.mode === 'direct_answer' || plan.steps.length === 0) {
        await deps.onUpdate?.({
          text: plan.reply || '',
        });
        return {
          plan,
          text: plan.reply || '',
          stopReason: 'done' as const,
          queuedSteps: [],
          todos: [],
          toolSteps: [],
          approvalRequests: [],
          resultLines: [],
          executedSteps: [],
          continuationBudget: 0,
          currentStepIndex: 0,
        };
      }

      const todos = plan.steps.map((step) => ({
        id: step.id,
        title: step.title,
        status: 'pending' as const,
      }));

      const taskRecord = await deps.createTaskRecord?.(
        state.threadId,
        state.userText,
        plan.steps,
        plan.reply || ''
      );

      if (plan.thinkingSummary) {
        await deps.onUpdate?.({
          agentTaskId: taskRecord?.id,
          reasoning: plan.thinkingSummary,
        });
      }

      await deps.onUpdate?.({
        agentTaskId: taskRecord?.id,
        todos,
      });

      return {
        plan,
        todos,
        toolSteps: [],
        approvalRequests: [],
        queuedSteps: plan.steps,
        currentStepIndex: 0,
        taskRecord: taskRecord ?? null,
        continuationBudget: 3,
        resultLines: [],
        executedSteps: [],
        stopReason: 'none' as const,
      };
    })
    .addNode(EXECUTE_STEP_NODE, async (state: MascotGraphState) => {
      const step = state.queuedSteps[state.currentStepIndex];
      const todos = [...state.todos];
      let toolSteps = [...state.toolSteps];
      const resultLines = [...state.resultLines];
      const executedSteps = [...state.executedSteps];
      const approvalRequests = [...state.approvalRequests];
      let taskRecord = state.taskRecord;

      todos.forEach((todo, idx) => {
        if (idx === state.currentStepIndex && todo.status === 'pending') {
          todos[idx] = { ...todo, status: 'in_progress' };
        }
      });

      const runningStep: ToolStepRecord = {
        id: `${step.id}-tool-${toolSteps.length + 1}`,
        parentTodoId: step.id,
        toolName: step.toolName,
        summary: step.title,
        input: JSON.stringify(step.args, null, 2),
        status: 'running',
      };
      toolSteps = [...toolSteps, runningStep];

      if (taskRecord) {
        taskRecord = {
          ...taskRecord,
          status: 'running',
          steps: taskRecord.steps.map((item: AgentTask['steps'][number]) =>
            item.id === step.id ? { ...item, status: 'running' } : item
          ),
          updatedAt: Date.now(),
        };
        await deps.persistTask?.(taskRecord);
      }

      await deps.onUpdate?.({
        agentTaskId: taskRecord?.id,
        todos,
      });
      await deps.onUpdate?.({
        agentTaskId: taskRecord?.id,
        toolSteps,
      });

      const result = await deps.executeTool(step.toolName, step.args);
      let approvalRequest: AgentApprovalRequest | undefined;
      if (result.approvalDraft) {
        approvalRequest = await deps.createApprovalRequest?.(
          result.approvalDraft,
          state.threadId,
          taskRecord?.id
        );
      }

      const completedStep: ToolStepRecord = {
        ...runningStep,
        output: result.output,
        status: result.status,
      };
      toolSteps = [...toolSteps.slice(0, -1), completedStep];
      todos[state.currentStepIndex] = {
        ...todos[state.currentStepIndex],
        status:
          result.status === 'complete'
            ? 'completed'
            : result.status === 'waiting_approval'
              ? 'waiting_approval'
              : 'failed',
      };

      resultLines.push(`${step.title}：${result.output}`);
      executedSteps.push({ title: step.title, output: result.output, status: result.status });

      if (approvalRequest) {
        approvalRequests.push(approvalRequest);
      }

      if (taskRecord) {
        taskRecord = {
          ...taskRecord,
          status:
            result.status === 'error'
              ? 'failed'
              : result.status === 'waiting_approval'
                ? 'waiting_approval'
                : 'running',
          steps: taskRecord.steps.map((item: AgentTask['steps'][number]) =>
            item.id === step.id
              ? {
                  ...item,
                  status:
                    result.status === 'complete'
                      ? 'completed'
                      : result.status === 'waiting_approval'
                        ? 'waiting_approval'
                        : 'failed',
                  output: result.output,
                  approvalRequestId: approvalRequest?.id,
                }
              : item
          ),
          updatedAt: Date.now(),
        };
        await deps.persistTask?.(taskRecord);
      }

      await deps.onUpdate?.({
        agentTaskId: taskRecord?.id,
        toolSteps,
      });
      if (approvalRequests.length > 0) {
        await deps.onUpdate?.({
          agentTaskId: taskRecord?.id,
          approvalRequests,
        });
      }
      await deps.onUpdate?.({
        agentTaskId: taskRecord?.id,
        todos,
      });

      return {
        todos,
        toolSteps,
        approvalRequests,
        resultLines,
        executedSteps,
        taskRecord,
        stopReason:
          result.status === 'error'
            ? ('error' as const)
            : result.status === 'waiting_approval'
              ? ('approval' as const)
              : ('none' as const),
      };
    })
    .addNode(CONTINUE_OR_FINISH_NODE, async (state: MascotGraphState) => {
      const queuedSteps = [...state.queuedSteps];
      const todos = [...state.todos];
      let taskRecord = state.taskRecord;

      if (state.currentStepIndex < queuedSteps.length - 1) {
        return {
          currentStepIndex: state.currentStepIndex + 1,
          stopReason: 'none' as const,
        };
      }

      if (state.continuationBudget > 0) {
        const continuation = await deps.buildContinuation(state.userText, state.executedSteps);
        if (continuation?.done) {
          return {
            stopReason: 'done' as const,
            text: continuation.reply || state.text,
          };
        }

        if (continuation?.nextStep) {
          queuedSteps.push(continuation.nextStep);
          todos.push({
            id: continuation.nextStep.id,
            title: continuation.nextStep.title,
            status: 'pending',
          });

          if (taskRecord) {
            taskRecord = {
              ...taskRecord,
              steps: [
                ...taskRecord.steps,
                {
                  id: continuation.nextStep.id,
                  title: continuation.nextStep.title,
                  toolName: continuation.nextStep.toolName,
                  args: continuation.nextStep.args,
                  status: 'pending',
                },
              ],
              updatedAt: Date.now(),
            };
            await deps.persistTask?.(taskRecord);
          }

          await deps.onUpdate?.({
            agentTaskId: taskRecord?.id,
            todos,
          });

          return {
            queuedSteps,
            todos,
            taskRecord,
            currentStepIndex: state.currentStepIndex + 1,
            continuationBudget: state.continuationBudget - 1,
            stopReason: 'none' as const,
          };
        }
      }

      return {
        stopReason: 'done' as const,
      };
    })
    .addNode(FINALIZE_NODE, async (state: MascotGraphState) => {
      if (state.taskRecord && state.stopReason === 'done') {
        await deps.persistTask?.({
          ...state.taskRecord,
          status: 'completed',
          updatedAt: Date.now(),
        });
      }

      await deps.onUpdate?.({
        agentTaskId: state.taskRecord?.id,
        toolSteps: state.toolSteps,
      });
      if (state.approvalRequests.length > 0) {
        await deps.onUpdate?.({
          agentTaskId: state.taskRecord?.id,
          approvalRequests: state.approvalRequests,
        });
      }
      await deps.onUpdate?.({
        agentTaskId: state.taskRecord?.id,
        todos: state.todos,
      });
      if (state.text) {
        await deps.onUpdate?.({
          agentTaskId: state.taskRecord?.id,
          text: state.text,
        });
      }

      return {};
    })
    .addEdge(START, PLAN_NODE)
    .addConditionalEdges(
      PLAN_NODE,
      (state: MascotGraphState) => {
        if (state.stopReason === 'done' || state.stopReason === 'error' || state.queuedSteps.length === 0) {
          return FINALIZE_NODE;
        }
        return EXECUTE_STEP_NODE;
      },
      {
        [EXECUTE_STEP_NODE]: EXECUTE_STEP_NODE,
        [FINALIZE_NODE]: FINALIZE_NODE,
      }
    )
    .addConditionalEdges(
      EXECUTE_STEP_NODE,
      (state: MascotGraphState) => {
        if (state.stopReason === 'error' || state.stopReason === 'approval') {
          return FINALIZE_NODE;
        }
        return CONTINUE_OR_FINISH_NODE;
      },
      {
        [CONTINUE_OR_FINISH_NODE]: CONTINUE_OR_FINISH_NODE,
        [FINALIZE_NODE]: FINALIZE_NODE,
      }
    )
    .addConditionalEdges(
      CONTINUE_OR_FINISH_NODE,
      (state: MascotGraphState) => (state.stopReason === 'done' ? FINALIZE_NODE : EXECUTE_STEP_NODE),
      {
        [EXECUTE_STEP_NODE]: EXECUTE_STEP_NODE,
        [FINALIZE_NODE]: FINALIZE_NODE,
      }
    )
    .addEdge(FINALIZE_NODE, END)
    .compile();

  const finalState = await graph.invoke({
    threadId: input.threadId,
    userText: input.userText,
    selectedPlatformNames: input.selectedPlatformNames,
    connectedPlatformNames: input.connectedPlatformNames,
    plan: null,
    text: '',
    todos: [],
    toolSteps: [],
    resultLines: [],
    executedSteps: [],
    continuationBudget: 3,
    queuedSteps: [],
    currentStepIndex: 0,
    taskRecord: null,
    approvalRequests: [],
    stopReason: 'none',
  });

  return {
    agentTaskId: finalState.taskRecord?.id,
    text: finalState.text,
    todos: finalState.todos,
    toolSteps: finalState.toolSteps,
    approvalRequests: finalState.approvalRequests,
  };
};
