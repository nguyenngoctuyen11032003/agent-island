import type { IslandAction } from "./actions";

export type ActionState = "pending" | "done" | "dismissed" | "failed";
export interface ChatAction { action: IslandAction; state: ActionState; note?: string; preview?: string }
export interface ChatMessage { id: string; role: "user" | "assistant"; content: string; ts: number; error?: boolean; voice?: boolean; actions?: ChatAction[] }
export interface Conversation { id: string; title: string; createdAt: number; updatedAt: number; messages: ChatMessage[] }
export type ConversationSummary = Pick<Conversation, "id" | "title" | "updatedAt"> & { count: number; preview: string };
