import React from 'react';

type IconProps = {
  size?: number;
  className?: string;
  style?: React.CSSProperties;
};

const baseStyle = (size: number, style?: React.CSSProperties): React.CSSProperties => ({
  width: size,
  height: size,
  flexShrink: 0,
  ...style,
});

export const CircleIcon: React.FC<IconProps> = ({ size = 16, className, style }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" style={baseStyle(size, style)}>
    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.9" />
  </svg>
);

export const CheckCircleIcon: React.FC<IconProps> = ({ size = 16, className, style }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" style={baseStyle(size, style)}>
    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.9" />
    <path d="M9 12.5 11.25 14.75 15.5 10.25" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const XCircleIcon: React.FC<IconProps> = ({ size = 16, className, style }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" style={baseStyle(size, style)}>
    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.9" />
    <path d="m9.25 9.25 5.5 5.5M14.75 9.25l-5.5 5.5" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
  </svg>
);

export const LoaderIcon: React.FC<IconProps> = ({ size = 16, className, style }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" style={baseStyle(size, { animation: 'cs-agent-spin 1s linear infinite', ...style })}>
    <path d="M21 12a9 9 0 1 1-9-9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export const ChevronRightIcon: React.FC<IconProps> = ({ size = 14, className, style }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" style={baseStyle(size, style)}>
    <path d="m9 18 6-6-6-6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const ChevronDownIcon: React.FC<IconProps> = ({ size = 14, className, style }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" style={baseStyle(size, style)}>
    <path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const LightbulbIcon: React.FC<IconProps> = ({ size = 14, className, style }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" style={baseStyle(size, style)}>
    <path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.8c.6.4 1 1.1 1 1.8V18h6v-1.4c0-.7.4-1.4 1-1.8A7 7 0 0 0 12 2Z" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const LockIcon: React.FC<IconProps> = ({ size = 14, className, style }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" style={baseStyle(size, style)}>
    <rect x="5" y="11" width="14" height="10" rx="2" stroke="currentColor" strokeWidth="1.8" />
    <path d="M8 11V8a4 4 0 1 1 8 0v3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

export const SearchIcon: React.FC<IconProps> = ({ size = 14, className, style }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" style={baseStyle(size, style)}>
    <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="2" />
    <path d="m20 20-3.5-3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export const FileTextIcon: React.FC<IconProps> = ({ size = 14, className, style }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" style={baseStyle(size, style)}>
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" stroke="currentColor" strokeWidth="2" />
    <path d="M14 3v5h5M9 13h6M9 17h6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export const FolderOpenIcon: React.FC<IconProps> = ({ size = 14, className, style }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" style={baseStyle(size, style)}>
    <path d="M3 8a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1H3z" stroke="currentColor" strokeWidth="2" />
    <path d="M3 11h18l-1.2 7a2 2 0 0 1-2 1.7H6.2a2 2 0 0 1-2-1.7z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
  </svg>
);

export const TerminalIcon: React.FC<IconProps> = ({ size = 14, className, style }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" style={baseStyle(size, style)}>
    <path d="m4 17 6-5-6-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M12 19h8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export const WorkflowIcon: React.FC<IconProps> = ({ size = 14, className, style }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" style={baseStyle(size, style)}>
    <rect x="3" y="4" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="2" />
    <rect x="15" y="4" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="2" />
    <rect x="9" y="14" width="6" height="6" rx="1.5" stroke="currentColor" strokeWidth="2" />
    <path d="M9 7h6M12 10v4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export const BotIcon: React.FC<IconProps> = ({ size = 14, className, style }) => (
  <svg className={className} viewBox="0 0 24 24" fill="none" style={baseStyle(size, style)}>
    <rect x="5" y="7" width="14" height="10" rx="4" stroke="currentColor" strokeWidth="2" />
    <path d="M12 3v4M8.5 12h.01M15.5 12h.01M9 16c.8.7 1.8 1 3 1s2.2-.3 3-1" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);
