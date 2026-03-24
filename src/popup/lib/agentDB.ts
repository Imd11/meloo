import Dexie, { Table } from 'dexie';
import type { AgentApprovalRequest, AgentTask } from './agentRuntime';

class AgentDatabase extends Dexie {
  tasks!: Table<AgentTask, string>;
  approvals!: Table<AgentApprovalRequest, string>;

  constructor() {
    super('MelooAgentDB');
    this.version(1).stores({
      tasks: 'id, threadId, updatedAt, status',
      approvals: 'id, threadId, taskId, updatedAt, status',
    });
  }
}

export const agentDB = new AgentDatabase();
