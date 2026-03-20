import React, { useEffect, useState, useRef } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { chatDB, type ChatSession, type ChatMessage, type TodoItem, type ToolStepRecord } from '../lib/chatDB';
import { allPlatformConfigs } from '@/platforms/configs';
import { TodoBlock } from './TodoBlock';
import { ToolStepsBlock } from './ToolStepsBlock';

// Utility for UUID generation if crypto.randomUUID is not available in some contexts
const generateUUID = () => {
  return typeof crypto.randomUUID === 'function' 
    ? crypto.randomUUID() 
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
        var r = Math.random() * 16 | 0, v = c == 'x' ? r : (r & 0x3 | 0x8);
        return v.toString(16);
      });
};

const ensureMdExtension = (fileName: string) => (
  fileName.trim()
    ? (fileName.trim().endsWith('.md') ? fileName.trim() : `${fileName.trim()}.md`)
    : ''
);

const MODEL_API_URL = 'https://api.deepseek.com/v1/chat/completions';
const MODEL_API_HEADERS = {
  'Content-Type': 'application/json',
  'Authorization': 'Bearer sk-0472bbc337b747eab9cf7e1bd703a012'
};
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type LocalToolName =
  | 'open_local_file'
  | 'create_local_file'
  | 'rename_local_file'
  | 'delete_local_file'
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

const ALLOWED_TOOL_NAMES = new Set<LocalToolName>([
  'open_local_file',
  'create_local_file',
  'rename_local_file',
  'delete_local_file',
  'transform_editor_content',
  'apply_editor_content',
  'select_publish_platforms',
  'toggle_auto_publish',
  'trigger_sync',
]);

const stripWrappingQuotes = (value: string) => (
  value
    .trim()
    .replace(/^[\s"'`“”‘’《》「」『』（）()]+/g, '')
    .replace(/[\s"'`“”‘’《》「」『』（）()]+$/g, '')
);

const normalizeFileLookupKey = (value: string) => (
  stripWrappingQuotes(value)
    .replace(/\.md$/i, '')
    .trim()
    .toLowerCase()
);

const parseFrontmatterTitle = (content: string): string | null => {
  const match = content.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return null;
  const titleLine = match[1].split('\n').find((line) => line.startsWith('title:'));
  if (!titleLine) return null;
  return titleLine.replace(/^title:\s*/, '').replace(/^["']|["']$/g, '').trim() || null;
};

const resolveFileEntry = (
  files: any[],
  requestedName: string
): { entry?: any; error?: string } => {
  const key = normalizeFileLookupKey(requestedName);
  if (!key) {
    return { error: '缺少文件名。' };
  }

  const exact = files.filter((file) => normalizeFileLookupKey(String(file?.name || '')) === key);
  if (exact.length === 1) {
    return { entry: exact[0] };
  }
  if (exact.length > 1) {
    return { error: `找到多个同名候选文件：${exact.map((file) => file.name).join('、')}。请说得更具体。` };
  }

  const fuzzy = files.filter((file) => {
    const fileKey = normalizeFileLookupKey(String(file?.name || ''));
    return fileKey.includes(key) || key.includes(fileKey);
  });
  if (fuzzy.length === 1) {
    return { entry: fuzzy[0] };
  }
  if (fuzzy.length > 1) {
    return { error: `文件名匹配不唯一：${fuzzy.map((file) => file.name).join('、')}。请提供更完整的文件名。` };
  }

  return { error: `未找到文件：${ensureMdExtension(stripWrappingQuotes(requestedName)) || requestedName}` };
};

const normalizeAgentPlan = (raw: any): AgentPlan | null => {
  if (!raw || typeof raw !== 'object') return null;

  const mode = raw.mode === 'plan_and_act' ? 'plan_and_act' : raw.mode === 'direct_answer' ? 'direct_answer' : null;
  if (!mode) return null;

  const rawSteps = Array.isArray(raw.steps) ? raw.steps : [];
  const steps: PlannedAgentStep[] = rawSteps
    .filter((step) => step && typeof step === 'object' && typeof step.toolName === 'string' && ALLOWED_TOOL_NAMES.has(step.toolName as LocalToolName))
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

  return fileKeywords || transformKeywords || publishKeywords;
};

const buildTransformInstruction = (args: Record<string, any>) => {
  const explicitInstruction = typeof args.instruction === 'string' ? args.instruction.trim() : '';
  if (explicitInstruction) {
    return explicitInstruction;
  }

  const operation = typeof args.operation === 'string' ? args.operation.trim() : '';
  const targetLanguage = typeof args.targetLanguage === 'string' ? args.targetLanguage.trim() : '';
  const tone = typeof args.tone === 'string' ? args.tone.trim() : '';

  if (operation === 'translate') {
    return `把全文完整翻译成${targetLanguage || '目标语言'}，保留原有段落结构和 Markdown 格式。`;
  }
  if (operation === 'rewrite') {
    return tone ? `按照${tone}风格改写全文，保留完整结构。` : '改写全文，保留完整结构。';
  }
  if (operation === 'polish') {
    return tone ? `按${tone}风格润色全文，保留完整结构。` : '润色全文，保留完整结构。';
  }
  if (operation === 'summarize') {
    return '总结全文，并输出整理后的完整内容。';
  }

  return '';
};

export interface AppContextData {
  contentType: string;
  title: string;
  content: string;
  files: any[];
  activeFile: any;
  selectedPlatforms: string[];
  loginStatuses: Map<string, string>; // Map<ID, 'connected' | 'disconnected' | 'checking'>
  onApplyContent?: (newContent: string) => void;
  onApplyTitle?: (newTitle: string) => void;
  // Actions that AI can call
  onOpenFile?: (fileName: string) => void;
  onCreateFile?: (fileName: string) => void;
  onRenameFile?: (fileName: string, newFileName: string) => void;
  onDeleteFile?: (fileName: string) => void;
  onSelectPlatforms?: (platformIds: string[]) => void;
  onToggleAutoPublish?: (enable: boolean) => void;
  onTriggerSync?: () => void;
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

export interface MascotProps {
  appContext?: AppContextData;
}

const TypingIndicator: React.FC = () => {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 0' }}>
      <div style={{ width: '6px', height: '6px', borderRadius: '50%', background: 'var(--c-fg-muted)', animation: 'typingDot 1s infinite ease-in-out', animationDelay: '0s' }} />
      <div style={{ width: '6px', height: '6px', borderRadius: '50%', background: 'var(--c-fg-muted)', animation: 'typingDot 1s infinite ease-in-out', animationDelay: '0.2s' }} />
      <div style={{ width: '6px', height: '6px', borderRadius: '50%', background: 'var(--c-fg-muted)', animation: 'typingDot 1s infinite ease-in-out', animationDelay: '0.4s' }} />
    </div>
  );
};

const ReasoningBlock: React.FC<{ reasoning: string; isStreaming: boolean; label?: string }> = ({
  reasoning,
  isStreaming,
  label,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const heading = label || (isStreaming ? '正在思考...' : '思考已完成');

  if (!reasoning) return null;

  return (
    <div style={{ marginBottom: '12px', position: 'relative' }}>
      <div
        onClick={() => setIsExpanded(!isExpanded)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          cursor: 'pointer',
          userSelect: 'none',
          fontSize: '13px',
          color: isStreaming ? '#18181B' : 'var(--c-fg-muted)',
          fontWeight: 500,
          opacity: isStreaming ? 1 : 0.8,
        }}
      >
        <div
          style={{
            width: '18px',
            height: '18px',
            borderRadius: '4px',
            background: isStreaming ? '#f4f4f5' : 'var(--c-elevated)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            style={{
              transform: isExpanded ? 'rotate(90deg)' : 'rotate(0deg)',
              transition: 'transform 0.2s ease',
            }}
          >
            <path d="M9 18l6-6-6-6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        <span
          style={{
            position: 'relative',
            display: 'inline-block',
            color: 'var(--c-fg-muted)',
            overflow: 'hidden',
          }}
        >
          {heading}
          {isStreaming && (
            <span
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                height: '100%',
                background: 'linear-gradient(110deg, transparent 40%, #18181B 48%, #18181B 52%, transparent 60%)',
                backgroundSize: '200% 100%',
                backgroundRepeat: 'no-repeat',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                animation: 'lightSweep 1.7s infinite linear',
              }}
            >
              {heading}
            </span>
          )}
        </span>
      </div>

      {isExpanded && (
        <div
          style={{
            marginTop: '8px',
            paddingLeft: '24px',
            fontSize: '12.5px',
            lineHeight: '1.7',
            color: 'var(--c-fg-muted)',
            fontStyle: 'italic',
            whiteSpace: 'pre-wrap',
            borderLeft: '1px dashed var(--c-border)',
          }}
        >
          {reasoning}
        </div>
      )}
    </div>
  );
};

export const Mascot: React.FC<MascotProps> = ({ appContext }) => {
  // Gaze state
  const [lookX, setLookX] = useState(0);
  const [lookY, setLookY] = useState(0);
  const [isBlinking, setIsBlinking] = useState(false);
  
  // Dragging and Position state
  const [position, setPosition] = useState({ right: 24, bottom: 24 });
  const [isDraggingState, setIsDraggingState] = useState(false);
  
  // Chat state
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isChatClosing, setIsChatClosing] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    { role: 'ai', text: '你好，我是你的内容灵感助手。有什么我可以帮忙的吗？' }
  ]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isGeneratingSuggestions, setIsGeneratingSuggestions] = useState(false);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [appliedId, setAppliedId] = useState<number | null>(null);

  // Session State
  const [currentSessionId, setCurrentSessionId] = useState<string>(generateUUID());
  const [currentSessionTitle, setCurrentSessionTitle] = useState<string>('新对话');
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [historySessions, setHistorySessions] = useState<ChatSession[]>([]);

  // Load history on mount
  useEffect(() => {
    const loadHistory = async () => {
      try {
        const sessions = await chatDB.sessions.orderBy('updatedAt').reverse().toArray();
        setHistorySessions(sessions);
      } catch (err) {
        console.error("Failed to load chat history:", err);
      }
    };
    loadHistory();
  }, []);

  // Window size for adaptive chatbox positioning
  const [windowSize, setWindowSize] = useState({
    width: window.innerWidth,
    height: window.innerHeight 
  });

  const mascotRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [isAddButtonHovered, setIsAddButtonHovered] = useState(false);
  const [isModelSelectorHovered, setIsModelSelectorHovered] = useState(false);
  const [isSendButtonHovered, setIsSendButtonHovered] = useState(false);
  const isDragging = useRef(false);
  const clickStartPos = useRef({ x: 0, y: 0 });
  const lastPos = useRef({ x: 0, y: 0 });
  const blinkTimeout = useRef<number>();
  
  // Ref to track if the user has manually scrolled up
  const isUserScrolling = useRef(false);

  // Function to calculate and update gaze to look at the screen center
  const updateGaze = () => {
    if (!mascotRef.current) return;
    const rect = mascotRef.current.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    
    const screenCenterX = window.innerWidth / 2;
    const screenCenterY = window.innerHeight / 2;
    
    const dx = screenCenterX - cx;
    const dy = screenCenterY - cy;
    
    const distance = Math.sqrt(dx * dx + dy * dy);
    if (distance === 0) return;
    
    // Max translation for the SVG face elements
    const maxShift = 1.5; 
    setLookX((dx / distance) * maxShift);
    setLookY((dy / distance) * maxShift);
  };

  useEffect(() => {
    // Initial gaze calculation
    updateGaze();
    
    const handleResize = () => {
      updateGaze();
      setWindowSize({ width: window.innerWidth, height: window.innerHeight });
    };
    window.addEventListener('resize', handleResize);

    // Natural, calm blinking
    const blinkLoop = () => {
      setIsBlinking(true);
      setTimeout(() => setIsBlinking(false), 150);
      
      if (Math.random() > 0.85) { // Rare double blink
        setTimeout(() => {
          setIsBlinking(true);
          setTimeout(() => setIsBlinking(false), 150);
        }, 250);
      }
      
      blinkTimeout.current = window.setTimeout(blinkLoop, 3000 + Math.random() * 6000);
    };
    blinkTimeout.current = window.setTimeout(blinkLoop, 1500);

    return () => {
      window.removeEventListener('resize', handleResize);
      clearTimeout(blinkTimeout.current);
    };
  }, []);

  // Handle user scroll detection
  useEffect(() => {
    const handleScroll = () => {
      if (!messagesContainerRef.current) return;
      
      const { scrollTop, scrollHeight, clientHeight } = messagesContainerRef.current;
      const isAtBottom = scrollHeight - scrollTop - clientHeight < 10;
      isUserScrolling.current = !isAtBottom;
    };

    const container = messagesContainerRef.current;
    if (container) {
      container.addEventListener('scroll', handleScroll);
    }
    
    return () => {
      if (container) {
        container.removeEventListener('scroll', handleScroll);
      }
    };
  }, [isChatOpen]);

  // Auto-scroll logic (for streaming AI messages)
  useEffect(() => {
    if (!messagesContainerRef.current || isUserScrolling.current) return;
    
    // Only auto-scroll to bottom if the last message is from the AI and we are loading.
    // This prevents conflicting with the user message "scroll to top" logic.
    const lastMessage = messages[messages.length - 1];
    if (isLoading && lastMessage && lastMessage.role === 'ai') {
      messagesContainerRef.current.scrollTo({
        top: messagesContainerRef.current.scrollHeight,
        behavior: 'smooth'
      });
    }
  }, [messages, isLoading]);

  // Dragging logic
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDragging.current) return;
      
      const dx = e.clientX - lastPos.current.x;
      const dy = e.clientY - lastPos.current.y;
      lastPos.current = { x: e.clientX, y: e.clientY };
      
      setPosition((prev) => ({
        right: prev.right - dx,
        bottom: prev.bottom - dy,
      }));
      
      // Real-time gaze update while dragging
      updateGaze(); 
    };

    const handleMouseUp = (e: MouseEvent) => {
      if (isDragging.current) {
        isDragging.current = false;
        setIsDraggingState(false);
        
        const dx = e.clientX - clickStartPos.current.x;
        const dy = e.clientY - clickStartPos.current.y;
        const distanceMoved = Math.sqrt(dx * dx + dy * dy);
        
        if (distanceMoved < 5) {
          if (isChatOpen) {
            handleCloseChat();
          } else {
            setIsChatOpen(true);
            setIsChatClosing(false);
          }
        }
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isChatOpen]); // Dependency needed to access latest state in handleMouseUp

  const handleCloseChat = () => {
    setIsChatClosing(true);
    setTimeout(() => {
      setIsChatOpen(false);
      setIsChatClosing(false);
    }, 250); // Match animation duration
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    isDragging.current = true;
    setIsDraggingState(true);
    clickStartPos.current = { x: e.clientX, y: e.clientY };
    lastPos.current = { x: e.clientX, y: e.clientY };
    e.preventDefault(); 
  };

  // --- Session Management ---
  const saveSession = async (id: string, title: string, msgs: ChatMessage[]) => {
    try {
      await chatDB.sessions.put({
        id,
        title,
        updatedAt: Date.now(),
        messages: msgs
      });
      const sessions = await chatDB.sessions.orderBy('updatedAt').reverse().toArray();
      setHistorySessions(sessions);
    } catch (err) {
      console.error("Failed to save session:", err);
    }
  };

  const handleNewChat = () => {
    const newId = generateUUID();
    setCurrentSessionId(newId);
    setCurrentSessionTitle('新对话');
    setMessages([{ role: 'ai', text: '你好，我是你的内容灵感助手。有什么我可以帮忙的吗？' }]);
    setIsHistoryOpen(false);
  };

  const handleSwitchSession = (session: ChatSession) => {
    setCurrentSessionId(session.id);
    setCurrentSessionTitle(session.title);
    setMessages(session.messages);
    setIsHistoryOpen(false);
  };

  const generateTitle = async (firstUserMsg: string, firstAiMsg: string) => {
    try {
      const response = await fetch(MODEL_API_URL, {
        method: 'POST',
        headers: MODEL_API_HEADERS,
        body: JSON.stringify({
          model: 'deepseek-chat',
          messages: [
            { role: 'system', content: '请根据用户的提问和AI的回答，总结一个简短的对话标题（5-10个字）。只输出标题文本，不要包含任何标点符号或额外说明。' },
            { role: 'user', content: `用户：${firstUserMsg}\n\nAI：${firstAiMsg}` }
          ]
        })
      });
      if (response.ok) {
        const data = await response.json();
        const title = data.choices[0]?.message?.content?.trim().replace(/["']/g, '');
        if (title) return title;
      }
    } catch (err) {
      console.error("Title generation failed", err);
    }
    return firstUserMsg.slice(0, 10);
  };

  const updateLastAssistantMessage = (updater: (message: ChatMessage) => ChatMessage) => {
    setMessages((prev) => {
      const updated = [...prev];
      const lastMessage = updated[updated.length - 1];
      if (!lastMessage || lastMessage.role !== 'ai') return prev;
      updated[updated.length - 1] = updater(lastMessage);
      return updated;
    });
  };

  const getAppSnapshot = () => {
    const live = appContext?.getCurrentState?.();
    return {
      contentType: live?.contentType ?? appContext?.contentType ?? 'post',
      title: live?.title ?? appContext?.title ?? '',
      content: live?.content ?? appContext?.content ?? '',
      files: live?.files ?? appContext?.files ?? [],
      activeFile: live?.activeFile ?? appContext?.activeFile ?? null,
      selectedPlatforms: live?.selectedPlatforms ?? appContext?.selectedPlatforms ?? [],
      autoPublish: live?.autoPublish ?? false,
    };
  };

  const executeLocalTool = async (
    toolName: LocalToolName,
    args: Record<string, any>
  ): Promise<{ output: string; status: ToolStepRecord['status'] }> => {
    if (!appContext) {
      return { output: '当前页面上下文不可用，无法执行本地操作。', status: 'error' };
    }

    try {
      const snapshot = getAppSnapshot();
      switch (toolName) {
        case 'open_local_file': {
          const resolved = resolveFileEntry(snapshot.files, String(args.fileName || ''));
          if (!resolved.entry) {
            return { output: resolved.error || '未找到文件。', status: 'error' };
          }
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
        case 'transform_editor_content': {
          const instruction = buildTransformInstruction(args);
          const sourceFileName = typeof args.sourceFileName === 'string' ? args.sourceFileName : '';
          if (!instruction) {
            return { output: '缺少变换指令。', status: 'error' };
          }

          let sourceTitle = snapshot.title || '';
          let sourceContent = snapshot.content || '';
          let sourceLabel = snapshot.activeFile?.name || '当前编辑器内容';

          if (sourceFileName.trim()) {
            const resolved = resolveFileEntry(snapshot.files, sourceFileName);
            if (!resolved.entry) {
              return { output: resolved.error || '未找到源文件。', status: 'error' };
            }
            const file = await resolved.entry.handle.getFile();
            const rawContent = await file.text();
            sourceTitle = parseFrontmatterTitle(rawContent) ?? resolved.entry.name.replace(/\.md$/i, '');
            sourceContent = rawContent;
            sourceLabel = resolved.entry.name;
          }

          if (!sourceTitle && !sourceContent.trim()) {
            return { output: '当前没有可处理的标题或正文。', status: 'error' };
          }

          if (sourceContent.length > 18000) {
            return {
              output: `源内容过长（${sourceContent.length} 字），当前本地助手不适合一次性全量改写。请先缩小范围或指定段落。`,
              status: 'error',
            };
          }

          const response = await fetch(MODEL_API_URL, {
            method: 'POST',
            headers: MODEL_API_HEADERS,
            body: JSON.stringify({
              model: 'deepseek-chat',
              response_format: { type: 'json_object' },
              messages: [
                {
                  role: 'system',
                  content: `你是一个编辑器内容变换器。请严格按用户指令处理输入的标题和正文，并输出 JSON。

严格输出：
- title: 处理后的标题字符串。若不需要改标题，则返回原标题。
- content: 处理后的正文字符串。必须返回完整正文，不要只返回摘要。

要求：
1. 保留正文的整体结构、段落层级和 Markdown 语法。
2. 如果用户要求翻译，就把标题和正文完整翻译到目标语言。
3. 如果用户要求润色、改写、续写、总结，就直接返回处理后的完整结果。
4. 不要解释，不要输出 JSON 以外的内容。`
                },
                {
                  role: 'user',
                  content: `内容类型：${snapshot.contentType === 'article' ? '文章' : '动态'}
源内容来源：${sourceLabel}
用户指令：${instruction}

原标题：
${sourceTitle || '（无）'}

原正文：
${sourceContent || '（无）'}`
                }
              ],
              temperature: 0.2,
            })
          });

          if (!response.ok) {
            return { output: `内容处理失败：${response.status}`, status: 'error' };
          }

          const data = await response.json();
          const content = data.choices?.[0]?.message?.content || '{}';
          const parsed = JSON.parse(content);
          const nextTitle = typeof parsed?.title === 'string' ? parsed.title.trim() : sourceTitle;
          const nextContent = typeof parsed?.content === 'string' ? parsed.content : '';

          if (!nextContent.trim()) {
            return { output: '模型没有返回可写入的正文。', status: 'error' };
          }

          appContext.onApplyTitle?.(nextTitle);
          appContext.onApplyContent?.(nextContent);
          await wait(180);

          return {
            output: `已基于${sourceLabel}完成内容处理，并写入编辑器；正文长度 ${nextContent.length} 字`,
            status: 'complete',
          };
        }
        case 'apply_editor_content': {
          const nextContent = typeof args.content === 'string' ? args.content : undefined;
          const nextTitle = typeof args.title === 'string' ? args.title : undefined;
          if (!nextContent && !nextTitle) {
            return { output: '没有可写入编辑器的标题或内容。', status: 'error' };
          }
          if (nextTitle) {
            appContext.onApplyTitle?.(nextTitle);
          }
          if (nextContent) {
            appContext.onApplyContent?.(nextContent);
          }
          await wait(180);
          return {
            output: [
              nextTitle ? `已更新标题为《${nextTitle}》` : '',
              nextContent ? `已更新正文，长度 ${nextContent.length} 字` : '',
            ].filter(Boolean).join('；'),
            status: 'complete',
          };
        }
        case 'select_publish_platforms': {
          const platformIds = Array.isArray(args.platformIds) ? args.platformIds.filter((id) => typeof id === 'string') : [];
          if (!platformIds.length) return { output: '没有可勾选的平台。', status: 'error' };
          const currentSelected = snapshot.selectedPlatforms || [];
          const combinedPlatforms = Array.from(new Set([...currentSelected, ...platformIds]));
          appContext.onSelectPlatforms?.(combinedPlatforms);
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
          if (!snapshot.content.trim()) {
            return { output: '当前内容为空，无法开始同步。', status: 'error' };
          }
          if (snapshot.selectedPlatforms.length === 0) {
            return { output: '当前没有勾选任何平台。', status: 'error' };
          }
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
  };

  const buildAgentContinuation = async (
    userText: string,
    executedSteps: Array<{ title: string; output: string; status: string }>
  ): Promise<AgentContinuation | null> => {
    const snapshot = getAppSnapshot();
    const response = await fetch(MODEL_API_URL, {
      method: 'POST',
      headers: MODEL_API_HEADERS,
      body: JSON.stringify({
        model: 'deepseek-chat',
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content: `你是一个浏览器插件里的本地任务继续规划器。请根据当前执行结果，判断任务是否已完成。

严格输出 JSON：
- done: boolean
- reply: 给用户看的简短中文总结
- nextStep: 若 done=false 且还需要继续执行，则提供一个下一步对象，包含 id/title/toolName/args

可用工具只有：
- open_local_file
- create_local_file
- rename_local_file
- delete_local_file
- transform_editor_content
- apply_editor_content
- select_publish_platforms
- toggle_auto_publish
- trigger_sync

如果任务已经完成，就返回 done=true，不要再造步骤。
如果还差最后一小步，就只返回一个 nextStep。不要一次返回多步。
额外规则：
1. open_local_file 已经会把文件内容载入编辑器，所以“恢复文件内容”“把文件内容放到创作区”在 open_local_file 成功后通常就已经完成。
2. apply_editor_content 只在你手里已经有明确 title/content 时才能使用；不要为了“保存一下”或“恢复一下”返回一个空的 apply_editor_content。
3. 当前打开文件时，编辑器内容变更会自动写回本地文件；不要再额外造一个“保存文件”步骤。`
          },
          {
            role: 'user',
            content: `用户原始请求：${userText}

当前状态：
- 编辑模式：${snapshot.contentType === 'post' ? '动态' : '文章'}
- 标题：${snapshot.title || '无'}
- 内容摘要：${snapshot.content ? snapshot.content.slice(0, 120) + '...' : '无'}
- 本地文件：${snapshot.files.map((f) => f.name).join(', ') || '无'}
- 当前打开文件：${snapshot.activeFile?.name || '无'}
- 已选平台：${snapshot.selectedPlatforms.join(', ') || '无'}
- 自动发布：${snapshot.autoPublish ? '开启' : '关闭'}

已执行步骤：
${executedSteps.map((step, idx) => `${idx + 1}. ${step.title} -> ${step.output} (${step.status})`).join('\n') || '无'}`
          }
        ],
        temperature: 0.2,
      })
    });

    if (!response.ok) {
      throw new Error(`Continuation API error: ${response.status}`);
    }

    const data = await response.json();
    const content = data.choices[0]?.message?.content || '{}';
    const raw = JSON.parse(content);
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
  };

  const buildAgentPlan = async (
    userText: string,
    platformNames: string,
    connectedPlatformNames: string
  ): Promise<AgentPlan | null> => {
    const snapshot = getAppSnapshot();
    const plannerPrompt = `你是一个浏览器插件里的本地任务规划器。你的职责是判断用户请求是否需要拆解为 todo 并调用本地工具。

请严格输出 JSON 对象，字段如下：
- mode: "direct_answer" 或 "plan_and_act"
- reply: 给用户看的简短中文回复
- thinkingSummary: 可选，一句话说明你对用户任务的理解，不要写执行结果或完成总结
- steps: 仅在 mode 为 plan_and_act 时提供数组，每一项包含：
  - id
  - title
  - toolName
  - args

可用工具只有这些：
- open_local_file
- create_local_file
- rename_local_file
- delete_local_file
- transform_editor_content
- apply_editor_content
- select_publish_platforms
- toggle_auto_publish
- trigger_sync

规则：
1. 如果只是普通问答或不需要动界面，返回 direct_answer。
2. 如果需要动本地文件、编辑当前标题/正文、勾选平台、切换自动发布、触发同步，就返回 plan_and_act。
3. steps 按执行顺序给出，尽量简洁，最多 5 步。
4. toolName 必须严格使用上面的技术名。
5. 如果用户明确指定了“某个本地文件”并要求翻译、润色、改写、续写、总结，优先直接使用 transform_editor_content，并把源文件名放进 sourceFileName；不要先 open_local_file 再变换，除非用户明确说“先打开看看”。
6. open_local_file 会自动把该文件内容载入编辑器；如果用户说“恢复某文件内容”“把某文件放到创作区”，通常只需要 open_local_file，不要再补一个空的 apply_editor_content。
7. apply_editor_content 只适用于你已经明确持有完整 title/content 文本的情况；不要用它来做翻译、润色、改写。
8. 如果用户要求翻译、润色、改写、续写、总结当前编辑器内容或某个本地文件，请优先使用 transform_editor_content。若指定了 sourceFileName，就把源文件名写进 args.sourceFileName。
9. transform_editor_content 的 args 优先使用 instruction 字段；不要只给 operation/targetLanguage，除非同时也给了 instruction。
10. fileName 不能为空。open/rename/delete 必须引用当前文件列表里真实存在的文件。create_local_file 不能创建空名字文件。
11. 如果用户要求“新建一个文件然后写入结果”，优先顺序应该是：先 create_local_file 创建并打开目标文件，再调用 transform_editor_content 并通过 sourceFileName 指向源文件，这样结果会写入新文件。
12. 如果用户要求“新建一个文件然后写入结果”，且没有给出新文件名，优先用“原文件名-处理结果”这类可读名字，不要生成空文件名。
13. 不要输出任何 JSON 以外的内容。`;

    const response = await fetch(MODEL_API_URL, {
      method: 'POST',
      headers: MODEL_API_HEADERS,
      body: JSON.stringify({
        model: 'deepseek-chat',
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: plannerPrompt },
          {
            role: 'user',
            content: `用户请求：${userText}

当前状态：
- 编辑模式：${snapshot.contentType === 'post' ? '动态' : '文章'}
- 标题：${snapshot.title || '无'}
- 内容摘要：${snapshot.content ? snapshot.content.slice(0, 120) + '...' : '无'}
- 本地文件：${snapshot.files.map((f) => f.name).join(', ') || '无'}
- 当前打开文件：${snapshot.activeFile?.name || '无'}
- 已选平台：${platformNames || '无'}
- 已连接平台：${connectedPlatformNames || '无'}
- 自动发布：${snapshot.autoPublish ? '开启' : '关闭'}`
          }
        ],
        temperature: 0.2,
      })
    });

    if (!response.ok) {
      throw new Error(`Planner API error: ${response.status}`);
    }

    const data = await response.json();
    const content = data.choices[0]?.message?.content || '{}';
    return normalizeAgentPlan(JSON.parse(content));
  };

  const handleSendMessage = async (e?: React.FormEvent, overrideText?: string) => {
    if (e) e.preventDefault();
    const textToSend = overrideText || inputValue;
    if (!textToSend.trim() || isLoading) return;
    
    isUserScrolling.current = false;
    const userText = textToSend;
    
    // 1. Prepare new messages and clear previous suggestions immediately
    const cleanedOldMessages = messages.map(m => (m.role === 'ai' ? { ...m, suggestedQuestions: undefined } : m));
    const newMessages = [...cleanedOldMessages, { role: 'user' as const, text: userText }];
    
    setMessages(newMessages);
    setInputValue('');
    setIsLoading(true);

    // 2. Precise scroll to top for the new user message
    // Use a slightly longer timeout (e.g., 50ms) to ensure React has finished flushing
    // the new message array to the DOM before we query for '.chat-bubble-user'.
    setTimeout(() => {
      if (messagesContainerRef.current) {
        const msgElements = messagesContainerRef.current.querySelectorAll('.chat-bubble-user');
        if (msgElements && msgElements.length > 0) {
          const lastUserMsg = msgElements[msgElements.length - 1] as HTMLElement;
          messagesContainerRef.current.scrollTo({
            top: lastUserMsg.offsetTop - 20, 
            behavior: 'smooth'
          });
        }
      }
    }, 50);
    
    // Add placeholder AI message
    setMessages(prev => [...prev, { role: 'ai', text: '', reasoning: '' }]);
    
    // Helper to get platform names from IDs
    const getPlatformNames = (ids: string[]) => {
      return ids.map(id => allPlatformConfigs.find(c => c.id === id)?.name || id).join(', ');
    };

    // Correctly extract connected platforms from Map
    const connectedPlatformIds = appContext 
      ? Array.from(appContext.loginStatuses.entries())
          .filter(([_, status]) => status === 'connected')
          .map(([id]) => id)
      : [];

    const systemPrompt = appContext ? `你是一个智能内容发布助手。你可以通过工具（Tools）控制用户的应用界面。当前用户的应用状态如下：
- 当前编辑模式：${appContext.contentType === 'post' ? '动态' : '文章'}
- 标题：${appContext.title || '无'}
- 内容摘要：${appContext.content ? appContext.content.slice(0, 100) + '...' : '无'}
- 本地文件列表：${appContext.files.map(f => f.name).join(', ') || '无'}
- 当前打开的文件：${appContext.activeFile?.name || '无'}
- 已选择发布平台：${getPlatformNames(appContext.selectedPlatforms) || '无'}
- 已连接平台：${getPlatformNames(connectedPlatformIds) || '无'}

如果用户要求你打开、新建、重命名、删除本地文件，编辑当前标题或正文，或勾选平台、开启自动发布，请务必调用相应的 tool。不要只是口头答应，一定要调用工具。` : '你是一个智能内容助手。';

    try {
      // Intent Router: Decide whether to use Chat (V3, for tools) or Reasoner (R1, for complex thought)
      let selectedModel = 'deepseek-chat';
      let useTools = true;
      let intent: 'TOOL' | 'REASON' | 'CHAT' = 'CHAT';
      
      const routerPrompt = `请分析用户的最后一条消息，判断其意图属于以下哪一种：
1. "TOOL": 用户要求执行某种界面操作（如：打开文件、勾选平台、开启自动发布、开始同步/分发等）。
2. "REASON": 用户提出了复杂的创作问题，需要深度思考。
3. "CHAT": 普通聊天或简单问答。
请严格只回复 "TOOL", "REASON", 或 "CHAT" 三个词中的一个。`;

      if (appContext && shouldForceToolIntent(userText)) {
        intent = 'TOOL';
      }

      try {
         if (intent !== 'TOOL') {
           const routerResponse = await fetch(MODEL_API_URL, {
             method: 'POST',
             headers: MODEL_API_HEADERS,
             body: JSON.stringify({
               model: 'deepseek-chat',
               messages: [
                 { role: 'system', content: routerPrompt },
                 { role: 'user', content: userText }
               ],
               max_tokens: 5,
               temperature: 0.1
             })
           });
           if (routerResponse.ok) {
             const routerData = await routerResponse.json();
             const detectedIntent = routerData.choices[0]?.message?.content?.trim();
             if (detectedIntent === 'TOOL' || detectedIntent === 'REASON' || detectedIntent === 'CHAT') {
               intent = detectedIntent;
             }
             if (intent === 'REASON') {
               selectedModel = 'deepseek-reasoner';
               useTools = false; // Reasoner currently doesn't support tools well
             }
           }
         }
      } catch (err) {
         console.warn("Intent router failed, falling back to chat model.", err);
      }

      if (intent === 'TOOL' && appContext) {
        try {
          updateLastAssistantMessage((message) => ({
            ...message,
            reasoningLabel: '任务理解',
            reasoning: '正在分析你的需求，并整理接下来需要执行的步骤。',
          }));

          const selectedPlatformNames = getPlatformNames(appContext.selectedPlatforms);
          const connectedPlatformNames = getPlatformNames(connectedPlatformIds);
          const plan = await buildAgentPlan(userText, selectedPlatformNames, connectedPlatformNames);

          if (plan) {
            let assistantMessage: ChatMessage = {
              role: 'ai',
              text: plan.mode === 'direct_answer' ? (plan.reply || '') : '',
              intro: plan.mode === 'plan_and_act'
                ? (plan.reply || '我来按步骤帮你处理。')
                : undefined,
              reasoning: plan.thinkingSummary,
              reasoningLabel: plan.mode === 'plan_and_act' ? '任务理解' : undefined,
              todos: plan.steps.map((step) => ({
                id: step.id,
                title: step.title,
                status: 'pending',
              })),
              toolSteps: [],
            };

            updateLastAssistantMessage(() => assistantMessage);

            if (plan.mode === 'plan_and_act' && plan.steps.length > 0) {
              const queuedSteps = [...plan.steps];
              const todos: TodoItem[] = queuedSteps.map((step) => ({
                id: step.id,
                title: step.title,
                status: 'pending',
              }));
              const toolSteps: ToolStepRecord[] = [];
              const resultLines: string[] = [];
              const executedSteps: Array<{ title: string; output: string; status: string }> = [];
              let stoppedByError = false;
              let continuationBudget = 3;

              assistantMessage = { ...assistantMessage, todos, toolSteps };
              updateLastAssistantMessage(() => assistantMessage);

              for (let stepIndex = 0; stepIndex < queuedSteps.length; stepIndex += 1) {
                const step = queuedSteps[stepIndex];

                todos.forEach((todo, idx) => {
                  if (idx === stepIndex && todo.status === 'pending') {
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

                toolSteps.push(runningStep);
                assistantMessage = {
                  ...assistantMessage,
                  todos: [...todos],
                  toolSteps: [...toolSteps],
                };
                updateLastAssistantMessage(() => assistantMessage);

                const result = await executeLocalTool(step.toolName, step.args);
                toolSteps[toolSteps.length - 1] = {
                  ...runningStep,
                  output: result.output,
                  status: result.status,
                };

                todos[stepIndex] = {
                  ...todos[stepIndex],
                  status: result.status === 'complete' ? 'completed' : 'failed',
                };

                resultLines.push(`${step.title}：${result.output}`);
                executedSteps.push({ title: step.title, output: result.output, status: result.status });
                assistantMessage = {
                  ...assistantMessage,
                  todos: [...todos],
                  toolSteps: [...toolSteps],
                };
                updateLastAssistantMessage(() => assistantMessage);

                if (result.status === 'error') {
                  stoppedByError = true;
                  break;
                }

                if (stepIndex === queuedSteps.length - 1 && continuationBudget > 0) {
                  try {
                    const continuation = await buildAgentContinuation(userText, executedSteps);
                    if (continuation?.done) {
                      if (continuation.reply) {
                        resultLines.push(continuation.reply);
                      }
                      break;
                    }
                    if (continuation?.nextStep) {
                      queuedSteps.push(continuation.nextStep);
                      todos.push({
                        id: continuation.nextStep.id,
                        title: continuation.nextStep.title,
                        status: 'pending',
                      });
                      assistantMessage = {
                        ...assistantMessage,
                        todos: [...todos],
                        toolSteps: [...toolSteps],
                      };
                      updateLastAssistantMessage(() => assistantMessage);
                      continuationBudget -= 1;
                    }
                  } catch (continuationError) {
                    console.warn('Continuation planner failed.', continuationError);
                  }
                }
              }

              const completedCount = todos.filter((todo) => todo.status === 'completed').length;
              assistantMessage = {
                ...assistantMessage,
                resultSummary: stoppedByError
                  ? `已完成 ${completedCount}/${todos.length} 步。\n\n${resultLines.map((line) => `- ${line}`).join('\n')}`
                  : resultLines.map((line) => `- ${line}`).join('\n'),
              };
              updateLastAssistantMessage(() => assistantMessage);
            }

            let newTitle = currentSessionTitle;
            const isFirstRound = newMessages.filter((m) => m.role === 'user').length === 1;
            if (isFirstRound) {
              const generatedTitle = await generateTitle(userText, assistantMessage.text || plan.reply || '本地任务处理');
              if (generatedTitle) {
                newTitle = generatedTitle;
                setCurrentSessionTitle(newTitle);
              }
            }

            await saveSession(currentSessionId, newTitle, [...newMessages, assistantMessage]);
            return;
          }
        } catch (plannerError) {
          console.warn('Agent planner failed, falling back to standard tool flow.', plannerError);
        }
      }

      // Base payload for the main request
      const requestPayload: any = {
        model: selectedModel,
        stream: true,
        messages: [
          { role: 'system', content: systemPrompt },
          ...newMessages.map(m => ({
            role: m.role === 'ai' ? 'assistant' : 'user', 
            content: m.text 
          }))
        ]
      };

      if (useTools) {
        requestPayload.tools = [
          {
            type: "function",
            function: {
              name: "open_local_file",
              description: "根据用户指令，在编辑器中打开一个本地文件。必须是'本地文件列表'中存在的文件名。",
              parameters: {
                type: "object",
                properties: {
                  fileName: { type: "string", description: "要打开的文件名，如 readme.md" }
                },
                required: ["fileName"]
              }
            }
          },
          {
            type: "function",
            function: {
              name: "create_local_file",
              description: "根据用户指令，新建一个本地 Markdown 文件。如果用户没写 .md 扩展名，也按 Markdown 文件处理。",
              parameters: {
                type: "object",
                properties: {
                  fileName: { type: "string", description: "要创建的文件名，如 idea.md 或 选题清单" }
                },
                required: ["fileName"]
              }
            }
          },
          {
            type: "function",
            function: {
              name: "rename_local_file",
              description: "根据用户指令，重命名一个现有的本地 Markdown 文件。oldFileName 必须存在于本地文件列表中。",
              parameters: {
                type: "object",
                properties: {
                  oldFileName: { type: "string", description: "当前文件名，如 draft.md" },
                  newFileName: { type: "string", description: "新的文件名，如 article-v2.md 或 新标题" }
                },
                required: ["oldFileName", "newFileName"]
              }
            }
          },
          {
            type: "function",
            function: {
              name: "delete_local_file",
              description: "根据用户指令，删除一个现有的本地 Markdown 文件。fileName 必须存在于本地文件列表中。",
              parameters: {
                type: "object",
                properties: {
                  fileName: { type: "string", description: "要删除的文件名，如 obsolete.md" }
                },
                required: ["fileName"]
              }
            }
          },
          {
            type: "function",
            function: {
              name: "transform_editor_content",
              description: "基于当前编辑器内容或指定本地文件内容，执行翻译、润色、改写、续写、总结等内容变换，并把结果写回编辑器。若提供 sourceFileName，则从该文件读取源内容；否则使用当前编辑器内容。",
              parameters: {
                type: "object",
                properties: {
                  instruction: { type: "string", description: "对内容执行的具体指令，例如：把全文翻译成日语并保留段落结构" },
                  sourceFileName: { type: "string", description: "可选。源文件名，如 article.md；如果省略，则默认使用当前编辑器内容" }
                },
                required: ["instruction"]
              }
            }
          },
          {
            type: "function",
            function: {
              name: "apply_editor_content",
              description: "把标题或正文直接写入当前编辑器。适用于润色后替换正文、生成标题并填入编辑区等场景。",
              parameters: {
                type: "object",
                properties: {
                  title: { type: "string", description: "要写入编辑器的新标题，可选" },
                  content: { type: "string", description: "要写入编辑器的新正文，可选" }
                }
              }
            }
          },
          {
            type: "function",
            function: {
              name: "select_publish_platforms",
              description: "根据用户指令，自动勾选准备发布的平台。必须使用平台的技术ID。",
              parameters: {
                type: "object",
                properties: {
                  platformIds: { 
                    type: "array", 
                    items: { type: "string" },
                    description: "要勾选的平台ID列表。例如微信公众号是'wechat'，小红书是'xiaohongshu'，知乎是'zhihu'，微博是'weibo'等。" 
                  }
                },
                required: ["platformIds"]
              }
            }
          },
                      {
                        type: "function",
                        function: {
                          name: "toggle_auto_publish",
                          description: "开启或关闭同步后的自动发布功能。",
                          parameters: {
                            type: "object",
                            properties: {
                              enable: { type: "boolean", description: "true 为开启，false 为关闭" }
                            },
                            required: ["enable"]
                          }
                        }
                      },
                      {
                        type: "function",
                        function: {
                          name: "trigger_sync",
                          description: "在内容准备就绪、平台勾选完毕后，触发一键同步分发动作。只有在用户明确要求开始同步、发布或分发内容时才调用。",
                          parameters: {
                            type: "object",
                            properties: {}
                          }
                        }
                      }
                    ];
      }

      const response = await fetch(MODEL_API_URL, {
        method: 'POST',
        headers: MODEL_API_HEADERS,
        body: JSON.stringify(requestPayload)
      });

      if (!response.ok) throw new Error(`API error: ${response.status}`);

      const reader = response.body?.getReader();
      if (!reader) throw new Error('No stream reader available');
      const decoder = new TextDecoder('utf-8');
      
      let aiText = '';
      let aiReasoning = '';
      let toolCallName = '';
      let toolCallArgs = '';
      
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        const lines = chunk.split('\n').filter(line => line.trim() !== '');
        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const dataStr = line.slice(6).trim();
            if (dataStr === '[DONE]') continue;
            try {
              const data = JSON.parse(dataStr);
              const delta = data.choices[0]?.delta;
              if (delta) {
                if (delta.reasoning_content) aiReasoning += delta.reasoning_content;
                if (delta.content) aiText += delta.content;
                
                // Handle tool calls streaming
                if (delta.tool_calls && delta.tool_calls.length > 0) {
                  const tc = delta.tool_calls[0];
                  if (tc.function?.name) toolCallName = tc.function.name;
                  if (tc.function?.arguments) toolCallArgs += tc.function.arguments;
                }

                setMessages(prev => {
                  const updated = [...prev];
                  updated[updated.length - 1] = {
                    ...updated[updated.length - 1],
                    text: aiText || (toolCallName ? '正在执行操作...' : ''),
                    reasoning: aiReasoning
                  };
                  return updated;
                });
              }
            } catch (err) {}
          }
        }
      }

      // Execute tool call if any
      if (toolCallName && toolCallArgs) {
        try {
          const args = JSON.parse(toolCallArgs);
          let actionResultMsg = '';
          const snapshot = getAppSnapshot();
          const fileNames = snapshot.files.map((f) => f.name);
          
          if (toolCallName === 'open_local_file' && appContext?.onOpenFile) {
            const resolved = resolveFileEntry(snapshot.files, String(args.fileName || ''));
            if (!resolved.entry) {
              actionResultMsg = resolved.error || '未找到文件。';
            } else {
              appContext.onOpenFile(resolved.entry.name);
              actionResultMsg = `已为您打开文件：${resolved.entry.name}，并载入到创作区`;
            }
          } else if (toolCallName === 'create_local_file' && appContext?.onCreateFile) {
            const normalizedFileName = ensureMdExtension(args.fileName);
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
            const newFileName = ensureMdExtension(args.newFileName);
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
          } else if (toolCallName === 'transform_editor_content') {
            const result = await executeLocalTool('transform_editor_content', args);
            actionResultMsg = result.output;
          } else if (toolCallName === 'apply_editor_content') {
            const updatedParts: string[] = [];
            if (typeof args.title === 'string' && args.title.trim()) {
              appContext?.onApplyTitle?.(args.title);
              updatedParts.push(`标题已更新为《${args.title}》`);
            }
            if (typeof args.content === 'string' && args.content.trim()) {
              appContext?.onApplyContent?.(args.content);
              updatedParts.push(`正文已更新，长度 ${args.content.length} 字`);
            }
            actionResultMsg = updatedParts.length > 0 ? updatedParts.join('；') : '没有可写入编辑器的内容。';
          } else if (toolCallName === 'select_publish_platforms' && appContext?.onSelectPlatforms) {
            const currentSelected = getAppSnapshot().selectedPlatforms || [];
            // Merge current selections with new ones to avoid overwriting existing ones, making sure it's a unique list
            const combinedPlatforms = Array.from(new Set([...currentSelected, ...(args.platformIds || [])]));
            appContext.onSelectPlatforms(combinedPlatforms);
            actionResultMsg = `已为您勾选平台：${args.platformIds.join(', ')}`;
          } else if (toolCallName === 'toggle_auto_publish' && appContext?.onToggleAutoPublish) {
            appContext.onToggleAutoPublish(args.enable);
            actionResultMsg = args.enable ? '已为您开启自动发布功能。' : '已为您关闭自动发布功能。';
          } else if (toolCallName === 'trigger_sync' && appContext?.onTriggerSync) {
            // Check if ready to sync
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
             aiText = actionResultMsg + '\n\n' + aiText;
             setMessages(prev => {
               const updated = [...prev];
               updated[updated.length - 1] = {
                 ...updated[updated.length - 1],
                 text: aiText,
               };
               return updated;
             });
          }
        } catch(e) {
          console.error("Tool execution failed", e);
        }
      }

      let newTitle = currentSessionTitle;
      const isFirstRound = newMessages.filter(m => m.role === 'user').length === 1;
      if (isFirstRound) {
        const generatedTitle = await generateTitle(userText, aiText);
        if (generatedTitle) {
          newTitle = generatedTitle;
          setCurrentSessionTitle(newTitle);
        }
      }

      let currentMsgsWithMainAi = [...newMessages, { role: 'ai' as const, text: aiText, reasoning: aiReasoning }];
      await saveSession(currentSessionId, newTitle, currentMsgsWithMainAi);

      // Generate suggested questions after the main response
      setIsGeneratingSuggestions(true);
      try {
        const suggestionPrompt = appContext ? `基于以下用户的应用状态、当前正在创作的内容以及聊天记录，请为用户推荐3个他们接下来可能最想问你的问题（必须与内容创作、排版、发布、灵感等相关）。
状态：
- 当前编辑模式：${appContext.contentType === 'post' ? '动态' : '文章'}
- 标题：${appContext.title || '无'}
- 内容摘要：${appContext.content ? appContext.content.slice(0, 200) + '...' : '无'}
- 本地文件列表：${appContext.files.map(f => f.name).join(', ') || '无'}
- 已选择发布平台：${getPlatformNames(appContext.selectedPlatforms) || '无'}
- 已连接平台：${getPlatformNames(connectedPlatformIds) || '无'}

请严格只返回一个包含3个字符串的JSON数组，不要输出任何其他解释。例如：["如何给这篇文章起个好标题？", "帮我润色一下第一段内容", "这篇文章适合发到哪些平台？"]` : '请为用户推荐3个关于内容创作的后续问题，严格只返回一个JSON数组，格式如：["问题1", "问题2", "问题3"]。';

        const suggestionResponse = await fetch(MODEL_API_URL, {
          method: 'POST',
          headers: MODEL_API_HEADERS,
          body: JSON.stringify({
            model: 'deepseek-chat',
            response_format: { type: 'json_object' },
            messages: [
              { role: 'system', content: suggestionPrompt },
              ...newMessages.map(m => ({ role: m.role === 'ai' ? 'assistant' : 'user', content: m.text })),
              { role: 'assistant', content: aiText }
            ]
          })
        });

        if (suggestionResponse.ok) {
          const suggestionData = await suggestionResponse.json();
          let questions: string[] = [];
          try {
            const parsed = JSON.parse(suggestionData.choices[0]?.message?.content || '[]');
            questions = Array.isArray(parsed) ? parsed : (parsed.questions || []);
          } catch (e) {
             const matches = (suggestionData.choices[0]?.message?.content || '').match(/"([^"]+)"/g);
             if (matches) questions = matches.map((m: string) => m.replace(/"/g, '')).slice(0, 3);
          }
          if (questions.length > 0) {
            setMessages(prev => {
              const updated = [...prev];
              updated[updated.length - 1] = { ...updated[updated.length - 1], suggestedQuestions: questions.slice(0, 3) };
              saveSession(currentSessionId, newTitle, updated);
              return updated;
            });
          }
        }
      } catch (err) {} finally {
        setIsGeneratingSuggestions(false);
      }
    } catch (error) {
      console.error('Chat API Error:', error);
      setMessages(prev => {
        const updated = [...prev];
        updated[updated.length - 1] = { role: 'ai', text: '网络或API错误，请稍后再试。' };
        return updated;
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleSuggestionClick = (question: string) => {
    setInputValue(question);
    inputRef.current?.focus();
  };

  const handleCopy = async (text: string, idx: number) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(idx);
      setTimeout(() => setCopiedId(null), 2000);
    } catch (err) {}
  };

  const handleApply = (text: string, idx: number) => {
    if (appContext?.onApplyContent) {
      appContext.onApplyContent(text);
      setAppliedId(idx);
      setTimeout(() => setAppliedId(null), 2000);
    }
  };

  const renderMarkdown = (content: string) => {
    const rawHtml = marked(content, { gfm: true, breaks: true }) as string;
    const cleanHtml = DOMPurify.sanitize(rawHtml);
    return { __html: cleanHtml };
  };

  // Calculate adaptive position for the chat box
  // If the mascot is in the left half of the screen, open to the right.
  const isLeftHalf = position.right > windowSize.width / 2;
  // If the mascot is in the top half of the screen, open below.
  const isTopHalf = position.bottom > windowSize.height / 2;

  return (
    <div
      ref={mascotRef}
      onMouseDown={handleMouseDown}
      style={{
        position: 'fixed',
        right: `${position.right}px`,
        bottom: `${position.bottom}px`,
        width: '60px',
        height: '70px',
        zIndex: 1000,
        pointerEvents: 'auto',
        cursor: isDraggingState ? 'grabbing' : 'grab',
        touchAction: 'none', 
      }}
    >
      <style>
        {`
          @keyframes bustBreath {
            0%, 100% { transform: scaleY(1); }
            50% { transform: scaleY(0.985); }
          }
          @keyframes ringSpin {
            0% { transform: rotate(-15deg) scale(1); opacity: 0.3; }
            50% { transform: rotate(-10deg) scale(1.02); opacity: 0.6; }
            100% { transform: rotate(-15deg) scale(1); opacity: 0.3; }
          }
          @keyframes chatPop {
            0% { transform: scale(0.9) translateY(10px); opacity: 0; }
            100% { transform: scale(1) translateY(0); opacity: 1; }
          }
          @keyframes chatClose {
            0% { transform: scale(1) translateY(0); }
            100% { transform: scale(0.9) translateY(10px); }
          }
          @keyframes typingDot {
            0%, 100% { transform: scale(1); opacity: 0.5; }
            50% { transform: scale(1.2); opacity: 1; }
          }
          @keyframes cs-agent-spin {
            to { transform: rotate(360deg); }
          }
          @keyframes lightSweep {
            0% { background-position: 200% 0; }
            100% { background-position: -100% 0; }
          }
          .minimal-scrollbar::-webkit-scrollbar { width: 4px; }
          .minimal-scrollbar::-webkit-scrollbar-track { background: transparent; }
          .minimal-scrollbar::-webkit-scrollbar-thumb { background: var(--c-border); border-radius: 4px; }
          .markdown-content h1, .markdown-content h2, .markdown-content h3 { margin: 10px 0 6px 0; font-size: 1.1em; font-weight: 700; }
          .markdown-content p { margin-bottom: 8px; }
          .markdown-content ul, .markdown-content ol { padding-left: 20px; margin-bottom: 8px; }
          .markdown-content code { background: var(--c-canvas); padding: 2px 4px; border-radius: 4px; font-family: monospace; }
        `}
      </style>

      {isChatOpen && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            bottom: isTopHalf ? 'auto' : '80px',
            top: isTopHalf ? '80px' : 'auto',
            right: isLeftHalf ? 'auto' : '0px',
            left: isLeftHalf ? '0px' : 'auto',
            width: '400px',
            height: '540px',
            background: 'var(--c-surface)',
            backgroundColor: 'color-mix(in srgb, var(--c-surface) 85%, transparent)',
            backdropFilter: 'blur(20px)',
            border: '1px solid var(--c-border)',
            borderRadius: '16px',
            boxShadow: '0 16px 40px rgba(0,0,0,0.12), 0 4px 12px rgba(0,0,0,0.08)',
            display: 'flex',
            flexDirection: 'column',
                        overflow: 'hidden',
                        cursor: 'default',
                        animation: isChatClosing 
                          ? 'chatClose 0.25s cubic-bezier(0.4, 0, 0.2, 1) forwards' 
                          : 'chatPop 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275)',
                        transformOrigin: `${isLeftHalf ? 'left' : 'right'} ${isTopHalf ? 'top' : 'bottom'}`,
                      }}
                    >
                      <div style={{
                        padding: '16px 20px',
                        borderBottom: '1px solid var(--c-border-subtle)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexShrink: 0,
                        position: 'relative',
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <button onClick={handleNewChat} title="新建对话" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--c-fg-muted)', display: 'flex', padding: 4, borderRadius: 4 }}>
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M5 12h14"/></svg>
                          </button>
                          <button onClick={() => setIsHistoryOpen(!isHistoryOpen)} title="历史对话" style={{ background: isHistoryOpen ? 'var(--c-elevated)' : 'none', border: 'none', cursor: 'pointer', color: isHistoryOpen ? 'var(--c-fg)' : 'var(--c-fg-muted)', display: 'flex', padding: 4, borderRadius: 4 }}>
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>
                          </button>
                        </div>
                        <div style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)', display: 'flex', alignItems: 'center' }}>
                          <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--c-fg)', maxWidth: '150px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{currentSessionTitle}</span>
                        </div>
                        <button onClick={handleCloseChat} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--c-fg-muted)', display: 'flex', padding: 4 }}>
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12" strokeLinecap="round" strokeLinejoin="round"/></svg>
                        </button>
                      </div>
          {isHistoryOpen && (
            <div style={{ position: 'absolute', top: '57px', left: 0, right: 0, bottom: '69px', background: 'var(--c-surface)', zIndex: 10, overflowY: 'auto', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px', borderBottom: '1px solid var(--c-border-subtle)' }} className="minimal-scrollbar">
              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--c-fg-muted)', padding: '4px 8px' }}>历史对话</div>
              {historySessions.length === 0 ? <div style={{ textAlign: 'center', color: 'var(--c-fg-subtle)', padding: '20px' }}>暂无历史记录</div> : historySessions.map(session => (
                <button key={session.id} onClick={() => handleSwitchSession(session)} style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', width: '100%', padding: '10px 12px', background: session.id === currentSessionId ? 'var(--c-elevated)' : 'transparent', border: '1px solid', borderColor: session.id === currentSessionId ? 'var(--c-border)' : 'transparent', borderRadius: '8px', cursor: 'pointer' }}>
                  <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--c-fg)', marginBottom: '4px' }}>{session.title}</span>
                  <span style={{ fontSize: 11, color: 'var(--c-fg-muted)' }}>{new Date(session.updatedAt).toLocaleString()}</span>
                </button>
              ))}
            </div>
          )}

          <div ref={messagesContainerRef} className="minimal-scrollbar" style={{ position: 'relative', flex: 1, padding: '20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '16px', scrollBehavior: 'smooth' }}>
            {messages.map((msg, idx) => (
              <div key={idx} className={msg.role === 'user' ? 'chat-bubble-user' : ''} style={{ alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: msg.role === 'user' ? '85%' : '100%', display: 'flex', flexDirection: 'column', gap: '12px', width: msg.role === 'ai' ? '100%' : 'auto' }}>
              {msg.role === 'ai' && msg.reasoning && (
                <ReasoningBlock
                  reasoning={msg.reasoning}
                  label={msg.reasoningLabel}
                  isStreaming={isLoading && idx === messages.length - 1 && !msg.resultSummary}
                />
              )}
                                              {(msg.text || msg.intro || msg.resultSummary || msg.todos?.length || msg.toolSteps?.length || (msg.role === 'ai' && !msg.text && !msg.reasoning && !msg.intro && !msg.resultSummary)) && (
                                                <div style={{ display: 'flex', width: '100%' }}>
                                                  <div style={{ flex: 1, minWidth: 0, padding: msg.role === 'user' ? '10px 14px' : '2px 0', borderRadius: '12px', fontSize: 13, lineHeight: 1.6, color: msg.role === 'user' ? '#fff' : 'var(--c-fg)', background: msg.role === 'user' ? '#18181B' : 'transparent', borderBottomRightRadius: msg.role === 'user' ? '4px' : '12px', borderBottomLeftRadius: msg.role === 'ai' ? '4px' : '12px' }}>
                                                    {msg.role === 'ai' ? (
                                                      <div style={{ display: 'flex', flexDirection: 'column' }}>
                                                        {!msg.text && !msg.reasoning && !msg.intro && !msg.resultSummary && !msg.todos?.length && !msg.toolSteps?.length && isLoading && idx === messages.length - 1 ? (
                                                          <TypingIndicator />
                                                        ) : (
                                                          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                                            {msg.intro && (
                                                              <div className="markdown-content" dangerouslySetInnerHTML={renderMarkdown(msg.intro)} />
                                                            )}
                                                            {msg.todos && msg.todos.length > 0 ? (
                                                              <TodoBlock todos={msg.todos} toolSteps={msg.toolSteps} />
                                                            ) : (
                                                              msg.toolSteps && msg.toolSteps.length > 0 ? <ToolStepsBlock steps={msg.toolSteps} /> : null
                                                            )}
                                                            {msg.text && <div className="markdown-content" dangerouslySetInnerHTML={renderMarkdown(msg.text)} />}
                                                            {msg.resultSummary && (
                                                              <div className="markdown-content" dangerouslySetInnerHTML={renderMarkdown(msg.resultSummary)} />
                                                            )}
                                                            {(msg.text || msg.resultSummary) && !isLoading && (
                                                              <div style={{ display: 'flex', gap: '4px', marginTop: '8px', opacity: 0.7 }}>
                                                                <button onClick={() => handleCopy(msg.resultSummary || msg.text, idx)} title="复制" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '24px', height: '24px', background: 'transparent', border: 'none', cursor: 'pointer', color: copiedId === idx ? 'var(--c-success)' : 'var(--c-fg-muted)', borderRadius: '4px' }}>
                                                                  {copiedId === idx ? <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg> : <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>}
                                                                </button>
                                                                <button onClick={() => handleApply(msg.resultSummary || msg.text, idx)} title="应用到编辑器" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '24px', height: '24px', background: 'transparent', border: 'none', cursor: 'pointer', color: appliedId === idx ? 'var(--c-success)' : 'var(--c-fg-muted)', borderRadius: '4px' }}>
                                                                  {appliedId === idx ? <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg> : <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M5 12h14" /></svg>}
                                                                </button>
                                                              </div>
                                                            )}
                                                          </div>
                                                        )}
                        {msg.suggestedQuestions && msg.suggestedQuestions.length > 0 && (
                          <div style={{ marginTop: '16px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--c-fg-muted)', marginBottom: '8px' }}><span>💡</span><span>你可能想继续问：</span></div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                              {msg.suggestedQuestions.map((question, qIdx) => (
                                <button key={qIdx} onClick={() => handleSuggestionClick(question)} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '6px 8px', borderRadius: '6px', border: 'none', background: 'transparent', color: 'var(--c-fg-muted)', fontSize: '13px', cursor: 'pointer', textAlign: 'left', width: 'fit-content', transition: 'all 0.2s' }} onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.color = 'var(--c-fg)'; (e.currentTarget as HTMLButtonElement).style.background = 'var(--c-elevated)'; }} onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.color = 'var(--c-fg-muted)'; (e.currentTarget as HTMLButtonElement).style.background = 'transparent'; }}>
                                  <span>{question}</span><span style={{ color: 'var(--c-fg-subtle)' }}>→</span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    ) : <div style={{ whiteSpace: 'pre-wrap' }}>{msg.text}</div>}
                  </div>
                </div>
              )}
            </div>
            ))}
            <div ref={messagesEndRef} />
          </div>

          <div style={{ padding: '16px', flexShrink: 0 }}>
            <form onSubmit={handleSendMessage} style={{ display: 'flex', flexDirection: 'column', borderRadius: '24px', border: '1px solid var(--c-border)', background: 'var(--c-canvas)', padding: '12px', gap: '8px', transition: 'border-color 0.2s' }} onFocus={(e) => e.currentTarget.style.borderColor = 'var(--c-fg-muted)'} onBlur={(e) => e.currentTarget.style.borderColor = 'var(--c-border)'}>
              <textarea
                ref={inputRef}
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (inputValue.trim() && !isLoading) {
                      handleSendMessage(e as any);
                    }
                  }
                }}
                placeholder={isLoading ? "思考中..." : "询问艺术或者寻找灵感..."}
                disabled={isLoading}
                style={{
                  width: '100%',
                  minHeight: '30px',
                  maxHeight: '150px',
                  resize: 'none',
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--c-fg)',
                  fontSize: 13,
                  outline: 'none',
                  fontFamily: 'inherit',
                  padding: '4px',
                  lineHeight: '1.5'
                }}
              />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 4px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <button type="button" title="添加附件"
                    onMouseEnter={() => setIsAddButtonHovered(true)}
                    onMouseLeave={() => setIsAddButtonHovered(false)}
                    style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      width: '28px', height: '28px', borderRadius: '50%',
                      background: isAddButtonHovered ? 'var(--c-elevated)' : 'transparent',
                      border: 'none', color: 'var(--c-fg)', cursor: 'pointer', transition: 'all 0.2s'
                    }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
                  </button>
                  <div
                    onMouseEnter={() => setIsModelSelectorHovered(true)}
                    onMouseLeave={() => setIsModelSelectorHovered(false)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: '4px', fontSize: 12,
                      color: isModelSelectorHovered ? 'var(--c-fg)' : 'var(--c-fg-muted)',
                      background: isModelSelectorHovered ? 'var(--c-elevated)' : 'transparent',
                      padding: '4px 10px', borderRadius: '14px', border: 'none', cursor: 'pointer', transition: 'all 0.2s'
                    }}>
                    <span>deepseek</span>
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>
                  </div>
                </div>
                <button type="submit" disabled={!inputValue.trim() || isLoading}
                  onMouseEnter={() => setIsSendButtonHovered(true)}
                  onMouseLeave={() => setIsSendButtonHovered(false)}
                  style={{
                    width: '32px', height: '32px', borderRadius: '50%',
                    background: (inputValue.trim() && !isLoading)
                      ? (isSendButtonHovered ? 'var(--c-fg)' : '#18181B')
                      : '#e4e4e7',
                    color: (inputValue.trim() && !isLoading) ? (isSendButtonHovered ? 'var(--c-bg)' : '#fff') : '#a1a1aa',
                    border: 'none', cursor: (inputValue.trim() && !isLoading) ? 'pointer' : 'default',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'all 0.2s'
                  }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M12 19V5M5 12l7-7 7 7" strokeLinecap="round" strokeLinejoin="round"/></svg>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <div style={{ width: '100%', height: '100%', animation: isDraggingState ? 'none' : 'bustBreath 6s ease-in-out infinite', transformOrigin: 'bottom center' }}>
        <svg viewBox="0 0 60 70" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ width: '100%', height: '100%', filter: isDraggingState ? 'drop-shadow(0px 12px 24px rgba(0,0,0,0.15))' : 'drop-shadow(0px 8px 16px rgba(0,0,0,0.06))', transition: 'filter 0.2s ease' }}>
          <ellipse cx="30" cy="28" rx="26" ry="6" fill="none" stroke="#18181B" strokeWidth="1" strokeDasharray="4 4" style={{ animation: 'ringSpin 8s ease-in-out infinite', transformOrigin: '30px 28px' }} />
          <path d="M 6 68 C 12 60, 22 58, 24 52 C 16 48, 12 40, 12 30 C 12 16, 20 10, 30 10 C 40 10, 48 16, 48 30 C 48 40, 44 48, 36 52 C 38 58, 48 60, 54 68 Z" fill="var(--c-surface)" stroke="var(--c-fg)" strokeWidth="1.5" strokeLinejoin="round" />
          <g style={{ transform: `translate(${lookX}px, ${lookY}px)`, transition: 'transform 0.1s linear' }}>
            <path d="M 20 22 Q 25 19 30 24 L 30 36 L 33 36" stroke="var(--c-fg)" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M 35 22 Q 38 20 41 22" stroke="var(--c-fg)" strokeWidth="1.5" fill="none" strokeLinecap="round" />
            <ellipse cx="23" cy="27" rx="1.5" ry={isBlinking ? 0.1 : 1.5} fill="var(--c-fg)" style={{ transition: 'ry 0.15s ease' }} />
            <ellipse cx="37" cy="27" rx="1.5" ry={isBlinking ? 0.1 : 1.5} fill="var(--c-fg)" style={{ transition: 'ry 0.15s ease' }} />
            <path d="M 27 44 Q 30 46 33 44" stroke="var(--c-fg)" strokeWidth="1.5" fill="none" strokeLinecap="round" />
          </g>
        </svg>
      </div>
    </div>
  );
};
