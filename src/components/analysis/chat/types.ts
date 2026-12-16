import type { InferUITools, ToolUIPart, UIDataTypes, UIMessage } from 'ai';
import type { ChatTools } from '@/lib/analysis/ai/tools';

export type ChatUITools = InferUITools<ChatTools>;
export type ChatMessage = UIMessage<unknown, UIDataTypes, ChatUITools>;
export type ChatToolPart = ToolUIPart<ChatUITools>;
export type ToolName = keyof ChatUITools;

/** The `ui` payload a tool returns for its card. */
export type ToolUi<K extends ToolName> = NonNullable<ChatUITools[K]['output']['ui']>;
