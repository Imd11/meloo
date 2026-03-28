import type { TaskSnapshot } from './chatDB';

const isSameTaskSnapshot = (left: TaskSnapshot | undefined, right: TaskSnapshot) =>
  !!left &&
  left.kind === right.kind &&
  left.text === right.text &&
  left.reasoning === right.reasoning &&
  JSON.stringify(left.todos ?? []) === JSON.stringify(right.todos ?? []) &&
  JSON.stringify(left.toolStep ?? null) === JSON.stringify(right.toolStep ?? null) &&
  JSON.stringify(left.approvalRequest ?? null) === JSON.stringify(right.approvalRequest ?? null);

export const appendTaskSnapshot = (
  snapshots: TaskSnapshot[] | undefined,
  patch: TaskSnapshot,
): TaskSnapshot[] => {
  const nextSnapshot: TaskSnapshot = {
    kind: patch.kind,
    text: patch.text,
    reasoning: patch.reasoning,
    todos: patch.todos,
    toolSteps: patch.toolSteps,
    toolStep: patch.toolStep,
    approvalRequests: patch.approvalRequests,
    approvalRequest: patch.approvalRequest,
  };
  const existing = snapshots ?? [];
  if (isSameTaskSnapshot(existing[existing.length - 1], nextSnapshot)) {
    return existing;
  }
  return [...existing, nextSnapshot];
};

export const appendTaskSnapshots = (
  snapshots: TaskSnapshot[] | undefined,
  patches: TaskSnapshot[],
): TaskSnapshot[] => patches.reduce((acc, patch) => appendTaskSnapshot(acc, patch), snapshots ?? []);

export const buildTaskSnapshotEvents = (
  patch: TaskSnapshot,
  previous?: TaskSnapshot,
): TaskSnapshot[] => {
  const events: TaskSnapshot[] = [];

  if (patch.reasoning && patch.reasoning !== previous?.reasoning) {
    events.push({ kind: 'thinking', reasoning: patch.reasoning });
  }

  if (patch.toolStep) {
    const previousStep = previous?.toolStep;
    if (!previousStep) {
      events.push({ kind: 'tool_call', toolStep: patch.toolStep });
    } else if (JSON.stringify(previousStep) !== JSON.stringify(patch.toolStep)) {
      events.push({ kind: 'tool_result', toolStep: patch.toolStep });
    }
  }

  if (patch.toolSteps) {
    const previousToolSteps = new Map((previous?.toolSteps ?? []).map((step) => [step.id, step]));
    for (const step of patch.toolSteps) {
      const previousStep = previousToolSteps.get(step.id);
      if (!previousStep) {
        events.push({ kind: 'tool_call', toolStep: step });
      } else if (JSON.stringify(previousStep) !== JSON.stringify(step)) {
        events.push({ kind: 'tool_result', toolStep: step });
      }
    }
  }

  if (patch.approvalRequest) {
    const previousApproval = previous?.approvalRequest;
    if (!previousApproval || JSON.stringify(previousApproval) !== JSON.stringify(patch.approvalRequest)) {
      events.push({ kind: 'approval', approvalRequest: patch.approvalRequest });
    }
  }

  if (patch.approvalRequests) {
    const previousApprovals = new Map((previous?.approvalRequests ?? []).map((approval) => [approval.id, approval]));
    for (const approval of patch.approvalRequests) {
      const previousApproval = previousApprovals.get(approval.id);
      if (!previousApproval || JSON.stringify(previousApproval) !== JSON.stringify(approval)) {
        events.push({ kind: 'approval', approvalRequest: approval });
      }
    }
  }

  if (patch.todos && JSON.stringify(patch.todos) !== JSON.stringify(previous?.todos ?? [])) {
    events.push({ kind: 'write_todos', todos: patch.todos });
  }

  if (typeof patch.text === 'string' && patch.text !== previous?.text) {
    events.push({ kind: 'text', text: patch.text });
  }

  return events;
};
