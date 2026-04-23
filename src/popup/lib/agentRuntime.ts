export type AgentTaskStatus =
  | 'planning'
  | 'running'
  | 'waiting_approval'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type AgentTaskStepStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'waiting_approval';

export type AgentApprovalStatus = 'pending' | 'accepted' | 'rejected';

export type AgentApprovalKind = 'content_apply';

export interface AgentApprovalPayload {
  title?: string;
  content?: string;
  instruction?: string;
  sourceFileName?: string;
  targetFileName?: string;
  sourceTitle?: string;
  sourceContent?: string;
  applyMode?: 'review' | 'insert_at_cursor';
}

export interface AgentApprovalDraft {
  kind: AgentApprovalKind;
  title: string;
  summary: string;
  payload: AgentApprovalPayload;
}

export interface AgentApprovalRequest {
  id: string;
  threadId: string;
  taskId?: string;
  kind: AgentApprovalKind;
  title: string;
  summary: string;
  payload: AgentApprovalPayload;
  status: AgentApprovalStatus;
  createdAt: number;
  updatedAt: number;
}

export interface AgentTaskStep {
  id: string;
  title: string;
  toolName: string;
  args: Record<string, any>;
  status: AgentTaskStepStatus;
  output?: string;
  approvalRequestId?: string;
}

export interface AgentTask {
  id: string;
  threadId: string;
  goal: string;
  status: AgentTaskStatus;
  steps: AgentTaskStep[];
  summary?: string;
  createdAt: number;
  updatedAt: number;
}
