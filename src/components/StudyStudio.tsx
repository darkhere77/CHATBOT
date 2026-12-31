import React, { useEffect, useRef, useState } from "react";
import {
  addChatMessage,
  createChatThread,
  deleteChatThread,
  listChatMessages,
  updateChatThreadMeta,
} from "../lib/firebase";
import {
  ChatThread,
  CitationLink,
  FlashcardItem,
  QuizDifficulty,
  QuizQuestion,
  StreamSpec,
  StudioTab,
  StudySource,
  TutorMessage,
  TutorMode,
  UserProfile,
} from "../types/study";
import { MarkdownView } from "./MarkdownView";

interface StudyStudioProps {
  uid: string;
  userProfile: UserProfile;
  stream: StreamSpec;
  source: StudySource;
  activeTab: StudioTab;
  chatThreads: ChatThread[];
  onRefreshThreads: () => Promise<void>;
  onChangeTab: (tab: StudioTab) => void;
  onUpdateSource: (source: StudySource) => void;
  onResetSource: () => void;
  onOpenProfile: () => void;
  onRecordHistory: (
    title: string,
    kind: "tutor" | "quiz" | "guide" | "flashcards" | "document" | "topic",
    meta: string,
    scorePct?: number,
    durationMinutes?: number
  ) => void;
}

function downloadFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const idx = result.indexOf(",");
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Could not read file."));
    reader.readAsDataURL(file);
  });
}

export const StudyStudio: React.FC<StudyStudioProps> = ({
  uid,
  userProfile,
  stream,
  source,
  activeTab,
  chatThreads,
  onRefreshThreads,
  onChangeTab,
  onUpdateSource,
  onResetSource,
  onOpenProfile,
  onRecordHistory,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const quizStartRef = useRef<number>(Date.now());

  // Universal Topic Finder (No notes needed)
  const [topicQuery, setTopicQuery] = useState("");
  const [discoveringTopic, setDiscoveringTopic] = useState(false);
  const [discoverError, setDiscoverError] = useState<string | null>(null);
  const [discoveredExplanation, setDiscoveredExplanation] = useState("");
  const [discoveredCitations, setDiscoveredCitations] = useState<CitationLink[]>([]);

  // Topic selection & Upload
  const [selectedTopics, setSelectedTopics] = useState<string[]>([]);
  const [customTopicInput, setCustomTopicInput] = useState("");
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [pasteTitle, setPasteTitle] = useState("");
  const [ingesting, setIngesting] = useState(false);
  const [ingestError, setIngestError] = useState<string | null>(null);

  // ChatGPT-Style Tutor Chat state
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [tutorMode, setTutorMode] = useState<TutorMode>("direct");
  const [useWebSearch, setUseWebSearch] = useState<boolean>(true);
  const [useSourceNotes, setUseSourceNotes] = useState<boolean>(true);
  const [chatInput, setChatInput] = useState("");
  const [messages, setMessages] = useState<TutorMessage[]>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [loadingThread, setLoadingThread] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  // Study Guide state
  const [guideMarkdown, setGuideMarkdown] = useState("");
  const [guideLoading, setGuideLoading] = useState(false);
  const [guideError, setGuideError] = useState<string | null>(null);

  // Quiz state
  const [quizCount, setQuizCount] = useState<number>(5);
  const [quizDifficulty, setQuizDifficulty] = useState<QuizDifficulty>("Medium");
  const [quizQuestions, setQuizQuestions] = useState<QuizQuestion[]>([]);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);
  const [quizLoading, setQuizLoading] = useState(false);
  const [quizError, setQuizError] = useState<string | null>(null);
  const [remediation, setRemediation] = useState("");
  const [remediating, setRemediating] = useState(false);

  // Flashcards state
  const [cardCount, setCardCount] = useState<number>(10);
  const [flashcards, setFlashcards] = useState<FlashcardItem[]>([]);
  const [cardIndex, setCardIndex] = useState(0);
  const [cardFlipped, setCardFlipped] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [cardsLoading, setCardsLoading] = useState(false);
  const [cardsError, setCardsError] = useState<string | null>(null);

  const todayLabel = new Date().toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
  });

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [messages, chatLoading]);

  const toggleTopic = (topic: string) => {
    setSelectedTopics((prev) =>
      prev.includes(topic) ? prev.filter((t) => t !== topic) : [...prev, topic]
    );
  };

  const handleAddCustomTopic = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = customTopicInput.trim();
    if (!cleaned) return;
    if (!source.topics.includes(cleaned)) {
      onUpdateSource({
        ...source,
        topics: [...source.topics, cleaned],
      });
    }
    if (!selectedTopics.includes(cleaned)) {
      setSelectedTopics((prev) => [...prev, cleaned]);
    }
    setCustomTopicInput("");
  };

  // --- Find & Explain ANY Topic (No Notes Required) ---
  const handleDiscoverTopic = async (rawQuery?: string) => {
    const q = (rawQuery ?? topicQuery).trim();
    if (!q || discoveringTopic) return;
    setDiscoveringTopic(true);
    setDiscoverError(null);

    try {
      const res = await fetch("/api/topics/explore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: q,
          streamName: stream.name,
          userProfile,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Topic discovery failed.");

      const nextSource: StudySource = {
        id: `topic-${Date.now()}`,
        title: data.title || q,
        streamId: stream.id,
        summary: data.summary || `AI-researched study pack on ${q}`,
        extractedText: data.extractedText || data.explanation || "",
        topics: Array.isArray(data.topics) && data.topics.length > 0 ? data.topics : [q],
        isCustomUpload: false,
        isDiscoveredTopic: true,
        citations: Array.isArray(data.citations) ? data.citations : [],
        uploadedAt: new Date().toISOString(),
      };
      onUpdateSource(nextSource);
      setSelectedTopics([]);
      setDiscoveredExplanation(data.explanation || "");
      setDiscoveredCitations(Array.isArray(data.citations) ? data.citations : []);
      onChangeTab("discover");
      onRecordHistory(
        `Explored: ${nextSource.title}`,
        "topic",
        `${todayLabel} · ${nextSource.topics.length} subtopics`
      );
    } catch (err) {
      setDiscoverError(err instanceof Error ? err.message : "Could not explore topic.");
    } finally {
      setDiscoveringTopic(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setIngesting(true);
    setIngestError(null);

    try {
      const lower = file.name.toLowerCase();
      const isText =
        file.type.startsWith("text/") ||
        lower.endsWith(".txt") ||
        lower.endsWith(".md") ||
        lower.endsWith(".csv");

      let payload: Record<string, unknown>;
      if (isText) {
        const textContent = await file.text();
        payload = {
          fileName: file.name,
          mimeType: file.type || "text/plain",
          textContent,
          streamName: stream.name,
          userProfile,
        };
      } else {
        const base64Data = await readFileAsBase64(file);
        const mimeType =
          file.type || (lower.endsWith(".pdf") ? "application/pdf" : "image/png");
        payload = {
          fileName: file.name,
          mimeType,
          base64Data,
          streamName: stream.name,
          userProfile,
        };
      }

      const res = await fetch("/api/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Document ingestion failed.");

      const nextSource: StudySource = {
        id: `doc-${Date.now()}`,
        title: data.title || file.name,
        streamId: stream.id,
        summary: data.summary || "",
        extractedText: data.extractedText || "",
        topics: Array.isArray(data.topics) ? data.topics : [],
        isCustomUpload: true,
        isDiscoveredTopic: false,
        uploadedAt: new Date().toISOString(),
      };
      onUpdateSource(nextSource);
      setSelectedTopics([]);
      onRecordHistory(
        `Uploaded ${nextSource.title}`,
        "document",
        `${todayLabel} · ${nextSource.topics.length} topics`
      );
    } catch (err) {
      setIngestError(err instanceof Error ? err.message : "Could not process document.");
    } finally {
      setIngesting(false);
    }
  };

  const handleIngestPaste = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pasteText.trim()) return;
    setIngesting(true);
    setIngestError(null);
    try {
      const res = await fetch("/api/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: pasteTitle.trim() || "Pasted Study Notes",
          mimeType: "text/plain",
          textContent: pasteText.trim(),
          streamName: stream.name,
          userProfile,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to analyze notes.");
      const nextSource: StudySource = {
        id: `paste-${Date.now()}`,
        title: pasteTitle.trim() || data.title || "Custom Study Notes",
        streamId: stream.id,
        summary: data.summary || "",
        extractedText: data.extractedText || pasteText.trim(),
        topics: Array.isArray(data.topics) ? data.topics : [],
        isCustomUpload: true,
        isDiscoveredTopic: false,
        uploadedAt: new Date().toISOString(),
      };
      onUpdateSource(nextSource);
      setSelectedTopics([]);
      setShowPasteBox(false);
      setPasteText("");
      setPasteTitle("");
      onRecordHistory(
        `Notes: ${nextSource.title}`,
        "document",
        `${todayLabel} · ${nextSource.topics.length} topics`
      );
    } catch (err) {
      setIngestError(err instanceof Error ? err.message : "Could not process notes.");
    } finally {
      setIngesting(false);
    }
  };

  // --- ChatGPT Thread Helpers ---
  const handleSelectThread = async (thread: ChatThread) => {
    setLoadingThread(true);
    setChatError(null);
    setActiveChatId(thread.id);
    setUseWebSearch(thread.useWebSearch);
    try {
      const msgs = await listChatMessages(uid, thread.id);
      setMessages(msgs);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : "Could not load conversation.");
    } finally {
      setLoadingThread(false);
    }
  };

  const handleNewChat = () => {
    setActiveChatId(null);
    setMessages([]);
    setChatError(null);
  };

  const handleDeleteThread = async (threadId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await deleteChatThread(uid, threadId);
      if (activeChatId === threadId) {
        setActiveChatId(null);
        setMessages([]);
      }
      await onRefreshThreads();
    } catch (err) {
      setChatError(err instanceof Error ? err.message : "Could not delete thread.");
    }
  };

  // --- ChatGPT-Style Tutor Chat ---
  const sendTutorQuestion = async (rawQuestion: string) => {
    const q = rawQuestion.trim();
    if (!q || chatLoading) return;
    setChatError(null);

    const optimisticUser: TutorMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      content: q,
      mode: tutorMode,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    const prevMessages = messages;
    setMessages([...prevMessages, optimisticUser]);
    setChatInput("");
    setChatLoading(true);

    try {
      let threadId = activeChatId;
      if (!threadId) {
        const created = await createChatThread(
          uid,
          q.slice(0, 60),
          stream.id,
          selectedTopics.join(", "),
          useWebSearch
        );
        threadId = created.id;
        setActiveChatId(threadId);
      }

      const savedUserMsg = await addChatMessage(uid, threadId, {
        role: "user",
        content: q,
        mode: tutorMode,
      });

      const res = await fetch("/api/tutor/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: q,
          mode: tutorMode,
          streamTitle: stream.name,
          sourceTitle: source.title,
          sourceText: useSourceNotes ? source.extractedText : "",
          hasUploadedNotes: useSourceNotes && source.isCustomUpload,
          useWebSearch,
          selectedTopics,
          history: prevMessages.map((m) => ({ role: m.role, content: m.content })),
          userProfile,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "MentoraX response failed.");

      const replyText = data.reply || "";
      const citations: CitationLink[] = Array.isArray(data.citations) ? data.citations : [];

      const savedAssistantMsg = await addChatMessage(uid, threadId, {
        role: "assistant",
        content: replyText,
        mode: tutorMode,
        citations,
      });

      await updateChatThreadMeta(uid, threadId, {
        messageCount: prevMessages.length + 2,
        useWebSearch,
      });

      setMessages([...prevMessages, savedUserMsg, savedAssistantMsg]);
      await onRefreshThreads();

      if (prevMessages.length === 0) {
        onRecordHistory(
          q.slice(0, 56),
          "tutor",
          `${todayLabel} · ${useWebSearch ? "Web + AI" : tutorMode}`
        );
      }
    } catch (err) {
      setChatError(err instanceof Error ? err.message : "Unable to reach MentoraX.");
    } finally {
      setChatLoading(false);
    }
  };

  // --- Study Guide ---
  const handleGenerateGuide = async () => {
    setGuideLoading(true);
    setGuideError(null);
    try {
      const res = await fetch("/api/study-guide", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          streamTitle: stream.name,
          sourceTitle: source.title,
          sourceText: source.extractedText,
          selectedTopics,
          topicQuery: topicQuery.trim(),
          userProfile,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Study guide generation failed.");
      setGuideMarkdown(data.markdown || "");
      onRecordHistory(
        `Study guide: ${source.title}`,
        "guide",
        `${todayLabel} · ${selectedTopics.length || "All"} topics`
      );
    } catch (err) {
      setGuideError(err instanceof Error ? err.message : "Could not generate study guide.");
    } finally {
      setGuideLoading(false);
    }
  };

  // --- Quiz ---
  const handleGenerateQuiz = async () => {
    setQuizLoading(true);
    setQuizError(null);
    setQuizSubmitted(false);
    setQuizAnswers({});
    setRemediation("");
    try {
      const res = await fetch("/api/quiz/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          streamTitle: stream.name,
          sourceText: source.extractedText,
          selectedTopics,
          topicQuery: topicQuery.trim() || source.title,
          difficulty: quizDifficulty,
          numQuestions: quizCount,
          userProfile,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Quiz generation failed.");
      setQuizQuestions(Array.isArray(data.questions) ? data.questions : []);
      quizStartRef.current = Date.now();
    } catch (err) {
      setQuizError(err instanceof Error ? err.message : "Could not generate quiz.");
    } finally {
      setQuizLoading(false);
    }
  };

  const correctCount = quizQuestions.reduce((acc, q) => {
    return acc + (quizAnswers[q.id] === q.correctIndex ? 1 : 0);
  }, 0);

  const handleSubmitQuiz = () => {
    if (quizQuestions.length === 0) return;
    setQuizSubmitted(true);
    const pct = Math.round((correctCount / quizQuestions.length) * 100);
    const elapsedMins = Math.max(
      5,
      Math.round((Date.now() - quizStartRef.current) / 60000)
    );
    onRecordHistory(
      `${source.title.slice(0, 32)} quiz (${pct}%)`,
      "quiz",
      `${todayLabel} · ${correctCount}/${quizQuestions.length} correct`,
      pct,
      elapsedMins
    );
  };

  const handleRemediate = async () => {
    const missed = quizQuestions
      .filter((q) => quizAnswers[q.id] !== q.correctIndex)
      .map((q) => ({
        topic: q.topic,
        question: q.question,
        userAnswer:
          quizAnswers[q.id] !== undefined
            ? q.options[quizAnswers[q.id]]
            : "No option selected",
        correctAnswer: q.options[q.correctIndex],
      }));
    if (missed.length === 0) return;

    setRemediating(true);
    setQuizError(null);
    try {
      const res = await fetch("/api/quiz/remediate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          missedItems: missed,
          sourceText: source.extractedText,
          streamTitle: source.title,
          userProfile,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Remediation failed.");
      setRemediation(data.remediation || "");
    } catch (err) {
      setQuizError(err instanceof Error ? err.message : "Could not generate remediation.");
    } finally {
      setRemediating(false);
    }
  };

  // --- Flashcards ---
  const handleGenerateFlashcards = async () => {
    setCardsLoading(true);
    setCardsError(null);
    try {
      const res = await fetch("/api/flashcards/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          streamTitle: stream.name,
          sourceText: source.extractedText,
          selectedTopics,
          topicQuery: topicQuery.trim() || source.title,
          count: cardCount,
          userProfile,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Flashcard generation failed.");
      const cards: FlashcardItem[] = Array.isArray(data.cards) ? data.cards : [];
      setFlashcards(cards);
      setCardIndex(0);
      setCardFlipped(false);
      setShowHint(false);
      onRecordHistory(
        `Flashcard deck (${cards.length} cards)`,
        "flashcards",
        `${todayLabel} · ${source.title.slice(0, 24)}`
      );
    } catch (err) {
      setCardsError(err instanceof Error ? err.message : "Could not generate flashcards.");
    } finally {
      setCardsLoading(false);
    }
  };

  const handleExportAnkiCsv = () => {
    if (flashcards.length === 0) return;
    const escapeCsv = (val: string) => `"${val.replace(/"/g, '""')}"`;
    const rows = flashcards.map((c) =>
      [escapeCsv(c.front), escapeCsv(c.back), escapeCsv(c.topic)].join(",")
    );
    const csv = ["Front,Back,Tags", ...rows].join("\n");
    const slug = stream.shortName.toLowerCase().replace(/\s+/g, "-");
    downloadFile(`mentorax-flashcards-${slug}.csv`, csv, "text/csv;charset=utf-8");
  };

  const currentCard = flashcards[cardIndex] || null;
  const masteredCount = flashcards.filter((c) => c.mastered).length;

  return (
    <section
      id="study-studio"
      className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-5 sm:p-7 flex flex-col gap-6"
    >
      {/* Universal Topic Discovery Bar (Works Without Proper Notes) */}
      <div className="rounded-xl bg-soft-beige/40 dark:bg-dark-surface-container-high border border-deep-mocha/20 p-4 sm:p-5 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-lg text-deep-mocha dark:text-dark-primary" aria-hidden="true">
              travel_explore
            </span>
            <h2 className="font-headline text-lg font-bold text-light-on-surface dark:text-dark-on-surface">
              Find &amp; Explain Any Topic — No Notes Required
            </h2>
          </div>
          <button
            type="button"
            onClick={onOpenProfile}
            className="font-label text-xs font-semibold text-deep-mocha dark:text-dark-primary hover:underline cursor-pointer"
          >
            Tailored for {userProfile.learningLevel} · {userProfile.preferredStyle} →
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleDiscoverTopic();
          }}
          className="flex flex-col sm:flex-row gap-2.5"
        >
          <input
            type="text"
            value={topicQuery}
            onChange={(e) => setTopicQuery(e.target.value)}
            placeholder="Search any topic (e.g. CRISPR gene editing, Black-Scholes model, Transformer attention, Roman Republic)..."
            className="flex-1 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-4 py-2.5 text-sm text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:ring-2 focus:ring-deep-mocha"
          />
          <button
            type="submit"
            disabled={discoveringTopic || !topicQuery.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-full bg-light-primary-container text-light-on-primary-container px-5 py-2.5 font-label text-xs sm:text-sm font-semibold hover:bg-light-primary disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-base" aria-hidden="true">
              {discoveringTopic ? "hourglass_top" : "search"}
            </span>
            <span>{discoveringTopic ? "Researching..." : "Find & Explain Topic"}</span>
          </button>
        </form>

        {discoverError && (
          <div className="rounded-lg bg-light-error-container text-light-on-error-container px-3.5 py-2 text-xs font-semibold">
            {discoverError}
          </div>
        )}
      </div>

      {/* Active Study Source & Ingestion Header */}
      <div className="flex flex-col gap-4 pb-5 border-b border-light-outline-variant/70 dark:border-dark-outline-variant">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono">
              <span>{stream.badge}</span>
              <span aria-hidden="true">·</span>
              <span>
                {source.isCustomUpload
                  ? "Uploaded Notes"
                  : source.isDiscoveredTopic
                    ? "Discovered Topic Pack"
                    : "Stream Starter Pack"}
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{source.topics.length} topics</span>
            </div>
            <h3 className="font-headline text-2xl font-bold text-light-on-surface dark:text-dark-on-surface">
              {source.title}
            </h3>
            <p className="font-body text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-2xl">
              {source.summary}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.txt,.md,.csv,.png,.jpg,.jpeg,.webp"
              onChange={handleFileUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={ingesting}
              className="inline-flex items-center gap-1.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface px-4 py-2 font-label text-xs font-semibold hover:bg-light-surface-container disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-base" aria-hidden="true">
                upload_file
              </span>
              <span>{ingesting ? "Analyzing..." : "Upload PDF / Notes / Image"}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowPasteBox((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface px-4 py-2 font-label text-xs font-semibold hover:bg-light-surface-container cursor-pointer whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-base" aria-hidden="true">
                edit_note
              </span>
              <span>Paste Notes</span>
            </button>

            {(source.isCustomUpload || source.isDiscoveredTopic) && (
              <button
                type="button"
                onClick={() => {
                  onResetSource();
                  setSelectedTopics([]);
                }}
                className="inline-flex items-center gap-1 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant text-light-on-surface-variant px-3.5 py-2 font-label text-xs font-semibold hover:text-light-on-surface cursor-pointer whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-base" aria-hidden="true">
                  restart_alt
                </span>
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {showPasteBox && (
          <form
            onSubmit={handleIngestPaste}
            className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-4 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between">
              <span className="font-title text-sm font-semibold">
                Paste Lecture Notes or Article Text
              </span>
              <button
                type="button"
                onClick={() => setShowPasteBox(false)}
                className="font-label text-xs text-light-on-surface-variant hover:text-light-on-surface cursor-pointer"
              >
                Close
              </button>
            </div>
            <input
              type="text"
              value={pasteTitle}
              onChange={(e) => setPasteTitle(e.target.value)}
              placeholder="Document title (optional)"
              className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-lowest border border-light-outline-variant px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-deep-mocha"
            />
            <textarea
              rows={4}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="Paste syllabus, chapter notes, equations, or essay passages here..."
              className="rounded-md bg-light-surface-container-lowest dark:bg-dark-surface-container-lowest border border-light-outline-variant px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-deep-mocha"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={ingesting || !pasteText.trim()}
                className="rounded-full bg-light-primary-container text-light-on-primary-container px-5 py-2 font-label text-xs font-semibold hover:bg-light-primary disabled:opacity-50 cursor-pointer"
              >
                {ingesting ? "Extracting Topics..." : "Extract Topics & Load Notes"}
              </button>
            </div>
          </form>
        )}

        {ingestError && (
          <div className="rounded-lg bg-light-error-container text-light-on-error-container px-4 py-2.5 text-xs font-semibold">
            {ingestError}
          </div>
        )}

        {/* Interactive Topic Filter Bar */}
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-label text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Topic Scope ({selectedTopics.length === 0 ? "All topics active" : `${selectedTopics.length} selected`})
            </span>
            <form onSubmit={handleAddCustomTopic} className="flex items-center gap-1.5">
              <input
                type="text"
                value={customTopicInput}
                onChange={(e) => setCustomTopicInput(e.target.value)}
                placeholder="Add custom topic..."
                className="rounded-full bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant px-3 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-deep-mocha w-40"
              />
              <button
                type="submit"
                disabled={!customTopicInput.trim()}
                className="rounded-full bg-light-surface-container dark:bg-dark-surface-container-high border border-light-outline-variant px-3 py-1 font-label text-xs font-semibold disabled:opacity-40 cursor-pointer"
              >
                Add
              </button>
            </form>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter study tools by topic">
            <button
              type="button"
              onClick={() => setSelectedTopics([])}
              className={`rounded-full px-3 py-1.5 font-label text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                selectedTopics.length === 0
                  ? "bg-light-primary-container text-light-on-primary-container"
                  : "bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant hover:bg-light-surface-container"
              }`}
            >
              All Topics
            </button>
            {source.topics.map((topic) => {
              const active = selectedTopics.includes(topic);
              return (
                <button
                  key={topic}
                  type="button"
                  onClick={() => toggleTopic(topic)}
                  className={`rounded-full px-3 py-1.5 font-label text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? "bg-light-primary-container text-light-on-primary-container"
                      : "bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant hover:bg-light-surface-container"
                  }`}
                >
                  {topic}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Studio Mode Tabs */}
      <div
        role="tablist"
        aria-label="Study studio modes"
        className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant"
      >
        {(
          [
            { id: "tutor", label: "MentoraX Chat", icon: "chat_bubble" },
            { id: "discover", label: "Topic Explorer", icon: "travel_explore" },
            { id: "guide", label: "Study Guide", icon: "menu_book" },
            { id: "quiz", label: "Adaptive Quiz", icon: "quiz" },
            { id: "flashcards", label: "Flashcards", icon: "style" },
          ] as const
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChangeTab(tab.id)}
              className={`flex-1 min-w-[110px] inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2.5 font-label text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? "bg-light-primary-container text-light-on-primary-container shadow-sm"
                  : "text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high"
              }`}
            >
              <span className="material-symbols-outlined text-base" aria-hidden="true">
                {tab.icon}
              </span>
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: CHATGPT-STYLE MENTORAX CHAT */}
      {activeTab === "tutor" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Saved Conversation Threads Sidebar */}
          <aside className="lg:col-span-3 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-3.5 flex flex-col gap-3">
            <button
              type="button"
              onClick={handleNewChat}
              className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-light-primary-container text-light-on-primary-container px-4 py-2 font-label text-xs font-semibold hover:bg-light-primary cursor-pointer"
            >
              <span className="material-symbols-outlined text-base" aria-hidden="true">
                add
              </span>
              <span>New Chat</span>
            </button>

            <div className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant px-1">
              SAVED CONVERSATIONS
            </div>

            <div className="flex flex-col gap-1.5 max-h-[380px] overflow-y-auto">
              {chatThreads.length === 0 ? (
                <p className="text-xs text-light-on-surface-variant px-1 py-2">
                  Start any conversation — MentoraX saves threads to your account automatically.
                </p>
              ) : (
                chatThreads.map((th) => {
                  const selected = th.id === activeChatId;
                  return (
                    <div
                      key={th.id}
                      onClick={() => handleSelectThread(th)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") handleSelectThread(th);
                      }}
                      className={`group rounded-lg px-3 py-2 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        selected
                          ? "bg-light-secondary-container text-light-on-secondary-container font-semibold"
                          : "hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs truncate">{th.title}</div>
                        <div className="font-mono text-[10px] opacity-70">
                          {th.updatedAtLabel} · {th.messageCount} msgs
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => handleDeleteThread(th.id, e)}
                        aria-label="Delete thread"
                        className="opacity-60 hover:opacity-100 hover:text-light-error cursor-pointer shrink-0"
                      >
                        <span className="material-symbols-outlined text-sm">delete</span>
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </aside>

          {/* Main Chat Thread Window */}
          <div className="lg:col-span-9 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant">
                {(
                  [
                    { id: "direct", label: "Direct Clarity" },
                    { id: "socratic", label: "Socratic Coaching" },
                    { id: "deep", label: "Deep Dive" },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setTutorMode(m.id)}
                    className={`px-3 py-1.5 rounded-md font-label text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      tutorMode === m.id
                        ? "bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface shadow-xs"
                        : "text-light-on-surface-variant dark:text-dark-on-surface-variant"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setUseWebSearch((w) => !w)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-label text-xs font-semibold border cursor-pointer ${
                    useWebSearch
                      ? "bg-light-primary-container text-light-on-primary-container border-light-primary-container"
                      : "bg-light-surface-container-low dark:bg-dark-surface-container border-light-outline-variant"
                  }`}
                >
                  <span className="material-symbols-outlined text-sm" aria-hidden="true">
                    public
                  </span>
                  <span>Web Grounding: {useWebSearch ? "On" : "Off"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setUseSourceNotes((n) => !n)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-label text-xs font-semibold border cursor-pointer ${
                    useSourceNotes
                      ? "bg-light-secondary-container text-light-on-secondary-container border-deep-mocha/30"
                      : "bg-light-surface-container-low dark:bg-dark-surface-container border-light-outline-variant"
                  }`}
                >
                  <span className="material-symbols-outlined text-sm" aria-hidden="true">
                    description
                  </span>
                  <span>Active Pack: {useSourceNotes ? "On" : "Off"}</span>
                </button>
              </div>
            </div>

            <div
              ref={chatScrollRef}
              className="min-h-[340px] max-h-[500px] overflow-y-auto rounded-xl bg-light-surface-container-low/70 dark:bg-dark-surface-container/60 border border-light-outline-variant dark:border-dark-outline-variant p-4 flex flex-col gap-4"
            >
              {loadingThread ? (
                <div className="my-auto text-center text-xs text-light-on-surface-variant">
                  Loading conversation...
                </div>
              ) : messages.length === 0 ? (
                <div className="my-auto flex flex-col items-center text-center gap-3 py-6">
                  <span className="material-symbols-outlined text-3xl text-deep-mocha dark:text-dark-primary" aria-hidden="true">
                    psychology
                  </span>
                  <p className="font-title text-base font-semibold">
                    Hi {userProfile.displayName.split(" ")[0]}, ask MentoraX anything
                  </p>
                  <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-lg">
                    Works just like ChatGPT with live web grounding and your{" "}
                    <strong>{userProfile.learningLevel}</strong> ·{" "}
                    <strong>{userProfile.preferredStyle}</strong> profile—even if you haven&apos;t uploaded any notes.
                  </p>
                  <div className="flex flex-wrap justify-center gap-2 pt-2">
                    {[
                      `Explain ${source.topics[0] || "Quantum Entanglement"} from first principles`,
                      "What is CRISPR-Cas9 and how does gene editing work?",
                      `Give me a personalized practice challenge on ${userProfile.interests?.[0] || stream.shortName}`,
                    ].map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        onClick={() => sendTutorQuestion(suggestion)}
                        className="rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant px-3.5 py-1.5 font-label text-xs hover:bg-light-surface-container cursor-pointer"
                      >
                        {suggestion}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex flex-col gap-1 max-w-[90%] ${
                      m.role === "user" ? "self-end items-end" : "self-start items-start"
                    }`}
                  >
                    <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {m.role === "user"
                        ? userProfile.displayName.split(" ")[0]
                        : `MentoraX (${m.mode})`} · {m.timestamp}
                    </span>
                    <div
                      className={`rounded-xl px-4 py-3 border ${
                        m.role === "user"
                          ? "bg-light-primary-container text-light-on-primary-container border-light-primary-container"
                          : "bg-light-surface-container-lowest dark:bg-dark-surface-container border-light-outline-variant dark:border-dark-outline-variant"
                      }`}
                    >
                      {m.role === "user" ? (
                        <p className="font-body text-sm leading-relaxed">{m.content}</p>
                      ) : (
                        <>
                          <MarkdownView content={m.content} />
                          {m.citations && m.citations.length > 0 && (
                            <div className="mt-3 pt-2.5 border-t border-light-outline-variant/60 flex flex-wrap gap-1.5">
                              <span className="font-mono text-[10px] text-light-on-surface-variant mr-1 self-center">
                                SOURCES:
                              </span>
                              {m.citations.map((cit, ci) => (
                                <a
                                  key={ci}
                                  href={cit.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant px-2.5 py-0.5 text-[11px] font-label text-deep-mocha dark:text-dark-primary hover:underline"
                                >
                                  <span>{cit.title}</span>
                                  <span className="material-symbols-outlined text-[12px]" aria-hidden="true">
                                    open_in_new
                                  </span>
                                </a>
                              ))}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                ))
              )}
              {chatLoading && (
                <div className="self-start rounded-xl px-4 py-3 bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant text-xs font-label text-light-on-surface-variant">
                  MentoraX is researching &amp; personalizing your answer...
                </div>
              )}
            </div>

            {chatError && (
              <div className="rounded-lg bg-light-error-container text-light-on-error-container px-4 py-2.5 text-xs font-semibold">
                {chatError}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendTutorQuestion(chatInput);
              }}
              className="flex flex-col sm:flex-row gap-2.5"
            >
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Ask MentoraX anything — concepts, homework help, research, coding, exam prep..."
                className="flex-1 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-deep-mocha"
              />
              <button
                type="submit"
                disabled={chatLoading || !chatInput.trim()}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-light-primary-container text-light-on-primary-container px-6 py-2.5 font-label text-sm font-semibold hover:bg-light-primary disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <span>Send</span>
                <span className="material-symbols-outlined text-base" aria-hidden="true">
                  send
                </span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TAB 2: TOPIC EXPLORER */}
      {activeTab === "discover" && (
        <div className="flex flex-col gap-5">
          {discoveredExplanation ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="font-mono text-xs text-light-on-surface-variant">
                  AI-RESEARCHED BRIEFING · TAILORED TO {userProfile.learningLevel.toUpperCase()}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => onChangeTab("guide")}
                    className="rounded-full bg-light-surface-container-low border border-light-outline-variant px-3.5 py-1.5 font-label text-xs font-semibold hover:bg-light-surface-container cursor-pointer"
                  >
                    Open Study Guide
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeTab("quiz")}
                    className="rounded-full bg-light-primary-container text-light-on-primary-container px-3.5 py-1.5 font-label text-xs font-semibold hover:bg-light-primary cursor-pointer"
                  >
                    Quiz Me on This Topic
                  </button>
                </div>
              </div>

              <article className="rounded-xl bg-light-surface-container-low/70 dark:bg-dark-surface-container border border-light-outline-variant p-5 sm:p-6">
                <MarkdownView content={discoveredExplanation} />
                {discoveredCitations.length > 0 && (
                  <div className="mt-5 pt-3 border-t border-light-outline-variant flex flex-wrap gap-2">
                    <span className="font-mono text-xs text-light-on-surface-variant self-center">
                      WEB SOURCES:
                    </span>
                    {discoveredCitations.map((cit, i) => (
                      <a
                        key={i}
                        href={cit.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant px-3 py-1 text-xs font-label text-deep-mocha dark:text-dark-primary hover:underline"
                      >
                        <span>{cit.title}</span>
                        <span className="material-symbols-outlined text-xs" aria-hidden="true">
                          open_in_new
                        </span>
                      </a>
                    ))}
                  </div>
                )}
              </article>
            </>
          ) : (
            <div className="rounded-lg border border-dashed border-light-outline-variant p-8 text-center space-y-3">
              <p className="text-sm text-light-on-surface-variant">
                Use the <strong>Find &amp; Explain Any Topic</strong> search bar above to discover and master any subject—even without uploading notes.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {[
                  "Quantum Computing Qubits",
                  "CRISPR-Cas9 Gene Editing",
                  "Keynesian vs Austrian Economics",
                  "How Transformer Models Work",
                ].map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => {
                      setTopicQuery(sample);
                      handleDiscoverTopic(sample);
                    }}
                    className="rounded-full bg-light-surface-container-low border border-light-outline-variant px-3.5 py-1.5 font-label text-xs font-semibold hover:bg-light-surface-container cursor-pointer"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: STUDY GUIDE */}
      {activeTab === "guide" && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="font-body text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Synthesize a personalized study guide for {source.title}, adapted for {userProfile.learningLevel} ({userProfile.explanationDepth}).
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleGenerateGuide}
                disabled={guideLoading}
                className="inline-flex items-center gap-2 rounded-full bg-light-primary-container text-light-on-primary-container px-5 py-2.5 font-label text-xs font-semibold hover:bg-light-primary disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-base" aria-hidden="true">
                  auto_stories
                </span>
                <span>{guideLoading ? "Composing Guide..." : "Generate Study Guide"}</span>
              </button>

              {guideMarkdown && (
                <button
                  type="button"
                  onClick={() =>
                    downloadFile(
                      `${stream.shortName.toLowerCase()}-study-guide.md`,
                      guideMarkdown,
                      "text/markdown;charset=utf-8"
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-full bg-light-surface-container-low border border-light-outline-variant px-4 py-2.5 font-label text-xs font-semibold hover:bg-light-surface-container cursor-pointer whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-base" aria-hidden="true">
                    download
                  </span>
                  <span>Download .md</span>
                </button>
              )}
            </div>
          </div>

          {guideError && (
            <div className="rounded-lg bg-light-error-container text-light-on-error-container px-4 py-2.5 text-xs font-semibold">
              {guideError}
            </div>
          )}

          {guideMarkdown ? (
            <article className="rounded-lg bg-light-surface-container-low/70 dark:bg-dark-surface-container border border-light-outline-variant p-5 sm:p-6">
              <MarkdownView content={guideMarkdown} />
            </article>
          ) : (
            <div className="rounded-lg border border-dashed border-light-outline-variant p-8 text-center text-sm text-light-on-surface-variant">
              Click <strong>Generate Study Guide</strong> to compose a personalized, downloadable study sheet.
            </div>
          )}
        </div>
      )}

      {/* TAB 4: ADAPTIVE QUIZ */}
      {activeTab === "quiz" && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant p-4">
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 font-label text-xs font-semibold">
                <span>Questions: {quizCount}</span>
                <input
                  type="range"
                  min={3}
                  max={10}
                  value={quizCount}
                  onChange={(e) => setQuizCount(Number(e.target.value))}
                  className="accent-deep-mocha w-24 cursor-pointer"
                />
              </label>

              <div className="flex items-center gap-1" role="group" aria-label="Quiz difficulty">
                {(["Easy", "Medium", "Hard"] as QuizDifficulty[]).map((level) => (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setQuizDifficulty(level)}
                    className={`rounded-full px-3 py-1 font-label text-xs font-semibold transition-colors cursor-pointer ${
                      quizDifficulty === level
                        ? "bg-light-primary-container text-light-on-primary-container"
                        : "bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant"
                    }`}
                  >
                    {level}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={handleGenerateQuiz}
              disabled={quizLoading}
              className="inline-flex items-center gap-2 rounded-full bg-light-primary-container text-light-on-primary-container px-5 py-2 font-label text-xs font-semibold hover:bg-light-primary disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-base" aria-hidden="true">
                quiz
              </span>
              <span>{quizLoading ? "Building Quiz..." : "Generate Quiz"}</span>
            </button>
          </div>

          {quizError && (
            <div className="rounded-lg bg-light-error-container text-light-on-error-container px-4 py-2.5 text-xs font-semibold">
              {quizError}
            </div>
          )}

          {quizQuestions.length > 0 ? (
            <div className="flex flex-col gap-4">
              {quizSubmitted && (
                <div className="rounded-lg bg-soft-beige/45 dark:bg-dark-surface-container-high border border-light-outline-variant p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-title text-base font-bold tabular-nums">
                      Score: {correctCount} / {quizQuestions.length} (
                      {Math.round((correctCount / quizQuestions.length) * 100)}%)
                    </p>
                    <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                      {correctCount === quizQuestions.length
                        ? "Complete mastery across every question! Saved to your Profile Dashboard."
                        : "Review missed items below or get personalized remediation from MentoraX."}
                    </p>
                  </div>

                  {correctCount < quizQuestions.length && (
                    <button
                      type="button"
                      onClick={handleRemediate}
                      disabled={remediating}
                      className="inline-flex items-center gap-1.5 rounded-full bg-light-primary-container text-light-on-primary-container px-4 py-2 font-label text-xs font-semibold hover:bg-light-primary disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      <span className="material-symbols-outlined text-base" aria-hidden="true">
                        healing
                      </span>
                      <span>
                        {remediating ? "Preparing Coaching..." : "Remediate Weak Areas"}
                      </span>
                    </button>
                  )}
                </div>
              )}

              {quizQuestions.map((q, idx) => {
                const chosen = quizAnswers[q.id];
                const isCorrect = quizSubmitted && chosen === q.correctIndex;
                return (
                  <article
                    key={q.id}
                    className="rounded-lg bg-light-surface-container-low/70 dark:bg-dark-surface-container border border-light-outline-variant p-4 sm:p-5 flex flex-col gap-3"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs font-mono text-light-on-surface-variant">
                      <span>
                        Question {idx + 1} · {q.topic}
                      </span>
                      {quizSubmitted && (
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            isCorrect
                              ? "text-deep-mocha dark:text-dark-primary"
                              : "text-light-error dark:text-dark-error"
                          }`}
                        >
                          <span className="material-symbols-outlined text-sm" aria-hidden="true">
                            {isCorrect ? "check_circle" : "cancel"}
                          </span>
                          <span>{isCorrect ? "Correct" : "Missed"}</span>
                        </span>
                      )}
                    </div>

                    <h3 className="font-title text-base font-semibold">{q.question}</h3>

                    <div className="grid grid-cols-1 gap-2">
                      {q.options.map((opt, optIdx) => {
                        const selected = chosen === optIdx;
                        const correctOpt = quizSubmitted && optIdx === q.correctIndex;
                        const wrongChosen = quizSubmitted && selected && optIdx !== q.correctIndex;

                        return (
                          <button
                            key={optIdx}
                            type="button"
                            disabled={quizSubmitted}
                            onClick={() =>
                              setQuizAnswers((prev) => ({ ...prev, [q.id]: optIdx }))
                            }
                            className={`text-left rounded-lg px-3.5 py-2.5 border text-sm transition-colors flex items-center gap-2.5 cursor-pointer disabled:cursor-default ${
                              correctOpt
                                ? "bg-light-secondary-container border-deep-mocha text-light-on-secondary-container font-semibold"
                                : wrongChosen
                                  ? "bg-light-error-container border-light-error text-light-on-error-container"
                                  : selected
                                    ? "bg-light-primary-container border-light-primary-container text-light-on-primary-container"
                                    : "bg-light-surface-container-lowest dark:bg-dark-surface-container-lowest border-light-outline-variant hover:bg-light-surface-container"
                            }`}
                          >
                            <span className="font-mono text-xs opacity-75">
                              {String.fromCharCode(65 + optIdx)}.
                            </span>
                            <span>{opt}</span>
                          </button>
                        );
                      })}
                    </div>

                    {quizSubmitted && (
                      <p className="text-xs leading-relaxed text-light-on-surface-variant pt-1 border-t border-light-outline-variant/50">
                        <strong className="text-light-on-surface dark:text-dark-on-surface">
                          Explanation:
                        </strong>{" "}
                        {q.explanation}
                      </p>
                    )}
                  </article>
                );
              })}

              {!quizSubmitted && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleSubmitQuiz}
                    disabled={Object.keys(quizAnswers).length < quizQuestions.length}
                    className="rounded-full bg-light-primary-container text-light-on-primary-container px-6 py-2.5 font-label text-sm font-semibold hover:bg-light-primary disabled:opacity-50 cursor-pointer"
                  >
                    Submit &amp; Grade Quiz ({Object.keys(quizAnswers).length}/{quizQuestions.length})
                  </button>
                </div>
              )}

              {remediation && (
                <article className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant p-5">
                  <h3 className="font-headline text-lg font-bold mb-2">
                    Personalized Remediation Plan
                  </h3>
                  <MarkdownView content={remediation} />
                </article>
              )}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-light-outline-variant p-8 text-center text-sm text-light-on-surface-variant">
              Pick a question count and difficulty, then click <strong>Generate Quiz</strong>.
            </div>
          )}
        </div>
      )}

      {/* TAB 5: FLASHCARDS */}
      {activeTab === "flashcards" && (
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant p-4">
            <label className="flex items-center gap-2 font-label text-xs font-semibold">
              <span>Deck size: {cardCount} cards</span>
              <input
                type="range"
                min={8}
                max={15}
                value={cardCount}
                onChange={(e) => setCardCount(Number(e.target.value))}
                className="accent-deep-mocha w-24 cursor-pointer"
              />
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleGenerateFlashcards}
                disabled={cardsLoading}
                className="inline-flex items-center gap-2 rounded-full bg-light-primary-container text-light-on-primary-container px-5 py-2 font-label text-xs font-semibold hover:bg-light-primary disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-base" aria-hidden="true">
                  style
                </span>
                <span>{cardsLoading ? "Crafting Deck..." : "Generate Flashcards"}</span>
              </button>

              {flashcards.length > 0 && (
                <button
                  type="button"
                  onClick={handleExportAnkiCsv}
                  className="inline-flex items-center gap-1.5 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant px-4 py-2 font-label text-xs font-semibold hover:bg-light-surface-container cursor-pointer whitespace-nowrap"
                >
                  <span className="material-symbols-outlined text-base" aria-hidden="true">
                    download
                  </span>
                  <span>Export Anki CSV</span>
                </button>
              )}
            </div>
          </div>

          {cardsError && (
            <div className="rounded-lg bg-light-error-container text-light-on-error-container px-4 py-2.5 text-xs font-semibold">
              {cardsError}
            </div>
          )}

          {currentCard ? (
            <div className="flex flex-col items-center gap-4">
              <div className="w-full flex items-center justify-between text-xs font-mono text-light-on-surface-variant tabular-nums">
                <span>
                  Card {cardIndex + 1} / {flashcards.length} · {currentCard.topic}
                </span>
                <span>
                  {masteredCount} / {flashcards.length} mastered
                </span>
              </div>

              <div className="w-full max-w-xl perspective-1000">
                <button
                  type="button"
                  onClick={() => setCardFlipped((f) => !f)}
                  className="w-full min-h-[220px] relative transform-style-3d transition-transform duration-300 cursor-pointer text-left"
                  style={{
                    transform: cardFlipped ? "rotateY(180deg)" : "rotateY(0deg)",
                  }}
                >
                  <div className="absolute inset-0 backface-hidden rounded-xl bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant p-6 flex flex-col justify-between">
                    <span className="font-mono text-xs text-deep-mocha dark:text-dark-primary">
                      PROMPT · TAP TO FLIP
                    </span>
                    <p className="font-headline text-xl font-bold leading-snug my-auto py-3">
                      {currentCard.front}
                    </p>
                    <span className="font-label text-xs text-light-on-surface-variant">
                      Topic: {currentCard.topic}
                    </span>
                  </div>

                  <div className="absolute inset-0 backface-hidden rotate-y-180 rounded-xl bg-soft-beige/45 dark:bg-dark-surface-container-high border border-deep-mocha/30 p-6 flex flex-col justify-between">
                    <span className="font-mono text-xs text-deep-mocha dark:text-dark-primary">
                      ANSWER · TAP TO FLIP BACK
                    </span>
                    <p className="font-body text-base leading-relaxed my-auto py-3">
                      {currentCard.back}
                    </p>
                    <span className="font-label text-xs text-light-on-surface-variant">
                      {currentCard.mastered ? "Marked as Mastered" : "Reviewing"}
                    </span>
                  </div>
                </button>
              </div>

              {showHint && currentCard.hint && (
                <p className="text-xs font-body text-light-on-surface-variant bg-light-surface-container-low px-4 py-2 rounded-full border border-light-outline-variant">
                  Hint: {currentCard.hint}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setCardIndex((i) => (i - 1 + flashcards.length) % flashcards.length);
                    setCardFlipped(false);
                    setShowHint(false);
                  }}
                  className="rounded-full bg-light-surface-container-low border border-light-outline-variant px-4 py-2 font-label text-xs font-semibold hover:bg-light-surface-container cursor-pointer"
                >
                  Previous
                </button>

                <button
                  type="button"
                  onClick={() => setShowHint((h) => !h)}
                  className="rounded-full bg-light-surface-container-low border border-light-outline-variant px-4 py-2 font-label text-xs font-semibold hover:bg-light-surface-container cursor-pointer"
                >
                  {showHint ? "Hide Hint" : "Show Hint"}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setFlashcards((prev) =>
                      prev.map((c, idx) =>
                        idx === cardIndex ? { ...c, mastered: !c.mastered } : c
                      )
                    );
                  }}
                  className={`rounded-full px-4 py-2 font-label text-xs font-semibold cursor-pointer ${
                    currentCard.mastered
                      ? "bg-light-secondary-container text-light-on-secondary-container"
                      : "bg-light-primary-container text-light-on-primary-container"
                  }`}
                >
                  {currentCard.mastered ? "Mastered ✓" : "Mark Mastered"}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCardIndex((i) => (i + 1) % flashcards.length);
                    setCardFlipped(false);
                    setShowHint(false);
                  }}
                  className="rounded-full bg-light-surface-container-low border border-light-outline-variant px-4 py-2 font-label text-xs font-semibold hover:bg-light-surface-container cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-light-outline-variant p-8 text-center text-sm text-light-on-surface-variant">
              Select a deck size and click <strong>Generate Flashcards</strong> to practice active recall.
            </div>
          )}
        </div>
      )}
    </section>
  );
};
