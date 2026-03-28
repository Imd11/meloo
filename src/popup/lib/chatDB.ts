import Dexie, { Table } from 'dexie';
import type { AgentApprovalRequest } from './agentRuntime';

export type TodoStatus = 'pending' | 'in_progress' | 'waiting_approval' | 'completed' | 'failed';

export interface TodoItem {
  id: string;
  title: string;
  status: TodoStatus;
}

export interface ToolStepRecord {
  id: string;
  parentTodoId?: string;
  toolName: string;
  summary: string;
  input?: string;
  output?: string;
  status: 'running' | 'waiting_approval' | 'complete' | 'error';
}

export interface TaskSnapshot {
  kind?:
    | 'write_todos'
    | 'thinking'
    | 'tool_call'
    | 'tool_result'
    | 'approval'
    | 'text';
  text?: string;
  reasoning?: string;
  todos?: TodoItem[];
  toolSteps?: ToolStepRecord[];
  toolStep?: ToolStepRecord;
  approvalRequests?: AgentApprovalRequest[];
  approvalRequest?: AgentApprovalRequest;
}

export interface ChatMessage {
  role: 'user' | 'ai';
  text: string;
  agentTaskId?: string;
  reasoning?: string;
  suggestedQuestions?: string[];
  todos?: TodoItem[];
  toolSteps?: ToolStepRecord[];
  approvalRequests?: AgentApprovalRequest[];
  taskSnapshots?: TaskSnapshot[];
}

export interface ChatSession {
  id: string; // UUID
  title: string;
  updatedAt: number;
  messages: ChatMessage[];
}

class ChatDatabase extends Dexie {
  sessions!: Table<ChatSession, string>;

  constructor() {
    super('MelooChatDB');
    this.version(1).stores({
      sessions: 'id, updatedAt' // Primary key and indexed props
    });
  }
}

export const chatDB = new ChatDatabase();
