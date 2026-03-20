import React from 'react';
import type { ToolStepRecord } from '../lib/chatDB';
import { ToolStep } from './agentic/ToolStep';

interface ToolStepsBlockProps {
  steps: ToolStepRecord[];
}

export const ToolStepsBlock: React.FC<ToolStepsBlockProps> = ({ steps }) => {
  if (!steps.length) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {steps.map((step) => (
        <ToolStep
          key={step.id}
          toolName={step.toolName}
          input={step.input || ''}
          output={step.output}
          status={step.status}
        />
      ))}
    </div>
  );
};
