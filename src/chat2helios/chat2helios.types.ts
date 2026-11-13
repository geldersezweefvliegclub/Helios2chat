/**
 * Subset van een Google Chat interaction event.
 * Zie https://developers.google.com/workspace/chat/api/reference/rest/v1/Event
 */
export type ChatEventType = 'MESSAGE' | 'ADDED_TO_SPACE' | 'REMOVED_FROM_SPACE' | 'CARD_CLICKED' | 'APP_COMMAND';

export interface ChatUser {
  name: string;
  displayName?: string;
  email?: string;
  type?: 'HUMAN' | 'BOT';
}

export interface ChatSpace {
  name: string;
  type?: string;
  displayName?: string;
}

export interface ChatMessage {
  name: string;
  text?: string;
  argumentText?: string;
  sender?: ChatUser;
  thread?: { name: string };
}

export interface ChatEvent {
  type: ChatEventType;
  eventTime?: string;
  user?: ChatUser;
  space?: ChatSpace;
  message?: ChatMessage;
  action?: { actionMethodName: string; parameters?: { key: string; value: string }[] };
}

/** Synchroon antwoord aan Google Chat (leeg object = geen antwoord) */
export interface ChatResponse {
  text?: string;
}
