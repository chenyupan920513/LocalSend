import type { TransferSession } from '@/types';

export interface ProgressBarProps {
  progress: number; // 0-100
  height?: number;
  color?: string;
  backgroundColor?: string;
  showLabel?: boolean;
  labelStyle?: any;
  theme: {
    primary: string;
    success: string;
    border: string;
    textPrimary: string;
  };
}

export interface SessionItemProps {
  session: TransferSession;
  onCancel?: (sessionId: string) => void;
  theme: {
    primary: string;
    success: string;
    textPrimary: string;
    textSecondary: string;
    textMuted: string;
    backgroundDefault: string;
    border: string;
  };
}

export interface SessionListProps {
  sessions: TransferSession[];
  onCancelSession?: (sessionId: string) => void;
  theme: {
    primary: string;
    success: string;
    textPrimary: string;
    textSecondary: string;
    textMuted: string;
    backgroundDefault: string;
    border: string;
  };
}
