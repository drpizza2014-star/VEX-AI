export interface SessionCheckpoint {
  id: string;
  threadId: string;
  title: string;
  messageCount: number;
  summary: string;
  lastCompletedMessageId?: string;
  hasIncompleteResponse: boolean;
  partialResponse?: string;
  snapshotMessages: Array<{
    id: string;
    role: 'user' | 'assistant';
    content: string;
    timestamp: string;
    interrupted?: boolean;
    finishReason?: string;
  }>;
  createdAt: string;
}
