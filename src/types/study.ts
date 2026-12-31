export type StreamId = "science" | "commerce" | "coding" | "humanities";

export type AppView = "workspace" | "voice" | "welcome" | "profile";

export type StudioTab = "tutor" | "discover" | "guide" | "quiz" | "flashcards";

export type TutorMode = "direct" | "socratic" | "deep";

export type QuizDifficulty = "Easy" | "Medium" | "Hard";

export type LearningLevel =
  | "High School"
  | "Undergraduate"
  | "Graduate"
  | "Self-Learner"
  | "Competitive Exam";

export type PreferredStyle =
  | "Step-by-Step"
  | "Visual & Analogies"
  | "Concise & Exam-Focused"
  | "Socratic Coaching"
  | "Deep Academic";

export type ExplanationDepth =
  | "Quick Intuitive"
  | "Balanced"
  | "Rigorous & Mathematical";

export interface UserProfile {
  uid: string;
  displayName: string;
  photoURL?: string;
  learningLevel: LearningLevel;
  preferredStyle: PreferredStyle;
  explanationDepth: ExplanationDepth;
  primaryGoal?: string;
  preferredStream: StreamId;
  interests?: string[];
  customInstructions?: string;
  streakDays: number;
  totalSessions: number;
  quizzesCompleted: number;
  avgQuizScore: number;
}

export interface CitationLink {
  url: string;
  title: string;
}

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
  isDiscoveredTopic?: boolean;
  citations?: CitationLink[];
  uploadedAt: string;
}

export interface ChatThread {
  id: string;
  ownerId: string;
  title: string;
  streamId: StreamId;
  topicScope?: string;
  useWebSearch: boolean;
  messageCount: number;
  updatedAtLabel: string;
}

export interface TutorMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  mode: TutorMode;
  citations?: CitationLink[];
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
  kind: "voice" | "tutor" | "quiz" | "guide" | "flashcards" | "document" | "topic";
  meta: string;
  scorePct?: number;
  durationMinutes?: number;
  createdAt: string;
}

export interface BookmarkRecord {
  id: string;
  promptText: string;
  streamId: StreamId;
}

export interface NotificationItem {
  id: string;
  title: string;
  detail: string;
  time: string;
  read: boolean;
}
