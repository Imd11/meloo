import React, { useMemo, useState } from 'react';

interface ToolStepProps {
  toolName: string;
  input: string;
  output?: string;
  status: 'running' | 'waiting_approval' | 'complete' | 'error';
}

const TOOL_META: Record<string, { label: string; icon: React.ReactNode }> = {
  open_local_file: {
    label: '打开文件',
    icon: <path d="M4 7h5l2 2h9v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />,
  },
  create_local_file: {
    label: '新建文件',
    icon: (
      <>
        <path d="M14 3H6a2 2 0 0 0-2 2v14h12a2 2 0 0 0 2-2V7Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M14 3v4h4M10 10v6M7 13h6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </>
    ),
  },
  rename_local_file: {
    label: '重命名文件',
    icon: <path d="M4 16.5V20h3.5L18 9.5 14.5 6 4 16.5Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />,
  },
  delete_local_file: {
    label: '删除文件',
    icon: (
      <>
        <path d="M5 7h14M9 7V4h6v3M8 7l1 11h6l1-11" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </>
    ),
  },
  transform_editor_content: {
    label: '内容处理',
    icon: <path d="M5 6h14M5 12h10M5 18h8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />,
  },
  apply_editor_content: {
    label: '写入编辑器',
    icon: <path d="M6 4h9l3 3v13H6zM9 12h6M9 16h6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />,
  },
  select_publish_platforms: {
    label: '勾选平台',
    icon: <path d="M5 12.5 9 16l10-10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />,
  },
  toggle_auto_publish: {
    label: '切换自动发布',
    icon: <path d="M4 12h16M15 8l5 4-5 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />,
  },
  trigger_sync: {
    label: '触发同步',
    icon: <path d="M5 5v6h6M19 19v-6h-6M19 8a7 7 0 0 0-12-3M5 16a7 7 0 0 0 12 3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />,
  },
};

const STATUS_META = {
  running: {
    color: 'var(--c-fg)',
    bg: 'color-mix(in srgb, var(--c-elevated) 58%, transparent)',
    badge: '执行中',
  },
  waiting_approval: {
    color: 'var(--c-link)',
    bg: 'color-mix(in srgb, var(--c-link) 6%, var(--c-surface))',
    badge: '待确认',
  },
  complete: {
    color: 'var(--c-fg)',
    bg: 'color-mix(in srgb, var(--c-elevated) 58%, transparent)',
    badge: '完成',
  },
  error: {
    color: 'var(--c-danger)',
    bg: 'color-mix(in srgb, var(--c-danger) 6%, var(--c-surface))',
    badge: '失败',
  },
} as const;

const safeDisplayInput = (input: string, toolName: string) => {
  try {
    const parsed = JSON.parse(input);
    if (toolName === 'open_local_file' && parsed.fileName) return parsed.fileName;
    if (toolName === 'create_local_file' && parsed.fileName) return parsed.fileName;
    if (toolName === 'rename_local_file' && parsed.newFileName) return parsed.newFileName;
    if (toolName === 'delete_local_file' && parsed.fileName) return parsed.fileName;
    if (toolName === 'transform_editor_content' && parsed.instruction) return parsed.instruction;
    if (toolName === 'apply_editor_content' && parsed.title) return parsed.title;
    if (toolName === 'select_publish_platforms' && Array.isArray(parsed.platformIds)) return parsed.platformIds.join(', ');
    return '参数';
  } catch {
    return input.length > 64 ? `${input.slice(0, 64)}...` : input;
  }
};

export const ToolStep: React.FC<ToolStepProps> = ({ toolName, input, output, status }) => {
  const [expanded, setExpanded] = useState(false);
  const meta = TOOL_META[toolName] || {
    label: toolName.replace(/_/g, ' '),
    icon: <path d="M5 12h14M12 5v14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />,
  };
  const displayInput = useMemo(() => safeDisplayInput(input, toolName), [input, toolName]);
  const statusMeta = STATUS_META[status];

  return (
    <div style={{ padding: '1px 0' }}>
      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 8,
          maxWidth: '100%',
          padding: '5px 11px',
          borderRadius: 999,
          border: '1px solid color-mix(in srgb, var(--c-border) 72%, transparent)',
          background: statusMeta.bg,
          cursor: 'pointer',
          transition: 'background .16s ease, border-color .16s ease',
        }}
        onMouseEnter={(e) => {
          (e.currentTarget as HTMLButtonElement).style.background = 'color-mix(in srgb, var(--c-elevated) 74%, transparent)';
          (e.currentTarget as HTMLButtonElement).style.borderColor = 'color-mix(in srgb, var(--c-border) 92%, transparent)';
        }}
        onMouseLeave={(e) => {
          (e.currentTarget as HTMLButtonElement).style.background = statusMeta.bg;
          (e.currentTarget as HTMLButtonElement).style.borderColor = 'color-mix(in srgb, var(--c-border) 72%, transparent)';
        }}
      >
        <span style={{ width: 14, height: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--c-fg-muted)', flexShrink: 0 }}>
          <svg
            width="13.5"
            height="13.5"
            viewBox="0 0 24 24"
            style={{ animation: status === 'running' ? 'cs-agent-spin 1s linear infinite' : 'none' }}
          >
            {meta.icon}
          </svg>
        </span>

        <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          <span style={{ fontSize: 12.5, color: 'var(--c-fg-muted)', whiteSpace: 'nowrap' }}>{meta.label}</span>
          <span
            style={{
              fontSize: 12.5,
              color: status === 'error' ? 'var(--c-danger)' : 'var(--c-fg)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              maxWidth: 240,
            }}
          >
            {displayInput}
          </span>
        </span>

        <span style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 4, flexShrink: 0 }}>
          <span style={{ fontSize: 11, color: status === 'error' ? 'var(--c-danger)' : 'var(--c-fg-subtle)' }}>{statusMeta.badge}</span>
          <svg width="13" height="13" viewBox="0 0 24 24" style={{ transform: expanded ? 'rotate(90deg)' : 'rotate(0deg)', transition: 'transform .18s ease', color: 'color-mix(in srgb, var(--c-fg-subtle) 82%, transparent)' }}>
            <path d="M9 18l6-6-6-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </button>

      {expanded && (
        <div style={{ marginLeft: 7, padding: '5px 8px 7px 10px' }}>
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              padding: '9px 11px',
              borderRadius: 10,
              background: 'color-mix(in srgb, var(--c-canvas) 92%, var(--c-surface))',
              border: '1px solid color-mix(in srgb, var(--c-border-subtle) 78%, transparent)',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--c-fg-subtle)' }}>Input</div>
              <pre style={{ margin: 0, fontSize: 11.5, lineHeight: 1.6, color: 'var(--c-fg-muted)', whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>{input}</pre>
            </div>
            {output && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--c-fg-subtle)' }}>Output</div>
                <pre style={{ margin: 0, fontSize: 11.5, lineHeight: 1.6, color: status === 'error' ? 'var(--c-danger)' : 'var(--c-fg-muted)', whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>{output}</pre>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
