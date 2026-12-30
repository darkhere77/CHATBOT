export type StreamId = "science" | "commerce" | "coding" | "humanities";

export type AppView = "workspace" | "voice" | "welcome";

export type StudioTab = "tutor" | "guide" | "quiz" | "flashcards";

export type TutorMode = "direct" | "socratic";

export type QuizDifficulty = "Easy" | "Medium" | "Hard";

export interface StreamSpec {
  id: StreamId;
  name: string;
  shortName: string;
  badge: string;
  image: string;
  alt: string;
  description: string;
  voicePrompt: string;
  voiceHint: string;
  starterTitle: string;
  starterSummary: string;
  starterTopics: string[];
  starterText: string;
}

export interface StudySource {
  id: string;
  title: string;
  streamId: StreamId;
  summary: string;
  extractedText: string;
  topics: string[];
  isCustomUpload: boolean;
  uploadedAt: string;
}

export interface TutorMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  mode: TutorMode;
  timestamp: string;
}

export interface QuizQuestion {
  id: string;
  topic: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface FlashcardItem {
  id: string;
  topic: string;
  front: string;
  back: string;
  hint: string;
  mastered?: boolean;
}

export interface VoiceEvaluation {
  scoreLabel: string;
  definedPrinciple: boolean;
  connectedExample: boolean;
  summarizedTakeaway: boolean;
  feedback: string;
  followUpPrompt: string;
}

export interface HistoryEntry {
  id: string;
  title: string;
  streamId: StreamId;
  kind: "voice" | "tutor" | "quiz" | "guide" | "flashcards" | "document";
  meta: string;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  detail: string;
  time: string;
  read: boolean;
}
