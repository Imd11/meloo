import Dexie, { Table } from 'dexie';

export type TodoStatus = 'pending' | 'in_progress' | 'completed' | 'failed';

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
  status: 'running' | 'complete' | 'error';
}

export interface ChatMessage {
  role: 'user' | 'ai';
  text: string;
  reasoning?: string;
  reasoningLabel?: string;
  intro?: string;
  resultSummary?: string;
  suggestedQuestions?: string[];
  todos?: TodoItem[];
  toolSteps?: ToolStepRecord[];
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
