import React, { useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import {
  CheckCircleIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FileTextIcon,
  FolderOpenIcon,
  LoaderIcon,
  SearchIcon,
  TerminalIcon,
  WorkflowIcon,
  XCircleIcon,
} from './icons';

interface ToolStepProps {
  toolName: string;
  input: string;
  output?: string;
  status: 'running' | 'waiting_approval' | 'complete' | 'error';
}

const TOOL_CONFIG: Record<string, { label: string; icon: React.ReactNode }> = {
  search_web: { label: 'Web Search', icon: <SearchIcon /> },
  read_current_editor_state: { label: 'Read File', icon: <FileTextIcon /> },
  open_local_file: { label: 'Open File', icon: <FolderOpenIcon /> },
  create_local_file: { label: 'Write File', icon: <FileTextIcon /> },
  rename_local_file: { label: 'Write File', icon: <FileTextIcon /> },
  delete_local_file: { label: 'Write File', icon: <FileTextIcon /> },
  edit: { label: 'Edit', icon: <FileTextIcon /> },
  transform_editor_content: { label: 'Edit', icon: <FileTextIcon /> },
  apply_editor_content: { label: 'Write File', icon: <FileTextIcon /> },
  switch_content_tab: { label: 'Tool Execution', icon: <WorkflowIcon /> },
  select_publish_platforms: { label: 'Tool Execution', icon: <WorkflowIcon /> },
  toggle_auto_publish: { label: 'Tool Execution', icon: <WorkflowIcon /> },
  trigger_sync: { label: 'Tool Execution', icon: <WorkflowIcon /> },
  open_terminal: { label: 'Execute Python', icon: <TerminalIcon /> },
  write_todo: { label: 'Tool Execution', icon: <WorkflowIcon /> },
  default: { label: 'Tool Execution', icon: <WorkflowIcon /> },
};

const getToolConfig = (name: string) => TOOL_CONFIG[name] || TOOL_CONFIG.default;

const safeParseConfig = (input: string, toolName: string) => {
  try {
    const parsed = JSON.parse(input);

    if (toolName === 'search_web' && parsed.query) return parsed.query;
    if ((toolName === 'read_current_editor_state' || toolName === 'apply_editor_content') && parsed.title) return parsed.title;
    if ((toolName === 'open_local_file' || toolName === 'create_local_file' || toolName === 'delete_local_file') && parsed.fileName) {
      return parsed.fileName;
    }
    if (toolName === 'rename_local_file') {
      return parsed.newFileName || parsed.oldFileName || 'Arguments';
    }
    if ((toolName === 'edit' || toolName === 'transform_editor_content') && parsed.sourceFileName) return parsed.sourceFileName;
    if (toolName === 'edit' || toolName === 'transform_editor_content') return '当前编辑区';
    if (toolName === 'select_publish_platforms' && Array.isArray(parsed.platformIds)) return parsed.platformIds.join(', ');
    if (parsed.file_path) return String(parsed.file_path).split('/').pop();
    if (parsed.query) return parsed.query;
    if (parsed.code) return 'Python Script';
    return 'Arguments';
  } catch {
    return input.length > 60 ? `${input.slice(0, 60)}...` : input;
  }
};

export const ToolStep: React.FC<ToolStepProps> = ({ toolName, input, output, status }) => {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const config = getToolConfig(toolName);
  const localizedLabel = {
    search_web: t('ai.toolLabel.webSearch'),
    read_current_editor_state: t('ai.toolLabel.readFile'),
    open_local_file: t('ai.toolLabel.openFile'),
    create_local_file: t('ai.toolLabel.writeFile'),
    rename_local_file: t('ai.toolLabel.writeFile'),
    delete_local_file: t('ai.toolLabel.writeFile'),
    edit: '编辑',
    transform_editor_content: t('ai.toolLabel.subAgentTask'),
    apply_editor_content: t('ai.toolLabel.writeFile'),
    switch_content_tab: t('ai.toolLabel.toolExecution'),
    select_publish_platforms: t('ai.toolLabel.toolExecution'),
    toggle_auto_publish: t('ai.toolLabel.toolExecution'),
    trigger_sync: t('ai.toolLabel.toolExecution'),
    open_terminal: t('ai.toolLabel.executePython'),
    write_todo: t('ai.toolLabel.toolExecution'),
    default: t('ai.toolLabel.toolExecution'),
  }[toolName] || t('ai.toolLabel.toolExecution');
  const displayInput = useMemo(() => safeParseConfig(input, toolName), [input, toolName]);
  const displayStatus = status;
  const isAiComplete = displayStatus === 'complete' || displayStatus === 'waiting_approval';
  const isEditTool = toolName === 'edit' || toolName === 'transform_editor_content';
  const editStatusLabel =
    displayStatus === 'running' ? '正在编辑' : displayStatus === 'error' ? '编辑失败' : '已编辑';

  return (
    <div style={{ fontFamily: 'inherit', padding: '2px 0' }}>
      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 8,
          maxWidth: '100%',
          padding: '4px 12px',
          borderRadius: 999,
          background: 'rgba(228,228,231,0.7)',
          border: '1px solid rgba(228,228,231,0.8)',
          cursor: 'pointer',
          transition: 'background-color .16s ease',
        }}
        onMouseEnter={(event) => {
          event.currentTarget.style.background = 'rgba(212,212,216,0.6)';
        }}
        onMouseLeave={(event) => {
          event.currentTarget.style.background = 'rgba(228,228,231,0.7)';
        }}
      >
        <span style={{ color: '#71717A', display: 'inline-flex', alignItems: 'center' }}>
          {displayStatus === 'running' ? (
            <LoaderIcon size={14} />
          ) : isAiComplete ? (
            <CheckCircleIcon size={14} />
          ) : (
            config.icon
          )}
        </span>

        <span
          style={{
            maxWidth: 400,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            fontSize: 13,
            fontWeight: 500,
            color: '#3F3F46',
          }}
        >
          {toolName === 'search_web' ? (
            <>
              <span style={{ color: '#71717A', fontWeight: 400 }}>{t('ai.toolLabel.searching')}</span>
              <span style={{ color: '#27272A' }}>{displayInput}</span>
            </>
          ) : isEditTool ? (
            <>
              <span style={{ color: '#71717A', fontWeight: 400 }}>{editStatusLabel}</span>
              <span style={{ color: '#27272A' }}>{displayInput}</span>
            </>
          ) : (
            displayInput || localizedLabel
          )}
        </span>

        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginLeft: 4 }}>
          {displayStatus === 'error' ? (
            <span style={{ color: '#EF4444', display: 'inline-flex', alignItems: 'center' }}>
              <XCircleIcon size={14} />
            </span>
          ) : null}
          <span style={{ color: '#A1A1AA', display: 'inline-flex', alignItems: 'center' }}>
            {expanded ? <ChevronDownIcon /> : <ChevronRightIcon />}
          </span>
        </span>
      </button>

      {expanded ? (
        <div style={{ marginLeft: 4, overflow: 'hidden' }}>
          <div style={{ padding: '4px 8px 8px 8px', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div>
              <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#A1A1AA', marginBottom: 2, marginLeft: 4 }}>
                Input
              </div>
              <div style={{ background: '#FAFAFA', borderRadius: 8, padding: 12, border: '1px solid #F4F4F5', overflowX: 'auto' }}>
                <pre style={{ margin: 0, fontSize: 12, lineHeight: 1.6, color: '#52525B', whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>
                  {input}
                </pre>
              </div>
            </div>

            {output ? (
              <div>
                <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#A1A1AA', marginBottom: 2, marginLeft: 4 }}>
                  Output
                </div>
                <div style={{ background: '#FAFAFA', borderRadius: 8, padding: 12, border: '1px solid #F4F4F5', overflowX: 'auto', maxHeight: 300, overflowY: 'auto' }}>
                  <pre style={{ margin: 0, fontSize: 12, lineHeight: 1.6, color: displayStatus === 'error' ? '#EF4444' : '#52525B', whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>
                    {output}
                  </pre>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
};
