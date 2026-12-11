/** "Contact Takara": what a shop's message is about (support_messages.topic), and its label. */
import type { MessageKey } from "@/i18n";

export const TOPICS = ["website", "problem", "question", "other"] as const;
export type Topic = (typeof TOPICS)[number];

export const TOPIC_LABEL: Record<Topic, MessageKey> = {
  website: "contact.topic_website",
  problem: "contact.topic_problem",
  question: "contact.topic_question",
  other: "contact.topic_other",
};

export function isTopic(v: unknown): v is Topic {
  return typeof v === "string" && (TOPICS as readonly string[]).includes(v);
}

/** One row of support_messages, as the pages select it. */
export type SupportMessage = {
  id: string;
  author_id: string | null;
  from_takara: boolean;
  topic: Topic | null;
  body: string;
  created_at: string;
};

/** Columns the pages select, newest first (they show the latest MESSAGE_LIMIT, oldest at the top). */
export const MESSAGE_COLUMNS = "id, author_id, from_takara, topic, body, created_at";
export const MESSAGE_LIMIT = 200;
