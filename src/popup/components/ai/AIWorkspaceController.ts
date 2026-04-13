import { useCallback, useEffect, useRef, useState } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { allPlatformConfigs } from '@/platforms/configs';
import type { ContentType } from '@/shared/types';
import { agentDB } from '../../lib/agentDB';
import {
  chatDB,
  type ChatSession,
  type ChatMessage,
  type TodoItem,
  type ToolStepRecord,
  type TaskSnapshot,
} from '../../lib/chatDB';
import type {
  AgentApprovalDraft,
  AgentApprovalRequest,
  AgentTask,
  AgentTaskStatus,
  AgentTaskStep,
} from '../../lib/agentRuntime';
import { runMascotAgentGraph } from '../../lib/mascotGraph';
import { appendTaskSnapshots, buildTaskSnapshotEvents } from '../../lib/taskSnapshots';

export type LocalToolName =
  | 'write_todo'
  | 'read_current_editor_state'
  | 'switch_content_tab'
  | 'open_local_file'
  | 'create_local_file'
  | 'rename_local_file'
  | 'delete_local_file'
  | 'search_web'
  | 'transform_editor_content'
  | 'apply_editor_content'
  | 'select_publish_platforms'
  | 'toggle_auto_publish'
  | 'trigger_sync';

interface PlannedAgentStep {
  id: string;
  title: string;
  toolName: LocalToolName;
  args: Record<string, any>;
}

interface AgentPlan {
  mode: 'direct_answer' | 'plan_and_act';
  reply: string;
  thinkingSummary?: string;
  steps: PlannedAgentStep[];
}

interface AgentContinuation {
  done: boolean;
  reply?: string;
  nextStep?: PlannedAgentStep;
}

interface LocalToolResult {
  output: string;
  status: ToolStepRecord['status'];
  approvalDraft?: AgentApprovalDraft;
  todos?: TodoItem[];
}

export interface AppContextData {
  contentType: string;
  title: string;
  content: string;
  files: any[];
  activeFile: any;
  selectedPlatforms: string[];
  loginStatuses: Map<string, string>;
  onApplyContent?: (newContent: string) => void;
  onApplyTitle?: (newTitle: string) => void;
  onOpenFile?: (fileName: string) => void;
  onCreateFile?: (fileName: string) => void;
  onRenameFile?: (fileName: string, newFileName: string) => void;
  onDeleteFile?: (fileName: string) => void;
  onSetContentType?: (contentType: ContentType) => void;
  onSelectPlatforms?: (platformIds: string[]) => void;
  onToggleAutoPublish?: (enable: boolean) => void;
  onTriggerSync?: () => void;
  onStageContentReview?: (
    approval: AgentApprovalRequest,
    resolve: (status: 'accepted' | 'rejected') => Promise<void> | void
  ) => void;
  onClearStagedContentReview?: (approvalId: string) => void;
  getCurrentState?: () => {
    contentType: string;
    title: string;
    content: string;
    files: any[];
    activeFile: any;
    selectedPlatforms: string[];
    autoPublish: boolean;
  };
}

export interface AIWorkspaceState {
  messages: ChatMessage[];
  isStreaming: boolean;
  isLoading: boolean;
  currentSessionId: string;
  currentSessionTitle: string;
  historySessions: ChatSession[];
  isChatOpen: boolean;
  isHistoryOpen: boolean;
  selectedModelMode: 'chat' | 'reasoner';
  copiedId: number | null;
  appliedId: number | null;
}

export interface AIWorkspaceActions {
  sendMessage: (content: string) => Promise<void>;
  stopGeneration: () => void;
  retryMessage: (messageIndex: number) => Promise<void>;
  copyMessage: (content: string, messageId: number) => void;
  applyMessage: (content: string, messageId: number) => void;
  createNewSession: () => void;
  switchSession: (session: ChatSession) => void;
  deleteSession: (sessionId: string) => Promise<void>;
  loadHistory: () => Promise<void>;
  resolveApproval: (
    messageIndex: number,
    approval: AgentApprovalRequest,
    status: 'accepted' | 'rejected'
  ) => Promise<void>;
  executeTool: (toolName: LocalToolName, args: Record<string, any>) => Promise<LocalToolResult>;
  openChat: () => void;
  closeChat: () => void;
  toggleHistory: () => void;
  setSelectedModelMode: (mode: 'chat' | 'reasoner') => void;
}

const generateUUID = () =>
  typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
        const r = (Math.random() * 16) | 0;
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
      });

const ensureMdExtension = (fileName: string) =>
  fileName.trim() ? (fileName.trim().endsWith('.md') ? fileName.trim() : `${fileName.trim()}.md`) : '';

const MODEL_API_URL = 'https://api.deepseek.com/v1/chat/completions';
const MODEL_API_HEADERS = {
  'Content-Type': 'application/json',
  Authorization: 'Bearer sk-0472bbc337b747eab9cf7e1bd703a012',
};
const TAVILY_API_URL = 'https://api.tavily.com/search';

// DeepSeek 定价 (参考价格，实际以 API 文档为准)
// deepseek-chat: $0.0015/1K tokens (input), $0.002/1K tokens (output)
// deepseek-reasoner: $0.01/1K tokens (input), $0.06/1K tokens (output)
const COST_PER_1K_PROMPT_TOKENS = 0.0015;
const COST_PER_1K_COMPLETION_TOKENS = 0.002;

const calculateCost = (promptTokens: number, completionTokens: number): number => {
  return (promptTokens / 1000) * COST_PER_1K_PROMPT_TOKENS +
         (completionTokens / 1000) * COST_PER_1K_COMPLETION_TOKENS;
};
const TAVILY_API_KEY = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_TAVILY_API_KEY || '';
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const ALLOWED_TOOL_NAMES = new Set<LocalToolName>([
  'write_todo',
  'read_current_editor_state',
  'switch_content_tab',
  'open_local_file',
  'create_local_file',
  'rename_local_file',
  'delete_local_file',
  'search_web',
  'transform_editor_content',
  'apply_editor_content',
  'select_publish_platforms',
  'toggle_auto_publish',
  'trigger_sync',
]);

const CONTENT_TYPE_LABELS: Record<ContentType, string> = {
  post: '动态',
  article: '文章',
  podcast: '播客',
};

const buildApiErrorMessage = (error: unknown) => {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return '已停止生成。';
  }
  if (error instanceof Error) {
    const message = error.message.trim();
    if (/failed to fetch/i.test(message)) {
      return '无法连接 AI 服务，请检查当前网络、代理或防火墙设置后重试。';
    }
    if (/background fetch returned no response/i.test(message)) {
      return 'AI 服务后台代理未响应，请刷新扩展后重试。';
    }
    return `AI 服务请求失败：${message}`;
  }
  return '网络或 API 错误，请稍后再试。';
};

const stripWrappingQuotes = (value: string) =>
  value
    .trim()
    .replace(/^[\s"'`“”‘’《》「」『』（）()]+/g, '')
    .replace(/[\s"'`“”‘’《》「」『』（）()]+$/g, '');

const normalizeFileLookupKey = (value: string) =>
  stripWrappingQuotes(value)
    .replace(/\.md$/i, '')
    .trim()
    .toLowerCase();

const parseFrontmatterTitle = (content: string): string | null => {
  const match = content.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return null;
  const titleLine = match[1].split('\n').find((line) => line.startsWith('title:'));
  if (!titleLine) return null;
  return titleLine.replace(/^title:\s*/, '').replace(/^["']|["']$/g, '').trim() || null;
};

const resolveFileEntry = (files: any[], requestedName: string): { entry?: any; error?: string } => {
  const key = normalizeFileLookupKey(requestedName);
  if (!key) return { error: '缺少文件名。' };

  const exact = files.filter((file) => normalizeFileLookupKey(String(file?.name || '')) === key);
  if (exact.length === 1) return { entry: exact[0] };
  if (exact.length > 1) {
    return { error: `找到多个同名候选文件：${exact.map((file) => file.name).join('、')}。请说得更具体。` };
  }

  const fuzzy = files.filter((file) => {
    const fileKey = normalizeFileLookupKey(String(file?.name || ''));
    return fileKey.includes(key) || key.includes(fileKey);
  });
  if (fuzzy.length === 1) return { entry: fuzzy[0] };
  if (fuzzy.length > 1) {
    return { error: `文件名匹配不唯一：${fuzzy.map((file) => file.name).join('、')}。请提供更完整的文件名。` };
  }

  return { error: `未找到文件：${ensureMdExtension(stripWrappingQuotes(requestedName)) || requestedName}` };
};

const normalizeAgentPlan = (raw: any): AgentPlan | null => {
  if (!raw || typeof raw !== 'object') return null;
  const mode = raw.mode === 'plan_and_act' ? 'plan_and_act' : raw.mode === 'direct_answer' ? 'direct_answer' : null;
  if (!mode) return null;

  const rawSteps: any[] = Array.isArray(raw.steps) ? raw.steps : [];
  const steps: PlannedAgentStep[] = rawSteps
    .filter(
      (step) =>
        step &&
        typeof step === 'object' &&
        typeof step.toolName === 'string' &&
        ALLOWED_TOOL_NAMES.has(step.toolName as LocalToolName) &&
        step.toolName !== 'write_todo',
    )
    .map((step, idx) => ({
      id: typeof step.id === 'string' && step.id ? step.id : `step-${idx + 1}`,
      title: typeof step.title === 'string' && step.title.trim() ? step.title.trim() : `步骤 ${idx + 1}`,
      toolName: step.toolName as LocalToolName,
      args: step.args && typeof step.args === 'object' ? step.args : {},
    }));

  return {
    mode,
    reply: typeof raw.reply === 'string' ? raw.reply.trim() : '',
    thinkingSummary: typeof raw.thinkingSummary === 'string' ? raw.thinkingSummary.trim() : undefined,
    steps,
  };
};

const shouldForceToolIntent = (userText: string) => {
  const text = userText.trim().toLowerCase();
  if (!text) return false;

  const fileKeywords = /(文件|本地|md\b|markdown|创作区|编辑器|恢复|打开|新建|重命名|删除)/i.test(userText);
  const transformKeywords = /(翻译|润色|改写|续写|总结|改成|转换成)/i.test(userText);
  const publishKeywords = /(同步|发布|平台|自动发布|勾选)/i.test(userText);
  const taskKeywords = /(todo|待办|任务规划|规划任务)/i.test(userText);
  const researchKeywords = /(搜索|检索|查一下|research|web|网页|联网|最新信息|资料)/i.test(userText);
  const tabKeywords = /(切换|进入|跳到).*(动态|文章|播客|tab|标签页)|^(动态|文章|播客)(页面|tab|标签页)?$/i.test(userText);
  const editorStateKeywords = /(当前创作内容区域|当前内容区域|创作区|编辑器).*(内容|文案|正文|标题)|当前.*(文案|正文|标题|内容)是什么/i.test(userText);

  return fileKeywords || transformKeywords || publishKeywords || taskKeywords || researchKeywords || tabKeywords || editorStateKeywords;
};

const buildTransformInstruction = (args: Record<string, any>) => {
  const explicitInstruction = typeof args.instruction === 'string' ? args.instruction.trim() : '';
  if (explicitInstruction) {
    return explicitInstruction
      .replace(/并生成(?:修改)?建议(?:稿|列表)?/g, '')
      .replace(/生成(?:修改)?建议(?:稿|列表)?/g, '')
      .replace(/给出(?:修改)?建议(?:稿|列表)?/g, '')
      .trim();
  }

  const operation = typeof args.operation === 'string' ? args.operation.trim() : '';
  const targetLanguage = typeof args.targetLanguage === 'string' ? args.targetLanguage.trim() : '';
  const tone = typeof args.tone === 'string' ? args.tone.trim() : '';

  if (operation === 'translate') return `把全文完整翻译成${targetLanguage || '目标语言'}，保留原有段落结构和 Markdown 格式。`;
  if (operation === 'rewrite') return tone ? `按照${tone}风格改写全文，保留完整结构。` : '改写全文，保留完整结构。';
  if (operation === 'polish') return tone ? `按${tone}风格润色全文，保留完整结构。` : '润色全文，保留完整结构。';
  if (operation === 'summarize') return '总结全文，并输出整理后的完整内容。';
  return '';
};

const shouldKeepRewriteInline = (userText: string) => {
  const normalized = userText.trim();
  if (!normalized) return false;

  const asksRewrite =
    /(改写|润色|优化|修改|重写|翻译|续写|总结)/.test(normalized) &&
    /(正文|文章|内容|标题|编辑器|文稿|文本)/.test(normalized);
  const explicitlyWantsNewFile = /(新建.*文件|创建.*文件|另存为|保存到新文件|存成新文件)/.test(normalized);

  return asksRewrite && !explicitlyWantsNewFile;
};

const alignPlanWithInlineRewrite = (userText: string, plan: AgentPlan): AgentPlan => {
  if (plan.mode !== 'plan_and_act' || !shouldKeepRewriteInline(userText)) return plan;

  return {
    ...plan,
    steps: plan.steps
      .filter((step) => step.toolName !== 'create_local_file')
      .map((step) => {
        if (step.toolName !== 'transform_editor_content') return step;
        const nextInstruction =
          buildTransformInstruction(step.args) ||
          '直接将当前正文改写成更专业的中文，并返回完整改写结果。不要输出建议列表、说明或分析。';
        return {
          ...step,
          title: step.title
            .replace(/生成改写内容和建议/g, '生成改写结果')
            .replace(/创建新文件存储改写建议/g, '生成改写结果')
            .replace(/修改建议/g, '改写结果'),
          args: {
            ...step.args,
            instruction: `${nextInstruction} 请直接返回完整改写后的标题和正文，用于逐句审阅；不要输出“修改建议：”列表。`,
          },
        };
      }),
  };
};

const normalizeContentType = (value: string): ContentType | null => {
  const normalized = value.trim().toLowerCase();
  if (!normalized) return null;
  if (normalized === 'post' || normalized === '动态') return 'post';
  if (normalized === 'article' || normalized === '文章') return 'article';
  if (normalized === 'podcast' || normalized === '播客') return 'podcast';
  return null;
};

const buildTaskStepsFromPlan = (steps: PlannedAgentStep[]): AgentTaskStep[] =>
  steps.map((step) => ({
    id: step.id,
    title: step.title,
    toolName: step.toolName,
    args: step.args,
    status: 'pending',
  }));

const buildTodosFromTasksArg = (tasksArg: unknown): TodoItem[] => {
  if (!Array.isArray(tasksArg)) return [];
  return tasksArg
    .map<TodoItem | null>((item) => {
      if (typeof item === 'string') {
        const title = item.trim();
        return title ? { id: generateUUID(), title, status: 'pending' } : null;
      }
      if (item && typeof item === 'object' && typeof (item as { title?: unknown }).title === 'string') {
        const title = (item as { title: string }).title.trim();
        return title ? { id: generateUUID(), title, status: 'pending' } : null;
      }
      return null;
    })
    .filter((todo): todo is TodoItem => todo !== null);
};

const summarizeApprovalDraft = (draft: AgentApprovalDraft) => {
  const parts: string[] = [];
  if (draft.payload.title?.trim()) parts.push('包含标题修改');
  if (draft.payload.content?.trim()) parts.push(`正文 ${draft.payload.content.length} 字`);
  return parts.length > 0 ? `${draft.summary}（${parts.join('，')}）` : draft.summary;
};

const formatSearchResults = (results: Array<Record<string, any>>) =>
  results
    .map((item, index) => {
      const title = String(item.title || 'Untitled');
      const url = String(item.url || '');
      const snippet = String(item.content || item.snippet || '').trim();
      return [`${index + 1}. ${title}`, url ? `URL: ${url}` : '', snippet ? snippet.slice(0, 220) : '']
        .filter(Boolean)
        .join('\n');
    })
    .join('\n\n');

const buildToolDefinitions = () => [
  {
    type: 'function',
    function: {
      name: 'write_todo',
      description: '把当前任务拆成待办列表并写入 agent 任务视图。适用于用户明确要求先规划任务、列出 todo、分步执行。',
      parameters: {
        type: 'object',
        properties: {
          tasks: {
            type: 'array',
            items: {
              anyOf: [
                { type: 'string' },
                {
                  type: 'object',
                  properties: { title: { type: 'string', description: '任务标题' } },
                  required: ['title'],
                },
              ],
            },
            description: '要写入的任务数组',
          },
        },
        required: ['tasks'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_current_editor_state',
      description: '读取当前编辑器状态，包括当前 tab、标题、当前文件和正文内容。适用于用户询问当前创作区文案或当前正文是什么。',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'switch_content_tab',
      description: '切换创作内容 tab。仅支持“动态(post) / 文章(article) / 播客(podcast)”。',
      parameters: {
        type: 'object',
        properties: {
          contentType: { type: 'string', description: '目标 tab，可用 post/article/podcast 或 动态/文章/播客' },
        },
        required: ['contentType'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'open_local_file',
      description: "根据用户指令，在编辑器中打开一个本地文件。必须是'本地文件列表'中存在的文件名。",
      parameters: {
        type: 'object',
        properties: { fileName: { type: 'string', description: '要打开的文件名，如 readme.md' } },
        required: ['fileName'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_local_file',
      description: '根据用户指令，新建一个本地 Markdown 文件。如果用户没写 .md 扩展名，也按 Markdown 文件处理。',
      parameters: {
        type: 'object',
        properties: { fileName: { type: 'string', description: '要创建的文件名，如 idea.md 或 选题清单' } },
        required: ['fileName'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'rename_local_file',
      description: '根据用户指令，重命名一个现有的本地 Markdown 文件。oldFileName 必须存在于本地文件列表中。',
      parameters: {
        type: 'object',
        properties: {
          oldFileName: { type: 'string', description: '当前文件名，如 draft.md' },
          newFileName: { type: 'string', description: '新的文件名，如 article-v2.md 或 新标题' },
        },
        required: ['oldFileName', 'newFileName'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_local_file',
      description: '根据用户指令，删除一个现有的本地 Markdown 文件。fileName 必须存在于本地文件列表中。',
      parameters: {
        type: 'object',
        properties: { fileName: { type: 'string', description: '要删除的文件名，如 obsolete.md' } },
        required: ['fileName'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_web',
      description: '使用 Tavily 搜索网络信息。适用于联网研究、查找最新资料、查询网页信息。',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '搜索查询词' },
          maxResults: { type: 'number', description: '最多返回结果数，默认 5' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'transform_editor_content',
      description: '基于当前编辑器内容或指定本地文件内容，执行翻译、润色、改写、续写、总结等内容变换，并把结果写回编辑器。若提供 sourceFileName，则从该文件读取源内容；否则使用当前编辑器内容。',
      parameters: {
        type: 'object',
        properties: {
          instruction: { type: 'string', description: '对内容执行的具体指令，例如：把全文翻译成日语并保留段落结构' },
          sourceFileName: { type: 'string', description: '可选。源文件名，如 article.md；如果省略，则默认使用当前编辑器内容' },
        },
        required: ['instruction'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'apply_editor_content',
      description: '把标题或正文直接写入当前编辑器。适用于润色后替换正文、生成标题并填入编辑区等场景。',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '要写入编辑器的新标题，可选' },
          content: { type: 'string', description: '要写入编辑器的新正文，可选' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'select_publish_platforms',
      description: '根据用户指令，自动勾选准备发布的平台。必须使用平台的技术ID。',
      parameters: {
        type: 'object',
        properties: {
          platformIds: {
            type: 'array',
            items: { type: 'string' },
            description: "要勾选的平台ID列表。例如微信公众号是'wechat'，小红书是'xiaohongshu'，知乎是'zhihu'，微博是'weibo'等。",
          },
        },
        required: ['platformIds'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'toggle_auto_publish',
      description: '开启或关闭同步后的自动发布功能。',
      parameters: {
        type: 'object',
        properties: { enable: { type: 'boolean', description: 'true 为开启，false 为关闭' } },
        required: ['enable'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'trigger_sync',
      description: '在内容准备就绪、平台勾选完毕后，触发一键同步分发动作。只有在用户明确要求开始同步、发布或分发内容时才调用。',
      parameters: { type: 'object', properties: {} },
    },
  },
];

const fetchExternalResponse = async (url: string, init?: RequestInit): Promise<Response> => {
  const method = init?.method ?? 'GET';
  const headers = new Headers(init?.headers);
  const body =
    typeof init?.body === 'string'
      ? init.body
      : init?.body == null
        ? undefined
        : (() => {
            throw new Error('Only string request bodies are supported for external fetches.');
          })();

  const response = await chrome.runtime.sendMessage({
    type: 'external:fetch',
    url,
    init: {
      method,
      headers: Object.fromEntries(headers.entries()),
      body,
    },
  });

  if (!response) {
    throw new Error('Background fetch returned no response.');
  }

  if (response.status === 0) {
    throw new TypeError(response.error || 'Failed to fetch');
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
};

const fetchExternalStreamResponse = async (
  url: string,
  init?: RequestInit,
  signal?: AbortSignal,
): Promise<Response> => {
  const method = init?.method ?? 'GET';
  const headers = new Headers(init?.headers);
  const body =
    typeof init?.body === 'string'
      ? init.body
      : init?.body == null
        ? undefined
        : (() => {
            throw new Error('Only string request bodies are supported for streamed external fetches.');
          })();

  const port = chrome.runtime.connect({ name: 'external-stream' });
  const requestId = generateUUID();
  const encoder = new TextEncoder();
  let cleanedUp = false;
  let responseResolved = false;
  let responseReject: ((reason?: unknown) => void) | null = null;
  let metaMessageListener: ((message: any) => void) | null = null;
  let streamMessageListener: ((message: any) => void) | null = null;
  let disconnectListener: (() => void) | null = null;
  const abortError = new DOMException('Aborted', 'AbortError');

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    if (metaMessageListener) {
      port.onMessage.removeListener(metaMessageListener);
      metaMessageListener = null;
    }
    if (streamMessageListener) {
      port.onMessage.removeListener(streamMessageListener);
      streamMessageListener = null;
    }
    if (disconnectListener) {
      port.onDisconnect.removeListener(disconnectListener);
      disconnectListener = null;
    }
    try {
      port.disconnect();
    } catch {
      // ignore disconnect races
    }
  };

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      streamMessageListener = (message: any) => {
        if (!message || message.requestId !== requestId) return;

        if (message.type === 'response') {
          responseResolved = true;
          return;
        }
        if (message.type === 'chunk') {
          controller.enqueue(encoder.encode(String(message.chunk || '')));
          return;
        }
        if (message.type === 'end') {
          controller.close();
          cleanup();
          return;
        }
        if (message.type === 'error') {
          const error = new Error(message.error || 'Failed to fetch');
          if (!responseResolved && responseReject) {
            responseReject(error);
          } else {
            controller.error(error);
          }
          cleanup();
        }
      };

      disconnectListener = () => {
        if (!cleanedUp) {
          const error = new Error('Streaming connection closed unexpectedly.');
          if (!responseResolved && responseReject) {
            responseReject(error);
            responseReject = null;
          }
          controller.error(error);
        }
        cleanup();
      };

      port.onMessage.addListener(streamMessageListener);
      port.onDisconnect.addListener(disconnectListener);

      signal?.addEventListener(
        'abort',
        () => {
          port.postMessage({ type: 'abort', requestId });
          if (!responseResolved && responseReject) {
            responseReject(abortError);
            responseReject = null;
          }
          controller.error(abortError);
          cleanup();
        },
        { once: true },
      );
    },
  });

  const responseMeta = await new Promise<{ status: number; statusText: string; headers: Array<[string, string]> }>(
    (resolve, reject) => {
      responseReject = reject;

      metaMessageListener = (message: any) => {
        if (!message || message.requestId !== requestId) return;
        if (message.type === 'response') {
          responseResolved = true;
          if (metaMessageListener) {
            port.onMessage.removeListener(metaMessageListener);
            metaMessageListener = null;
          }
          resolve({
            status: message.status,
            statusText: message.statusText,
            headers: message.headers,
          });
        } else if (message.type === 'error') {
          if (metaMessageListener) {
            port.onMessage.removeListener(metaMessageListener);
            metaMessageListener = null;
          }
          reject(new Error(message.error || 'Failed to fetch'));
        }
      };

      port.onMessage.addListener(metaMessageListener);
      port.postMessage({
        type: 'start',
        requestId,
        url,
        init: {
          method,
          headers: Object.fromEntries(headers.entries()),
          body,
        },
      });
    },
  );

  return new Response(stream, {
    status: responseMeta.status,
    statusText: responseMeta.statusText,
    headers: responseMeta.headers,
  });
};

const readDeepSeekStream = async (
  response: Response,
  onDelta?: (delta: { content?: string; reasoning?: string }) => void,
) => {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('No stream reader available');

  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let content = '';
  let reasoning = '';

  const handlePayload = (payload: string) => {
    const trimmed = payload.trim();
    if (!trimmed || trimmed === '[DONE]') return;
    const data = JSON.parse(trimmed);
    const delta = data.choices?.[0]?.delta;
    if (!delta) return;

    const contentDelta = typeof delta.content === 'string' ? delta.content : '';
    const reasoningDelta = typeof delta.reasoning_content === 'string' ? delta.reasoning_content : '';

    if (reasoningDelta) reasoning += reasoningDelta;
    if (contentDelta) content += contentDelta;
    if (contentDelta || reasoningDelta) {
      onDelta?.({
        content: contentDelta || undefined,
        reasoning: reasoningDelta || undefined,
      });
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value || new Uint8Array(), { stream: !done });

    let boundaryIndex = buffer.indexOf('\n\n');
    while (boundaryIndex !== -1) {
      const rawEvent = buffer.slice(0, boundaryIndex);
      buffer = buffer.slice(boundaryIndex + 2);
      const payload = rawEvent
        .split('\n')
        .filter((line) => line.startsWith('data: '))
        .map((line) => line.slice(6))
        .join('\n');
      if (payload) handlePayload(payload);
      boundaryIndex = buffer.indexOf('\n\n');
    }

    if (done) {
      const payload = buffer
        .split('\n')
        .filter((line) => line.startsWith('data: '))
        .map((line) => line.slice(6))
        .join('\n');
      if (payload) handlePayload(payload);
      break;
    }
  }

  return { content, reasoning };
};

export function useAIWorkspaceController(appContext: AppContextData | undefined) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    { role: 'ai', text: '你好，我是你的内容灵感助手。有什么我可以帮忙的吗？' },
  ]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [currentSessionId, setCurrentSessionId] = useState<string>(generateUUID());
  const [currentSessionTitle, setCurrentSessionTitle] = useState<string>('新对话');
  const [historySessions, setHistorySessions] = useState<ChatSession[]>([]);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [selectedModelMode, setSelectedModelMode] = useState<'chat' | 'reasoner'>('chat');
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [appliedId, setAppliedId] = useState<number | null>(null);

  const messagesRef = useRef(messages);
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestSignalRef = useRef<AbortSignal | null>(null);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const saveSession = useCallback(async (id: string, title: string, msgs: ChatMessage[]) => {
    try {
      await chatDB.sessions.put({
        id,
        title,
        updatedAt: Date.now(),
        messages: msgs,
      });
      const sessions = await chatDB.sessions.orderBy('updatedAt').reverse().toArray();
      setHistorySessions(sessions);
    } catch (err) {
      console.error('Failed to save session:', err);
    }
  }, []);

  const loadHistory = useCallback(async () => {
    try {
      const sessions = await chatDB.sessions.orderBy('updatedAt').reverse().toArray();
      setHistorySessions(sessions);
    } catch (err) {
      console.error('Failed to load chat history:', err);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const getAppSnapshot = useCallback(() => {
    const live = appContext?.getCurrentState?.();
    return {
      contentType: (live?.contentType ?? appContext?.contentType ?? 'post') as ContentType,
      title: live?.title ?? appContext?.title ?? '',
      content: live?.content ?? appContext?.content ?? '',
      files: live?.files ?? appContext?.files ?? [],
      activeFile: live?.activeFile ?? appContext?.activeFile ?? null,
      selectedPlatforms: live?.selectedPlatforms ?? appContext?.selectedPlatforms ?? [],
      autoPublish: live?.autoPublish ?? false,
    };
  }, [appContext]);

  const createTaskRecord = useCallback(
    async (threadId: string, goal: string, steps: PlannedAgentStep[], summary?: string): Promise<AgentTask> => {
      const now = Date.now();
      const task: AgentTask = {
        id: generateUUID(),
        threadId,
        goal,
        status: 'running',
        steps: buildTaskStepsFromPlan(steps),
        summary,
        createdAt: now,
        updatedAt: now,
      };
      await agentDB.tasks.put(task);
      return task;
    },
    [],
  );

  const persistTask = useCallback(async (task: AgentTask) => {
    await agentDB.tasks.put({ ...task, updatedAt: Date.now() });
  }, []);

  const updateTaskStatus = useCallback(async (taskId: string, status: AgentTaskStatus) => {
    const task = await agentDB.tasks.get(taskId);
    if (!task) return;
    await agentDB.tasks.put({ ...task, status, updatedAt: Date.now() });
  }, []);

  const createApprovalRequest = useCallback(
    async (draft: AgentApprovalDraft, threadId: string, taskId?: string): Promise<AgentApprovalRequest> => {
      const now = Date.now();
      const approval: AgentApprovalRequest = {
        id: generateUUID(),
        threadId,
        taskId,
        kind: draft.kind,
        title: draft.title,
        summary: summarizeApprovalDraft(draft),
        payload: draft.payload,
        status: 'pending',
        createdAt: now,
        updatedAt: now,
      };
      await agentDB.approvals.put(approval);
      if (approval.kind === 'content_apply' && appContext?.onStageContentReview) {
        appContext.onStageContentReview(approval, async () => {});
      }
      return approval;
    },
    [appContext],
  );

  const generateTitle = useCallback(async (firstUserMsg: string, firstAiMsg: string) => {
    try {
      const response = await fetchExternalResponse(MODEL_API_URL, {
        method: 'POST',
        headers: MODEL_API_HEADERS,
        body: JSON.stringify({
          model: 'deepseek-chat',
          messages: [
            {
              role: 'system',
              content: '请根据用户的提问和AI的回答，总结一个简短的对话标题（5-10个字）。只输出标题文本，不要包含任何标点符号或额外说明。',
            },
            { role: 'user', content: `用户：${firstUserMsg}\n\nAI：${firstAiMsg}` },
          ],
        }),
      });

      if (response.ok) {
        const data = await response.json();
        const title = data.choices[0]?.message?.content?.trim().replace(/["']/g, '');
        if (title) return title;
      }
    } catch (err) {
      console.error('Title generation failed', err);
    }
    return firstUserMsg.slice(0, 10);
  }, []);

  const updateLastAssistantMessage = useCallback((updater: (message: ChatMessage) => ChatMessage) => {
    setMessages((prev) => {
      const updated = [...prev];
      const lastMessage = updated[updated.length - 1];
      if (!lastMessage || lastMessage.role !== 'ai') return prev;
      updated[updated.length - 1] = updater(lastMessage);
      messagesRef.current = updated;
      return updated;
    });
  }, []);

  const executeTool = useCallback(
    async (toolName: LocalToolName, args: Record<string, any>): Promise<LocalToolResult> => {
      if (!appContext) {
        return { output: '当前页面上下文不可用，无法执行本地操作。', status: 'error' };
      }

      try {
        const snapshot = getAppSnapshot();

        switch (toolName) {
          case 'open_local_file': {
            const resolved = resolveFileEntry(snapshot.files, String(args.fileName || ''));
            if (!resolved.entry) return { output: resolved.error || '未找到文件。', status: 'error' };
            appContext.onOpenFile?.(resolved.entry.name);
            await wait(250);
            return { output: `已打开 ${resolved.entry.name}，并将文件内容载入编辑器`, status: 'complete' };
          }
          case 'create_local_file': {
            const fileName = ensureMdExtension(String(args.fileName || ''));
            if (!fileName) return { output: '缺少文件名。', status: 'error' };
            if (snapshot.files.some((file) => String(file?.name || '').toLowerCase() === fileName.toLowerCase())) {
              return { output: `文件 ${fileName} 已存在。`, status: 'error' };
            }
            appContext.onCreateFile?.(fileName);
            await wait(350);
            appContext.onOpenFile?.(fileName);
            await wait(250);
            return { output: `已创建并打开 ${fileName}`, status: 'complete' };
          }
          case 'rename_local_file': {
            const resolved = resolveFileEntry(snapshot.files, String(args.oldFileName || ''));
            const newFileName = ensureMdExtension(String(args.newFileName || ''));
            if (!resolved.entry || !newFileName) return { output: resolved.error || '重命名参数不完整。', status: 'error' };
            if (snapshot.files.some((file) => String(file?.name || '').toLowerCase() === newFileName.toLowerCase())) {
              return { output: `目标文件 ${newFileName} 已存在。`, status: 'error' };
            }
            appContext.onRenameFile?.(resolved.entry.name, newFileName);
            await wait(300);
            return { output: `已将 ${resolved.entry.name} 重命名为 ${newFileName}`, status: 'complete' };
          }
          case 'delete_local_file': {
            const resolved = resolveFileEntry(snapshot.files, String(args.fileName || ''));
            if (!resolved.entry) return { output: resolved.error || '未找到文件。', status: 'error' };
            appContext.onDeleteFile?.(resolved.entry.name);
            await wait(300);
            return { output: `已删除 ${resolved.entry.name}`, status: 'complete' };
          }
          case 'write_todo': {
            const todos = buildTodosFromTasksArg(args.tasks);
            if (!todos.length) return { output: '没有可写入的任务。', status: 'error' };
            const tasks = todos.map((todo, idx) => `${idx + 1}. ${todo.title}`);
            return {
              output: `已写入 ${tasks.length} 个任务：\n${tasks.join('\n')}`,
              status: 'complete',
              todos,
            };
          }
          case 'read_current_editor_state': {
            const body = snapshot.content.trim();
            const preview = body ? (body.length > 1200 ? `${body.slice(0, 1200)}\n\n[内容过长，已截断显示前 1200 个字符]` : body) : '（当前正文为空）';
            return {
              output: [
                `当前编辑模式：${CONTENT_TYPE_LABELS[snapshot.contentType] || snapshot.contentType}`,
                `当前标题：${snapshot.title || '（无标题）'}`,
                `当前打开文件：${snapshot.activeFile?.name || '（未绑定本地文件）'}`,
                `当前正文：\n${preview}`,
              ].join('\n'),
              status: 'complete',
            };
          }
          case 'switch_content_tab': {
            if (!appContext.onSetContentType) return { output: '当前页面未暴露 tab 切换能力。', status: 'error' };
            const requested = typeof args.contentType === 'string' ? args.contentType : typeof args.tab === 'string' ? args.tab : '';
            const nextType = normalizeContentType(requested);
            if (!nextType) return { output: '无法识别目标 tab，请使用“动态 / 文章 / 播客”之一。', status: 'error' };
            appContext.onSetContentType(nextType);
            await wait(120);
            return { output: `已切换到“${CONTENT_TYPE_LABELS[nextType]}”tab`, status: 'complete' };
          }
          case 'search_web': {
            const query = typeof args.query === 'string' ? args.query.trim() : '';
            const maxResults = typeof args.maxResults === 'number' ? Math.max(1, Math.min(8, args.maxResults)) : 5;
            if (!query) return { output: '缺少搜索关键词。', status: 'error' };
            if (!TAVILY_API_KEY) return { output: '未配置 Tavily API Key。请在构建环境中设置 VITE_TAVILY_API_KEY。', status: 'error' };

            const response = await fetchExternalResponse(TAVILY_API_URL, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                api_key: TAVILY_API_KEY,
                query,
                max_results: maxResults,
                topic: 'general',
                include_raw_content: false,
              }),
            });

            if (!response.ok) return { output: `网页搜索失败：${response.status}`, status: 'error' };
            const data = await response.json();
            const results = Array.isArray(data?.results) ? data.results : [];
            if (!results.length) return { output: `没有找到和“${query}”相关的结果。`, status: 'complete' };
            return { output: formatSearchResults(results), status: 'complete' };
          }
          case 'transform_editor_content': {
            const instruction = buildTransformInstruction(args);
            const sourceFileName = typeof args.sourceFileName === 'string' ? args.sourceFileName : '';
            if (!instruction) return { output: '缺少变换指令。', status: 'error' };

            let sourceTitle = snapshot.title || '';
            let sourceContent = snapshot.content || '';
            let sourceLabel = snapshot.activeFile?.name || '当前编辑器内容';

            if (sourceFileName.trim()) {
              const resolved = resolveFileEntry(snapshot.files, sourceFileName);
              if (!resolved.entry) return { output: resolved.error || '未找到源文件。', status: 'error' };
              const file = await resolved.entry.handle.getFile();
              const rawContent = await file.text();
              sourceTitle = parseFrontmatterTitle(rawContent) ?? resolved.entry.name.replace(/\.md$/i, '');
              sourceContent = rawContent;
              sourceLabel = resolved.entry.name;
            }

            if (!sourceTitle && !sourceContent.trim()) return { output: '当前没有可处理的标题或正文。', status: 'error' };
            if (sourceContent.length > 18000) {
              return {
                output: `源内容过长（${sourceContent.length} 字），当前本地助手不适合一次性全量改写。请先缩小范围或指定段落。`,
                status: 'error',
              };
            }

            const response = await fetchExternalResponse(MODEL_API_URL, {
              method: 'POST',
              headers: MODEL_API_HEADERS,
              body: JSON.stringify({
                model: 'deepseek-chat',
                response_format: { type: 'json_object' },
                messages: [
                  {
                    role: 'system',
                    content:
                      '你是一个编辑器内容变换器。请严格按用户指令处理输入的标题和正文，并输出 JSON。\n\n严格输出：\n- title: 处理后的标题字符串。若不需要改标题，则返回原标题。\n- content: 处理后的正文字符串。必须返回完整正文，不要只返回摘要。\n\n要求：\n1. 保留正文的整体结构、段落层级和 Markdown 语法。\n2. 如果用户要求翻译，就把标题和正文完整翻译到目标语言。\n3. 如果用户要求润色、改写、续写、总结，就直接返回处理后的完整结果。\n4. 如果用户提到“建议”“修改建议”“建议稿”，也必须把建议直接体现在完整改写稿中，不要输出“修改建议：”列表、提纲或解释。\n5. 不要解释，不要输出 JSON 以外的内容。',
                  },
                  {
                    role: 'user',
                    content: `内容类型：${snapshot.contentType === 'article' ? '文章' : '动态'}\n源内容来源：${sourceLabel}\n用户指令：${instruction}\n\n原标题：\n${sourceTitle || '（无）'}\n\n原正文：\n${sourceContent || '（无）'}`,
                  },
                ],
                temperature: 0.2,
              }),
            });

            if (!response.ok) return { output: `内容处理失败：${response.status}`, status: 'error' };
            const data = await response.json();
            const content = data.choices?.[0]?.message?.content || '{}';
            const parsed = JSON.parse(content);
            const nextTitle = typeof parsed?.title === 'string' ? parsed.title.trim() : sourceTitle;
            const nextContent = typeof parsed?.content === 'string' ? parsed.content : '';
            if (!nextContent.trim()) return { output: '模型没有返回可写入的正文。', status: 'error' };

            return {
              output: `已基于${sourceLabel}生成修改建议，等待你确认后再写入编辑器；正文长度 ${nextContent.length} 字`,
              status: 'waiting_approval',
              approvalDraft: {
                kind: 'content_apply',
                title: '应用 AI 改写结果',
                summary: `已根据“${instruction}”生成新的标题或正文，可先确认再应用。`,
                payload: {
                  title: nextTitle,
                  content: nextContent,
                  instruction,
                  sourceFileName: sourceFileName || snapshot.activeFile?.name,
                  sourceTitle,
                  sourceContent,
                },
              },
            };
          }
          case 'apply_editor_content': {
            const nextContent = typeof args.content === 'string' ? args.content : undefined;
            const nextTitle = typeof args.title === 'string' ? args.title : undefined;
            if (!nextContent && !nextTitle) return { output: '没有可写入编辑器的标题或内容。', status: 'error' };
            return {
              output: [
                nextTitle ? `已准备标题《${nextTitle}》` : '',
                nextContent ? `已准备正文，长度 ${nextContent.length} 字` : '',
                '等待你确认后写入编辑器',
              ]
                .filter(Boolean)
                .join('；'),
              status: 'waiting_approval',
              approvalDraft: {
                kind: 'content_apply',
                title: '应用 AI 生成内容',
                summary: 'AI 已准备好新的标题或正文，确认后才会写入当前编辑区。',
                payload: { title: nextTitle, content: nextContent },
              },
            };
          }
          case 'select_publish_platforms': {
            const platformIds = Array.isArray(args.platformIds) ? args.platformIds.filter((id) => typeof id === 'string') : [];
            if (!platformIds.length) return { output: '没有可勾选的平台。', status: 'error' };
            const currentSelected = snapshot.selectedPlatforms || [];
            appContext.onSelectPlatforms?.(Array.from(new Set([...currentSelected, ...platformIds])));
            await wait(150);
            return { output: `已勾选平台：${platformIds.join('、')}`, status: 'complete' };
          }
          case 'toggle_auto_publish': {
            const enable = Boolean(args.enable);
            appContext.onToggleAutoPublish?.(enable);
            await wait(100);
            return { output: enable ? '已开启自动发布' : '已关闭自动发布', status: 'complete' };
          }
          case 'trigger_sync': {
            if (!snapshot.content.trim()) return { output: '当前内容为空，无法开始同步。', status: 'error' };
            if (snapshot.selectedPlatforms.length === 0) return { output: '当前没有勾选任何平台。', status: 'error' };
            appContext.onTriggerSync?.();
            await wait(150);
            return { output: '已触发同步发布', status: 'complete' };
          }
          default:
            return { output: '暂不支持该工具。', status: 'error' };
        }
      } catch (error) {
        return { output: error instanceof Error ? error.message : '工具执行失败', status: 'error' };
      }
    },
    [appContext, getAppSnapshot],
  );

  const buildAgentContinuation = useCallback(
    async (userText: string, executedSteps: Array<{ title: string; output: string; status: string }>): Promise<AgentContinuation | null> => {
      const snapshot = getAppSnapshot();
      const response = await fetchExternalStreamResponse(
        MODEL_API_URL,
        {
          method: 'POST',
          headers: MODEL_API_HEADERS,
          body: JSON.stringify({
            model: 'deepseek-reasoner',
            stream: true,
            response_format: { type: 'json_object' },
            messages: [
              {
                role: 'system',
                content:
                  '你是一个浏览器插件里的本地任务继续规划器。请根据当前执行结果，判断任务是否已完成。\n\n严格输出 JSON：\n- done: boolean\n- reply: 给用户看的简短中文总结\n- nextStep: 若 done=false 且还需要继续执行，则提供一个下一步对象，包含 id/title/toolName/args\n\n可用工具只有：\n- write_todo\n- read_current_editor_state\n- switch_content_tab\n- open_local_file\n- create_local_file\n- rename_local_file\n- delete_local_file\n- search_web\n- transform_editor_content\n- apply_editor_content\n- select_publish_platforms\n- toggle_auto_publish\n- trigger_sync\n\n如果任务已经完成，就返回 done=true，不要再造步骤。\n如果还差最后一小步，就只返回一个 nextStep。不要一次返回多步。\n额外规则：\n1. open_local_file 已经会把文件内容载入编辑器，所以“恢复文件内容”“把文件内容放到创作区”在 open_local_file 成功后通常就已经完成。\n2. apply_editor_content 只在你手里已经有明确 title/content 时才能使用；不要为了“保存一下”或“恢复一下”返回一个空的 apply_editor_content。\n3. 当前打开文件时，编辑器内容变更会自动写回本地文件；不要再额外造一个“保存文件”步骤。',
              },
              {
                role: 'user',
                content: `用户原始请求：${userText}\n\n当前状态：\n- 编辑模式：${CONTENT_TYPE_LABELS[snapshot.contentType] || snapshot.contentType}\n- 标题：${snapshot.title || '无'}\n- 内容摘要：${snapshot.content ? snapshot.content.slice(0, 120) + '...' : '无'}\n- 本地文件：${snapshot.files.map((f) => f.name).join(', ') || '无'}\n- 当前打开文件：${snapshot.activeFile?.name || '无'}\n- 已选平台：${snapshot.selectedPlatforms.join(', ') || '无'}\n- 自动发布：${snapshot.autoPublish ? '开启' : '关闭'}\n\n已执行步骤：\n${executedSteps.map((step, idx) => `${idx + 1}. ${step.title} -> ${step.output} (${step.status})`).join('\n') || '无'}`,
              },
            ],
            temperature: 0.2,
          }),
        },
        requestSignalRef.current ?? undefined,
      );

      if (!response.ok) throw new Error(`Continuation API error: ${response.status}`);

      const { content } = await readDeepSeekStream(response);
      const raw = JSON.parse(content || '{}');
      const nextStep =
        raw?.nextStep &&
        typeof raw.nextStep === 'object' &&
        typeof raw.nextStep.toolName === 'string' &&
        ALLOWED_TOOL_NAMES.has(raw.nextStep.toolName as LocalToolName)
          ? {
              id: typeof raw.nextStep.id === 'string' && raw.nextStep.id ? raw.nextStep.id : `step-${Date.now()}`,
              title: typeof raw.nextStep.title === 'string' && raw.nextStep.title.trim() ? raw.nextStep.title.trim() : '补充步骤',
              toolName: raw.nextStep.toolName as LocalToolName,
              args: raw.nextStep.args && typeof raw.nextStep.args === 'object' ? raw.nextStep.args : {},
            }
          : undefined;

      return {
        done: Boolean(raw?.done),
        reply: typeof raw?.reply === 'string' ? raw.reply.trim() : undefined,
        nextStep,
      };
    },
    [getAppSnapshot],
  );

  const buildAgentPlan = useCallback(
    async (userText: string, platformNames: string, connectedPlatformNames: string): Promise<AgentPlan | null> => {
      const snapshot = getAppSnapshot();
      const plannerPrompt =
        '你是一个浏览器插件里的本地任务规划器。你的职责是判断用户请求是否需要拆解为 todo 并调用本地工具。\n\n请严格输出 JSON 对象，字段如下：\n- mode: "direct_answer" 或 "plan_and_act"\n- reply: 给用户看的简短中文回复\n- thinkingSummary: 可选，一句话说明你对用户任务的理解，不要写执行结果或完成总结\n- steps: 仅在 mode 为 plan_and_act 时提供数组，每一项包含：\n  - id\n  - title\n  - toolName\n  - args\n\n可用工具只有这些：\n- read_current_editor_state\n- switch_content_tab\n- open_local_file\n- create_local_file\n- rename_local_file\n- delete_local_file\n- search_web\n- transform_editor_content\n- apply_editor_content\n- select_publish_platforms\n- toggle_auto_publish\n- trigger_sync\n\n规则：\n1. 如果只是普通问答或不需要动界面，返回 direct_answer。\n2. 如果需要动本地文件、编辑当前标题/正文、读取当前编辑器状态、切换 tab、勾选平台、切换自动发布、触发同步，就返回 plan_and_act。\n3. steps 按执行顺序给出，尽量简洁，最多 5 步。\n4. toolName 必须严格使用上面的技术名。\n5. 当 mode 为 plan_and_act 时，必须给出 thinkingSummary，先说明你的任务理解和规划依据。\n6. 返回的 steps 里不要包含 write_todo。任务规划本身是内部控制行为，不是用户可见执行步骤。\n7. 如果用户要求查看当前编辑器里的标题、正文、创作区文案，请优先使用 read_current_editor_state。\n8. 如果用户要求切换到“动态 / 文章 / 播客”tab，请使用 switch_content_tab。\n9. 如果用户要求联网搜索、网页检索、查询最新资料、web research，请优先使用 search_web。\n10. search_web 的 args 至少包含 query，可选 maxResults。\n11. 如果用户要求先规划任务再执行，直接返回真正的执行步骤，不要把“规划任务”本身作为一步返回。\n12. 如果用户明确指定了“某个本地文件”并要求翻译、润色、改写、续写、总结，优先直接使用 transform_editor_content，并把源文件名放进 sourceFileName；不要先 open_local_file 再变换，除非用户明确说“先打开看看”。\n13. open_local_file 会自动把该文件内容载入编辑器；如果用户说“恢复某文件内容”“把某文件放到创作区”，通常只需要 open_local_file，不要再补一个空的 apply_editor_content。\n14. apply_editor_content 只适用于你已经明确持有完整 title/content 文本的情况；不要用它来做翻译、润色、改写。\n15. 如果用户要求翻译、润色、改写、续写、总结当前编辑器内容或某个本地文件，请优先使用 transform_editor_content。若指定了 sourceFileName，就把源文件名写进 args.sourceFileName。\n16. transform_editor_content 的 args 优先使用 instruction 字段；不要只给 operation/targetLanguage，除非同时也给了 instruction。\n17. fileName 不能为空。open/rename/delete 必须引用当前文件列表里真实存在的文件。create_local_file 不能创建空名字文件。\n18. 如果用户要求“新建一个文件然后写入结果”，优先顺序应该是：先 create_local_file 创建并打开目标文件，再调用 transform_editor_content 并通过 sourceFileName 指向源文件，这样结果会写入新文件。\n19. 如果用户要求“新建一个文件然后写入结果”，且没有给出新文件名，优先用“原文件名-处理结果”这类可读名字，不要生成空文件名。\n20. 如果用户要求改写、润色、优化正文，即使提到“建议”或“修改建议”，也不要创建建议文件，不要产出建议清单，而是直接生成完整改写结果，用于在当前正文中逐句审阅。\n21. 不要输出任何 JSON 以外的内容。';

      const response = await fetchExternalStreamResponse(
        MODEL_API_URL,
        {
          method: 'POST',
          headers: MODEL_API_HEADERS,
          body: JSON.stringify({
            model: 'deepseek-reasoner',
            stream: true,
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: plannerPrompt },
              {
                role: 'user',
                content: `用户请求：${userText}\n\n当前状态：\n- 编辑模式：${CONTENT_TYPE_LABELS[snapshot.contentType] || snapshot.contentType}\n- 标题：${snapshot.title || '无'}\n- 内容摘要：${snapshot.content ? snapshot.content.slice(0, 120) + '...' : '无'}\n- 本地文件：${snapshot.files.map((f) => f.name).join(', ') || '无'}\n- 当前打开文件：${snapshot.activeFile?.name || '无'}\n- 已选平台：${platformNames || '无'}\n- 已连接平台：${connectedPlatformNames || '无'}\n- 自动发布：${snapshot.autoPublish ? '开启' : '关闭'}`,
              },
            ],
            temperature: 0.2,
          }),
        },
        requestSignalRef.current ?? undefined,
      );

      if (!response.ok) throw new Error(`Planner API error: ${response.status}`);

      let streamedReasoning = '';
      const { content, reasoning } = await readDeepSeekStream(response, (delta) => {
        if (!delta.reasoning) return;
        streamedReasoning += delta.reasoning;
        updateLastAssistantMessage((message) => ({ ...message, reasoning: streamedReasoning }));
      });

      const plan = normalizeAgentPlan(JSON.parse(content || '{}'));
      if (!plan) return null;
      if (plan.mode === 'plan_and_act' && !plan.thinkingSummary && reasoning.trim()) {
        plan.thinkingSummary = reasoning.trim();
      }
      return alignPlanWithInlineRewrite(userText, plan);
    },
    [getAppSnapshot, updateLastAssistantMessage],
  );

  const sendMessage = useCallback(
    async (content: string) => {
      const userText = content.trim();
      if (!userText || isLoading) return;

      const cleanedOldMessages = messagesRef.current.map((message) =>
        message.role === 'ai' ? { ...message, suggestedQuestions: undefined } : message,
      );
      const newMessages: ChatMessage[] = [...cleanedOldMessages, { role: 'user', text: userText }];
      const placeholderMessage: ChatMessage = { role: 'ai', text: '', reasoning: '', isThinking: false };
      const stagedMessages = [...newMessages, placeholderMessage];
      messagesRef.current = stagedMessages;
      setMessages(stagedMessages);
      setIsLoading(true);
      setIsStreaming(true);

      const activeAbortController = new AbortController();
      abortControllerRef.current = activeAbortController;
      requestSignalRef.current = activeAbortController.signal;

      const getPlatformNames = (ids: string[]) =>
        ids.map((id) => allPlatformConfigs.find((config) => config.id === id)?.name || id).join(', ');

      const connectedPlatformIds = appContext
        ? Array.from(appContext.loginStatuses.entries())
            .filter(([_, status]) => status === 'connected')
            .map(([id]) => id)
        : [];

      const systemPrompt = appContext
        ? `你是一个智能内容发布助手。你可以通过工具（Tools）控制用户的应用界面。当前用户的应用状态如下：
- 当前编辑模式：${CONTENT_TYPE_LABELS[(appContext.contentType as ContentType)] || appContext.contentType}
- 标题：${appContext.title || '无'}
- 内容摘要：${appContext.content ? appContext.content.slice(0, 100) + '...' : '无'}
- 本地文件列表：${appContext.files.map((f) => f.name).join(', ') || '无'}
- 当前打开的文件：${appContext.activeFile?.name || '无'}
- 已选择发布平台：${getPlatformNames(appContext.selectedPlatforms) || '无'}
- 已连接平台：${getPlatformNames(connectedPlatformIds) || '无'}

如果用户要求你打开、新建、重命名、删除本地文件，编辑当前标题或正文，切换到“动态 / 文章 / 播客”tab，读取当前创作区标题或正文，或勾选平台、开启自动发布，请务必调用相应的 tool。不要只是口头答应，一定要调用工具。`
        : '你是一个智能内容助手。';

      let thinkingStartTime: number | undefined;
      let thinkingDuration: number | undefined;
      let isThinking = false;

      const closeThinkingStage = (endTime = Date.now()) => {
        if (!isThinking || !thinkingStartTime) return;
        thinkingDuration = Math.max(1, Math.round((endTime - thinkingStartTime) / 1000));
        isThinking = false;
      };

      try {
        let selectedModel = selectedModelMode === 'reasoner' ? 'deepseek-reasoner' : 'deepseek-chat';
        let useTools = false;
        let intent: 'TOOL' | 'REASON' | 'CHAT' = selectedModelMode === 'reasoner' ? 'REASON' : 'CHAT';

        const toolRouterPrompt = `请判断用户最后一条消息是否要求执行界面操作或本地工具动作。
如果需要调用工具（如：打开文件、切换 tab、勾选平台、开启自动发布、开始同步/分发等），只回复 "TOOL"。
如果不需要调用工具，只回复 "NO_TOOL"。`;

        if (appContext && shouldForceToolIntent(userText)) {
          intent = 'TOOL';
          useTools = true;
        }

        try {
          if (intent !== 'TOOL' && appContext) {
            const routerResponse = await fetchExternalResponse(MODEL_API_URL, {
              method: 'POST',
              headers: MODEL_API_HEADERS,
              body: JSON.stringify({
                model: 'deepseek-chat',
                messages: [
                  { role: 'system', content: toolRouterPrompt },
                  { role: 'user', content: userText },
                ],
                max_tokens: 5,
                temperature: 0.1,
              }),
            });
            if (routerResponse.ok) {
              const routerData = await routerResponse.json();
              const detectedIntent = routerData.choices[0]?.message?.content?.trim();
              if (detectedIntent === 'TOOL') {
                intent = 'TOOL';
                useTools = true;
              }
            }
          }
        } catch (err) {
          console.warn('Tool intent router failed, falling back to selected model.', err);
        }

        if (intent === 'TOOL' && appContext) {
          try {
            const selectedPlatformNames = getPlatformNames(appContext.selectedPlatforms);
            const connectedPlatformNames = getPlatformNames(connectedPlatformIds);
            let latestTaskSnapshot: TaskSnapshot = {};
            const taskSnapshots: TaskSnapshot[] = [];

            const runResult = await runMascotAgentGraph(
              {
                threadId: currentSessionId,
                userText,
                selectedPlatformNames,
                connectedPlatformNames,
              },
              {
                buildPlan: buildAgentPlan as any,
                buildContinuation: buildAgentContinuation as any,
                executeTool: (toolName, args) => executeTool(toolName as LocalToolName, args),
                createTaskRecord: (threadId, goal, steps, summary) =>
                  createTaskRecord(threadId, goal, steps as PlannedAgentStep[], summary),
                persistTask,
                createApprovalRequest,
                onUpdate: async (update) => {
                  const previousSnapshot = latestTaskSnapshot;
                  latestTaskSnapshot = {
                    ...latestTaskSnapshot,
                    ...update,
                  };
                  const nextSnapshotEvents = buildTaskSnapshotEvents(latestTaskSnapshot, previousSnapshot);
                  taskSnapshots.push(...nextSnapshotEvents);
                  updateLastAssistantMessage((message) => ({
                    ...message,
                    ...update,
                    taskSnapshots: appendTaskSnapshots(message.taskSnapshots, nextSnapshotEvents),
                  }));
                },
              },
            );

            const assistantMessage: ChatMessage = {
              role: 'ai',
              agentTaskId: runResult.agentTaskId,
              text: runResult.text || '',
              todos: runResult.todos,
              toolSteps: runResult.toolSteps,
              approvalRequests: runResult.approvalRequests,
              taskSnapshots,
            };

            let newTitle = currentSessionTitle;
            const isFirstRound = newMessages.filter((message) => message.role === 'user').length === 1;
            if (isFirstRound) {
              const generatedTitle = await generateTitle(userText, assistantMessage.text || '本地任务处理');
              if (generatedTitle) {
                newTitle = generatedTitle;
                setCurrentSessionTitle(newTitle);
              }
            }

            const finalMessages = [...newMessages, assistantMessage];
            messagesRef.current = finalMessages;
            setMessages(finalMessages);
            await saveSession(currentSessionId, newTitle, finalMessages);
            return;
          } catch (plannerError) {
            console.warn('Agent planner failed, falling back to standard tool flow.', plannerError);
          }
        }

        const requestPayload: any = {
          model: selectedModel,
          stream: true,
          messages: [
            { role: 'system', content: systemPrompt },
            ...newMessages.map((message) => ({
              role: message.role === 'ai' ? 'assistant' : 'user',
              content: message.text,
            })),
          ],
        };

        if (useTools) {
          requestPayload.tools = buildToolDefinitions();
        }

        const response = await fetchExternalStreamResponse(
          MODEL_API_URL,
          {
            method: 'POST',
            headers: MODEL_API_HEADERS,
            body: JSON.stringify(requestPayload),
          },
          activeAbortController.signal,
        );

        if (!response.ok) throw new Error(`API error: ${response.status}`);

        const reader = response.body?.getReader();
        if (!reader) throw new Error('No stream reader available');
        const decoder = new TextDecoder('utf-8');

        let aiText = '';
        let aiReasoning = '';
        let toolCallName = '';
        let toolCallArgs = '';
        let usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number } | undefined;
        const toolCallSnapshots: TaskSnapshot[] = [];

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const chunk = decoder.decode(value, { stream: true });
          const lines = chunk.split('\n').filter((line) => line.trim() !== '');
          for (const line of lines) {
            if (!line.startsWith('data: ')) continue;
            const dataStr = line.slice(6).trim();
            if (dataStr === '[DONE]') continue;
            try {
              const data = JSON.parse(dataStr);
              const delta = data.choices?.[0]?.delta;
              if (!delta) continue;
              const hasReasoningDelta = typeof delta.reasoning_content === 'string' && delta.reasoning_content.length > 0;
              const hasContentDelta = typeof delta.content === 'string' && delta.content.length > 0;
              const hasToolCallDelta = Array.isArray(delta.tool_calls) && delta.tool_calls.length > 0;

              if (hasReasoningDelta) {
                aiReasoning += delta.reasoning_content;
                if (!thinkingStartTime) {
                  thinkingStartTime = Date.now();
                }
                isThinking = true;
              }

              if (hasContentDelta) {
                closeThinkingStage();
                aiText += delta.content;
              }

              if (delta.tool_calls && delta.tool_calls.length > 0) {
                closeThinkingStage();
                const tc = delta.tool_calls[0];
                if (tc.function?.name) toolCallName = tc.function.name;
                if (tc.function?.arguments) toolCallArgs += tc.function.arguments;
              }
              // 捕获 usage (通常在最后一条消息中)
              if (data.usage) {
                usage = data.usage;
              }
              if (hasReasoningDelta || hasContentDelta || hasToolCallDelta || data.usage) {
                updateLastAssistantMessage((message) => ({
                  ...message,
                  text: aiText || (toolCallName ? '正在执行操作...' : ''),
                  reasoning: aiReasoning,
                  thinkingStartTime: isThinking ? thinkingStartTime : undefined,
                  thinkingDuration,
                  isThinking,
                }));
              }
            } catch {
              // ignore malformed chunk
            }
          }
        }

        closeThinkingStage();

        const toolCallApprovals: AgentApprovalRequest[] = [];
        let toolCallTodos: TodoItem[] | undefined;
        let toolCallSteps: ToolStepRecord[] | undefined;
        let latestToolOutput = '';

        const updateFallbackToolStep = (updater: (step: ToolStepRecord) => ToolStepRecord) => {
          if (!toolCallSteps?.length) return;
          toolCallSteps = [updater(toolCallSteps[0])];
        };

        if (toolCallName && toolCallArgs) {
          try {
            const args = JSON.parse(toolCallArgs);
            let actionResultMsg = '';
            const snapshot = getAppSnapshot();
            const fileNames = snapshot.files.map((file) => file.name);
            const toolStepId = `fallback-tool-${Date.now()}`;

            if (toolCallName !== 'write_todo') {
              toolCallSteps = [
                {
                  id: toolStepId,
                  parentTodoId: toolCallTodos?.[0]?.id,
                  toolName: toolCallName as LocalToolName,
                  summary: toolCallName,
                  input: JSON.stringify(args, null, 2),
                  status: 'running',
                },
              ];
              updateLastAssistantMessage((message) => ({
                ...message,
                toolSteps: toolCallSteps,
                taskSnapshots: appendTaskSnapshots(
                  message.taskSnapshots,
                  buildTaskSnapshotEvents(
                    {
                      toolSteps: toolCallSteps,
                    },
                    {
                      toolSteps: message.toolSteps,
                    },
                  ),
                ),
              }));
              toolCallSnapshots.push(
                ...buildTaskSnapshotEvents(
                  {
                    toolSteps: toolCallSteps,
                  },
                  { text: aiText },
                ),
              );
            }

            if (toolCallName === 'write_todo' || toolCallName === 'read_current_editor_state' || toolCallName === 'switch_content_tab') {
              const result = await executeTool(toolCallName as LocalToolName, args);
              actionResultMsg = result.output;
              if (result.todos?.length) {
                const previousTodos = toolCallTodos;
                toolCallTodos = result.todos;
                updateLastAssistantMessage((message) => ({
                  ...message,
                  todos: result.todos,
                  taskSnapshots: appendTaskSnapshots(
                    message.taskSnapshots,
                    buildTaskSnapshotEvents(
                      { todos: result.todos },
                      { todos: previousTodos ?? message.todos },
                    ),
                  ),
                }));
                toolCallSnapshots.push(
                  ...buildTaskSnapshotEvents(
                    { todos: result.todos },
                    { todos: previousTodos, text: aiText },
                  ),
                );
              }
              updateFallbackToolStep((step) => ({
                ...step,
                parentTodoId: result.todos?.[0]?.id,
                output: result.output,
                status: result.status,
              }));
            } else if (toolCallName === 'open_local_file' && appContext?.onOpenFile) {
              const resolved = resolveFileEntry(snapshot.files, String(args.fileName || ''));
              actionResultMsg = resolved.entry ? `已为您打开文件：${resolved.entry.name}，并载入到创作区` : resolved.error || '未找到文件。';
              if (resolved.entry) appContext.onOpenFile(resolved.entry.name);
            } else if (toolCallName === 'create_local_file' && appContext?.onCreateFile) {
              const normalizedFileName = ensureMdExtension(args.fileName || '');
              if (!normalizedFileName) {
                actionResultMsg = '缺少文件名，无法创建文件。';
              } else if (fileNames.includes(normalizedFileName)) {
                actionResultMsg = `文件 ${normalizedFileName} 已存在，未重复创建。`;
              } else {
                appContext.onCreateFile(normalizedFileName);
                await wait(350);
                appContext.onOpenFile?.(normalizedFileName);
                actionResultMsg = `已为您新建并打开文件：${normalizedFileName}`;
              }
            } else if (toolCallName === 'rename_local_file' && appContext?.onRenameFile) {
              const resolved = resolveFileEntry(snapshot.files, String(args.oldFileName || ''));
              const newFileName = ensureMdExtension(args.newFileName || '');
              if (!resolved.entry) {
                actionResultMsg = resolved.error || '未找到文件，无法重命名。';
              } else if (fileNames.includes(newFileName)) {
                actionResultMsg = `目标文件名 ${newFileName} 已存在，请换一个名字。`;
              } else {
                appContext.onRenameFile(resolved.entry.name, newFileName);
                actionResultMsg = `已将 ${resolved.entry.name} 重命名为 ${newFileName}`;
              }
            } else if (toolCallName === 'delete_local_file' && appContext?.onDeleteFile) {
              const resolved = resolveFileEntry(snapshot.files, String(args.fileName || ''));
              if (!resolved.entry) {
                actionResultMsg = resolved.error || '未找到文件，无法删除。';
              } else {
                appContext.onDeleteFile(resolved.entry.name);
                actionResultMsg = `已为您删除文件：${resolved.entry.name}`;
              }
            } else if (toolCallName === 'search_web') {
              actionResultMsg = (await executeTool(toolCallName as LocalToolName, args)).output;
            } else if (toolCallName === 'transform_editor_content' || toolCallName === 'apply_editor_content') {
              const result = await executeTool(toolCallName as LocalToolName, args);
              actionResultMsg = result.output;
              if (result.approvalDraft) {
                const previousApprovals = [...toolCallApprovals];
                const approval = await createApprovalRequest(result.approvalDraft, currentSessionId);
                toolCallApprovals.push(approval);
                updateLastAssistantMessage((message) => {
                  const nextApprovals = [...(message.approvalRequests || []), approval];
                  const updated = {
                    ...message,
                    approvalRequests: nextApprovals,
                    taskSnapshots: appendTaskSnapshots(
                      message.taskSnapshots,
                      buildTaskSnapshotEvents(
                        { approvalRequests: nextApprovals },
                        { approvalRequests: message.approvalRequests },
                      ),
                    ),
                  };
                  void saveSession(currentSessionId, currentSessionTitle, [...newMessages, updated]);
                  return updated;
                });
                toolCallSnapshots.push(
                  ...buildTaskSnapshotEvents(
                    { approvalRequests: [approval] },
                    { approvalRequests: previousApprovals, text: aiText },
                  ),
                );
              }
            } else if (toolCallName === 'select_publish_platforms' && appContext?.onSelectPlatforms) {
              const currentSelected = getAppSnapshot().selectedPlatforms || [];
              appContext.onSelectPlatforms(Array.from(new Set([...currentSelected, ...(args.platformIds || [])])));
              actionResultMsg = `已为您勾选平台：${(args.platformIds || []).join(', ')}`;
            } else if (toolCallName === 'toggle_auto_publish' && appContext?.onToggleAutoPublish) {
              appContext.onToggleAutoPublish(args.enable);
              actionResultMsg = args.enable ? '已为您开启自动发布功能。' : '已为您关闭自动发布功能。';
            } else if (toolCallName === 'trigger_sync' && appContext?.onTriggerSync) {
              if (!getAppSnapshot().content.trim()) {
                actionResultMsg = '当前内容为空，无法开始同步。请先输入内容或打开一个文件。';
              } else if (getAppSnapshot().selectedPlatforms.length === 0) {
                actionResultMsg = '您还没有选择任何发布平台。请先勾选目标平台。';
              } else {
                appContext.onTriggerSync();
                actionResultMsg = '已为您触发一键同步分发！正在处理中...';
              }
            }

            if (actionResultMsg) {
              latestToolOutput = actionResultMsg;
              updateFallbackToolStep((step) => ({
                ...step,
                output: actionResultMsg,
                status: toolCallApprovals.length > 0 ? 'waiting_approval' : 'complete',
              }));
              updateLastAssistantMessage((message) => ({
                ...message,
                text: aiText,
                toolSteps: toolCallSteps || message.toolSteps,
                taskSnapshots: appendTaskSnapshots(
                  message.taskSnapshots,
                  buildTaskSnapshotEvents(
                    {
                      toolSteps: toolCallSteps || message.toolSteps,
                      approvalRequests: toolCallApprovals.length > 0 ? toolCallApprovals : undefined,
                      text: aiText,
                    },
                    {
                      toolSteps: message.toolSteps,
                      approvalRequests: message.approvalRequests,
                      text: message.text,
                    },
                  ),
                ),
              }));
            }
          } catch (toolError) {
            console.error('Tool execution failed', toolError);
          }
        }

        let newTitle = currentSessionTitle;
        const isFirstRound = newMessages.filter((message) => message.role === 'user').length === 1;
        if (isFirstRound) {
          const generatedTitle = await generateTitle(userText, aiText || latestToolOutput || '本地任务处理');
          if (generatedTitle) {
            newTitle = generatedTitle;
            setCurrentSessionTitle(newTitle);
          }
        }

        const finalMessages: ChatMessage[] = [
          ...newMessages,
          {
            role: 'ai',
            text: aiText,
            reasoning: aiReasoning,
            todos: toolCallTodos,
            toolSteps: toolCallSteps,
            approvalRequests: toolCallApprovals.length > 0 ? toolCallApprovals : undefined,
            taskSnapshots: toolCallSnapshots,
            usage,
            cost: usage ? calculateCost(usage.prompt_tokens, usage.completion_tokens) : undefined,
            thinkingDuration,
          },
        ];

        messagesRef.current = finalMessages;
        setMessages(finalMessages);
        await saveSession(currentSessionId, newTitle, finalMessages);
      } catch (error) {
        closeThinkingStage();
        console.error('Chat API Error:', error);
        updateLastAssistantMessage((message) => ({
          ...message,
          thinkingStartTime: undefined,
          thinkingDuration: message.thinkingDuration ?? thinkingDuration,
          isThinking: false,
          text: buildApiErrorMessage(error),
        }));
      } finally {
        setIsStreaming(false);
        setIsLoading(false);
        abortControllerRef.current = null;
        requestSignalRef.current = null;
      }
    },
    [
      appContext,
      buildAgentContinuation,
      buildAgentPlan,
      createApprovalRequest,
      createTaskRecord,
      currentSessionId,
      currentSessionTitle,
      executeTool,
      generateTitle,
      getAppSnapshot,
      isLoading,
      persistTask,
      saveSession,
      updateLastAssistantMessage,
    ],
  );

  const stopGeneration = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    requestSignalRef.current = null;
    setIsStreaming(false);
    setIsLoading(false);
  }, []);

  const retryMessage = useCallback(
    async (messageIndex: number) => {
      const targetIndex =
        messages[messageIndex]?.role === 'user'
          ? messageIndex
          : (() => {
              for (let idx = messageIndex - 1; idx >= 0; idx -= 1) {
                if (messages[idx]?.role === 'user') return idx;
              }
              return -1;
            })();

      if (targetIndex < 0) return;
      const userMessage = messages[targetIndex];
      if (!userMessage || userMessage.role !== 'user') return;

      const preservedMessages = messages.slice(0, targetIndex);
      messagesRef.current = preservedMessages;
      setMessages(preservedMessages);
      await saveSession(currentSessionId, currentSessionTitle, preservedMessages);
      await sendMessage(userMessage.text);
    },
    [currentSessionId, currentSessionTitle, messages, saveSession, sendMessage],
  );

  const copyMessage = useCallback((content: string, messageId: number) => {
    void navigator.clipboard.writeText(content).then(() => {
      setCopiedId(messageId);
      setTimeout(() => setCopiedId(null), 2000);
    });
  }, []);

  const applyMessage = useCallback(
    (content: string, messageId: number) => {
      appContext?.onApplyContent?.(content);
      setAppliedId(messageId);
      setTimeout(() => setAppliedId(null), 2000);
    },
    [appContext],
  );

  const resolveApproval = useCallback(
    async (messageIndex: number, approval: AgentApprovalRequest, status: 'accepted' | 'rejected') => {
      const message = messages[messageIndex];
      if (!message?.approvalRequests?.length) return;

      const resolvedToolStatus: 'complete' | 'error' = status === 'accepted' ? 'complete' : 'error';
      const resolvedTodoStatus: 'completed' | 'failed' = status === 'accepted' ? 'completed' : 'failed';

      const nextApprovals = message.approvalRequests.map((entry) =>
        entry.id === approval.id ? { ...entry, status, updatedAt: Date.now() } : entry,
      );
      const nextToolSteps = message.toolSteps?.map((step) =>
        step.status === 'waiting_approval' ? { ...step, status: resolvedToolStatus } : step,
      );
      const nextTodos = message.todos?.map((todo) =>
        todo.status === 'waiting_approval' ? { ...todo, status: resolvedTodoStatus } : todo,
      );

      const nextMessage: ChatMessage = {
        ...message,
        approvalRequests: nextApprovals,
        toolSteps: nextToolSteps,
        todos: nextTodos,
        taskSnapshots: appendTaskSnapshots(
          message.taskSnapshots,
          buildTaskSnapshotEvents(
            {
              todos: nextTodos,
              toolSteps: nextToolSteps,
              approvalRequests: nextApprovals,
            },
            {
              todos: message.todos,
              toolSteps: message.toolSteps,
              approvalRequests: message.approvalRequests,
            },
          ),
        ),
      };

      const nextMessages = [...messages];
      nextMessages[messageIndex] = nextMessage;

      if (status === 'accepted') {
        if (approval.payload.title?.trim()) appContext?.onApplyTitle?.(approval.payload.title);
        if (approval.payload.content?.trim()) appContext?.onApplyContent?.(approval.payload.content);
      }

      setMessages(nextMessages);
      messagesRef.current = nextMessages;
      await saveSession(currentSessionId, currentSessionTitle, nextMessages);
      await agentDB.approvals.put({ ...approval, status, updatedAt: Date.now() });
      appContext?.onClearStagedContentReview?.(approval.id);
      if (approval.taskId) {
        await updateTaskStatus(approval.taskId, status === 'accepted' ? 'completed' : 'cancelled');
      }
    },
    [appContext, currentSessionId, currentSessionTitle, messages, saveSession, updateTaskStatus],
  );

  const createNewSession = useCallback(() => {
    const nextId = generateUUID();
    const nextMessages: ChatMessage[] = [{ role: 'ai', text: '你好，我是你的内容灵感助手。有什么我可以帮忙的吗？' }];
    setCurrentSessionId(nextId);
    setCurrentSessionTitle('新对话');
    setMessages(nextMessages);
    messagesRef.current = nextMessages;
    setIsHistoryOpen(false);
  }, []);

  const switchSession = useCallback((session: ChatSession) => {
    setCurrentSessionId(session.id);
    setCurrentSessionTitle(session.title);
    setMessages(session.messages);
    messagesRef.current = session.messages;
    setIsHistoryOpen(false);
  }, []);

  const deleteSession = useCallback(
    async (sessionId: string) => {
      await chatDB.sessions.delete(sessionId);
      await loadHistory();
      if (currentSessionId === sessionId) {
        createNewSession();
      }
    },
    [createNewSession, currentSessionId, loadHistory],
  );

  const openChat = useCallback(() => setIsChatOpen(true), []);
  const closeChat = useCallback(() => {
    setIsChatOpen(false);
    setIsHistoryOpen(false);
  }, []);
  const toggleHistory = useCallback(() => setIsHistoryOpen((prev) => !prev), []);
  const updateSelectedModelMode = useCallback((mode: 'chat' | 'reasoner') => {
    setSelectedModelMode(mode);
  }, []);

  const renderMarkdown = useCallback((content: string) => {
    const html = marked.parse(content, { async: false }) as string;
    return { __html: DOMPurify.sanitize(html) };
  }, []);

  return {
    state: {
      messages,
      isStreaming,
      isLoading,
      currentSessionId,
      currentSessionTitle,
      historySessions,
      isChatOpen,
      isHistoryOpen,
      selectedModelMode,
      copiedId,
      appliedId,
    } satisfies AIWorkspaceState,
    actions: {
      sendMessage,
      stopGeneration,
      retryMessage,
      copyMessage,
      applyMessage,
      createNewSession,
      switchSession,
      deleteSession,
      loadHistory,
      resolveApproval,
      executeTool,
      openChat,
      closeChat,
      toggleHistory,
      setSelectedModelMode: updateSelectedModelMode,
    } satisfies AIWorkspaceActions,
    renderMarkdown,
  };
}
