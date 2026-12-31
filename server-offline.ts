export interface OfflineProfile {
  displayName?: string;
  learningLevel?: string;
  preferredStyle?: string;
  explanationDepth?: string;
  primaryGoal?: string;
  interests?: string[];
  customInstructions?: string;
}

const STOP_WORDS = new Set([
  "the", "and", "for", "that", "this", "with", "from", "your", "have", "will",
  "into", "about", "there", "their", "which", "would", "could", "should", "been",
  "were", "they", "them", "then", "than", "when", "what", "where", "while", "also",
  "more", "some", "such", "only", "over", "very", "just", "most", "make", "like",
  "does", "each", "many", "much", "both", "between", "through", "during", "before",
  "after", "above", "below", "under", "again", "further", "once", "here", "these",
  "those", "being", "having", "doing", "because", "until", "against", "within",
]);

function splitSentences(text: string): string[] {
  return (text || "")
    .replace(/\r/g, "\n")
    .split(/(?<=[.!?])\s+|\n{2,}/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length >= 25);
}

function extractKeywords(text: string, max = 8): string[] {
  const counts = new Map<string, number>();
  const words = (text || "").match(/\b[A-Za-z][A-Za-z0-9-]{3,}\b/g) || [];
  for (const raw of words) {
    const lower = raw.toLowerCase();
    if (STOP_WORDS.has(lower)) continue;
    counts.set(lower, (counts.get(lower) || 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, max)
    .map(([word]) => word.charAt(0).toUpperCase() + word.slice(1));
}

function extractTopics(text: string, fallbackLabel: string): string[] {
  const headingMatches = (text || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^#{1,3}\s+/.test(line))
    .map((line) => line.replace(/^#{1,3}\s+/, "").trim())
    .filter((line) => line.length >= 3 && line.length <= 60);

  const combined = Array.from(
    new Set([
      ...headingMatches,
      ...extractKeywords(text, 8),
    ])
  ).slice(0, 8);

  if (combined.length >= 3) return combined;

  const base = fallbackLabel || "Core Concepts";
  return Array.from(
    new Set([
      ...combined,
      `${base} Foundations`,
      "Key Mechanisms",
      "Worked Examples",
      "Common Misconceptions",
      "Quick Review",
    ])
  ).slice(0, 6);
}

function findRelevantSentences(text: string, query: string, limit = 4): string[] {
  const sentences = splitSentences(text);
  if (sentences.length === 0) return [];
  const terms = (query || "")
    .toLowerCase()
    .split(/\W+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w));
  if (terms.length === 0) return sentences.slice(0, limit);

  return sentences
    .map((sentence, idx) => {
      const lower = sentence.toLowerCase();
      let score = 0;
      for (const term of terms) {
        if (lower.includes(term)) score += 1;
      }
      return { sentence, idx, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .slice(0, limit)
    .map((item) => item.sentence);
}

function learnerGreeting(profile?: OfflineProfile): string {
  const name = profile?.displayName?.trim();
  return name ? `${name}, ` : "";
}

function offlineNote(feature: string): string {
  return `> **Offline Mode:** Running locally without a Gemini API key. Add \`GEMINI_API_KEY\` to \`.env\` anytime to unlock live AI responses for ${feature}.`;
}

export function offlineIngest(params: {
  fileName?: string;
  textContent?: string;
  streamName?: string;
}) {
  const cleanText = String(params.textContent || "").trim();
  const title = params.fileName
    ? params.fileName.replace(/\.[^.]+$/, "")
    : `${params.streamName || "Study"} Source`;

  if (!cleanText) {
    const fallbackTopics = extractTopics("", title);
    return {
      title,
      summary: `Uploaded "${params.fileName || title}". No readable plain text was attached, so offline mode created starter topic tags (add GEMINI_API_KEY for vision OCR on PDFs/images).`,
      extractedText: `Source file: ${params.fileName || title}\n\nNote: Running in offline mode without GEMINI_API_KEY. Paste text notes directly to extract detailed passages, quizzes, and flashcards offline.`,
      topics: fallbackTopics,
    };
  }

  const sentences = splitSentences(cleanText);
  const summary =
    sentences.slice(0, 2).join(" ") ||
    cleanText.slice(0, 240);

  return {
    title,
    summary,
    extractedText: cleanText,
    topics: extractTopics(cleanText, params.streamName || title),
  };
}

export function offlineExploreTopic(params: {
  query: string;
  streamName?: string;
  userProfile?: OfflineProfile;
}) {
  const topic = params.query.trim();
  const stream = params.streamName || "General Knowledge";
  const subtopics = [
    `${topic}: Overview`,
    "Core Definitions",
    "How It Works",
    "Real-World Applications",
    "Common Misconceptions",
    "Practice & Self-Check",
  ];

  const explanation = [
    offlineNote("web-grounded topic exploration"),
    "",
    `# ${topic}`,
    `*Context: ${stream}*`,
    "",
    `## 1. Intuitive Big Picture`,
    `${learnerGreeting(params.userProfile)}start by treating **${topic}** as a connected system of core rules, inputs, and outcomes rather than isolated facts to memorize.`,
    "",
    `## 2. Core Principles to Master`,
    `- **Definition:** Write a one-sentence plain-English explanation of what *${topic}* is and the problem it solves.`,
    `- **Mechanism:** Break down the main steps, parts, or cause-and-effect relationships in order.`,
    `- **Boundaries:** Identify when the rule applies—and what edge cases or exceptions change the result.`,
    "",
    `## 3. Concrete Study Strategy`,
    `- Create one relatable analogy linking **${topic}** to something you already know.`,
    `- Work through one simple example before attempting a complex variation.`,
    `- Use the **Quiz** and **Flashcards** tabs to test active recall right away.`,
    "",
    `## 4. Common Pitfalls & Key Takeaways`,
    `- Confusing surface terminology with the underlying mechanism.`,
    `- Skipping small worked examples before jumping to harder problems.`,
  ].join("\n");

  return {
    title: topic,
    summary: `Offline study pack for "${topic}" in ${stream}. Includes structured subtopics, principles, and practice prompts.`,
    explanation,
    extractedText: explanation,
    topics: subtopics,
    citations: [],
  };
}

export function offlineTutorChat(params: {
  question: string;
  mode?: string;
  streamTitle?: string;
  sourceTitle?: string;
  sourceText?: string;
  selectedTopics?: string[];
  userProfile?: OfflineProfile;
}) {
  const q = params.question.trim();
  const mode = params.mode || "direct";
  const matches = findRelevantSentences(String(params.sourceText || ""), q, 4);
  const scope =
    Array.isArray(params.selectedTopics) && params.selectedTopics.length > 0
      ? params.selectedTopics.join(", ")
      : params.sourceTitle || params.streamTitle || "your topic";

  const lines: string[] = [offlineNote("AI tutor chat"), ""];

  if (mode === "socratic") {
    lines.push(`### Socratic Check-In on "${q}"`);
    lines.push(`${learnerGreeting(params.userProfile)}let's reason through this step by step within **${scope}**:`);
    if (matches.length > 0) {
      lines.push("", "**Relevant clue from your notes:**");
      lines.push(`> ${matches[0]}`);
    }
    lines.push(
      "",
      "**Guiding question:**",
      `In your own words, what is the *first* principle or cause that connects directly to "${q}"?`
    );
  } else if (mode === "deep") {
    lines.push(`### Deep Dive: ${q}`);
    lines.push(`**Scope:** ${scope}`);
    if (matches.length > 0) {
      lines.push("", "**Key passages from your study material:**");
      for (const m of matches) lines.push(`- ${m}`);
    }
    lines.push(
      "",
      "**Structured Breakdown:**",
      `1. **Core idea:** State the fundamental rule behind *${q}*.`,
      `2. **Mechanism:** Trace how each variable or step affects the outcome.`,
      `3. **Edge case:** Ask what happens at the extremes (zero, maximum, or reversed conditions).`,
      `4. **Self-check:** Explain *${q}* aloud in 2–3 sentences without looking at notes.`
    );
  } else {
    lines.push(`### Quick Guide: ${q}`);
    if (matches.length > 0) {
      lines.push("", "**From your active notes:**");
      for (const m of matches) lines.push(`- ${m}`);
    } else {
      lines.push(
        "",
        `Here's a structured starting point for **${q}** (${scope}):`,
        `- Identify the core definition in one clear sentence.`,
        `- Connect it to one concrete real-world example.`,
        `- Contrast it with a closely related concept so you don't mix them up.`
      );
    }
    lines.push(
      "",
      "**Suggested next step:** Try switching to **Quiz** or **Flashcards** to drill this concept actively."
    );
  }

  return {
    reply: lines.join("\n"),
    citations: [],
  };
}

export function offlineStudyGuide(params: {
  streamTitle?: string;
  sourceTitle?: string;
  sourceText?: string;
  selectedTopics?: string[];
  topicQuery?: string;
  userProfile?: OfflineProfile;
}) {
  const subject =
    String(params.topicQuery || "").trim() ||
    params.sourceTitle ||
    params.streamTitle ||
    "Study Topic";
  const sentences = splitSentences(String(params.sourceText || ""));
  const topics =
    Array.isArray(params.selectedTopics) && params.selectedTopics.length > 0
      ? params.selectedTopics
      : extractTopics(String(params.sourceText || ""), subject);

  const lines: string[] = [
    offlineNote("study guide generation"),
    "",
    `# Study Guide: ${subject}`,
    "",
    `## Personalized Overview`,
    `${learnerGreeting(params.userProfile)}this guide organizes **${subject}** (${params.streamTitle || "General Study"}) into bite-sized concepts you can review and test right away.`,
    "",
    `## Core Principles & Definitions`,
  ];

  if (sentences.length > 0) {
    for (const s of sentences.slice(0, 6)) {
      lines.push(`- ${s}`);
    }
  } else {
    for (const t of topics) {
      lines.push(`- **${t}:** Define the core rule and note why it matters.`);
    }
  }

  lines.push(
    "",
    `## Worked Frameworks / Examples`,
    `- **Step 1 (Identify):** Pinpoint which subtopic from *${topics.slice(0, 3).join(", ")}* applies.`,
    `- **Step 2 (Apply):** Walk through a concrete example step by step.`,
    `- **Step 3 (Verify):** Check whether the result makes intuitive sense.`,
    "",
    `## Common Pitfalls & Misconceptions`,
    `- Relying on passive re-reading instead of testing yourself from memory.`,
    `- Skipping definitions when terms look similar.`,
    "",
    `## Rapid Self-Check Prompts`,
    `1. How would you explain **${subject}** to a beginner in two sentences?`,
    `2. Which subtopic (${topics[0] || subject}) feels least clear right now?`,
    `3. What is one real-world example of **${subject}** in action?`
  );

  return { markdown: lines.join("\n") };
}

export function offlineGenerateQuiz(params: {
  streamTitle?: string;
  sourceText?: string;
  selectedTopics?: string[];
  topicQuery?: string;
  numQuestions?: number;
}) {
  const subject =
    String(params.topicQuery || "").trim() || params.streamTitle || "Core Concepts";
  const count = Math.min(10, Math.max(3, Number(params.numQuestions) || 5));
  const topics =
    Array.isArray(params.selectedTopics) && params.selectedTopics.length > 0
      ? params.selectedTopics
      : extractTopics(String(params.sourceText || ""), subject);
  const sentences = splitSentences(String(params.sourceText || ""));

  const questions = Array.from({ length: count }, (_, idx) => {
    const topic = topics[idx % topics.length] || subject;
    const refSentence = sentences[idx % Math.max(1, sentences.length)];

    if (refSentence) {
      const correct = refSentence.length > 120 ? `${refSentence.slice(0, 117)}...` : refSentence;
      const options = [
        correct,
        `This principle only applies when ${topic} is completely ignored.`,
        `There is no connection between ${topic} and the rest of ${subject}.`,
        `Memorizing terminology alone replaces understanding ${topic}.`,
      ];
      return {
        id: `offline-q-${idx + 1}`,
        topic,
        question: `Which statement best matches your study material on ${topic}?`,
        options,
        correctIndex: 0,
        explanation: `This comes directly from your active notes on ${topic}. (Add GEMINI_API_KEY in .env for AI-authored distractors and deeper quizzes.)`,
      };
    }

    const options = [
      `Explaining the core mechanism of ${topic} and testing it with an example`,
      `Only skimming headings without recalling anything from memory`,
      `Skipping foundational terms and memorizing isolated edge cases`,
      `Avoiding any comparison between ${topic} and related concepts`,
    ];
    return {
      id: `offline-q-${idx + 1}`,
      topic,
      question: `When mastering "${topic}" in ${subject}, which study approach builds the strongest retention?`,
      options,
      correctIndex: 0,
      explanation: `Active recall paired with clear first-principles examples outperforms passive re-reading for ${topic}. (Add GEMINI_API_KEY in .env for custom AI-generated questions.)`,
    };
  });

  return { questions };
}

export function offlineQuizRemediate(params: {
  missedItems?: Array<{
    topic?: string;
    question?: string;
    userAnswer?: string;
    correctAnswer?: string;
  }>;
  streamTitle?: string;
}) {
  const items = Array.isArray(params.missedItems) ? params.missedItems : [];
  const lines = [
    offlineNote("personalized remediation"),
    "",
    `## Targeted Review (${params.streamTitle || "Study Pack"})`,
    "",
  ];
  items.forEach((item, idx) => {
    lines.push(
      `### ${idx + 1}. ${item.topic || "Key Concept"}`,
      `- **Question:** ${item.question || ""}`,
      `- **You chose:** ${item.userAnswer || "—"}`,
      `- **Best answer:** ${item.correctAnswer || "—"}`,
      `- **Fix:** Compare the two options above and note the single key distinction in your own words.`,
      ""
    );
  });
  return { remediation: lines.join("\n") };
}

export function offlineGenerateFlashcards(params: {
  streamTitle?: string;
  sourceText?: string;
  selectedTopics?: string[];
  topicQuery?: string;
  count?: number;
}) {
  const subject =
    String(params.topicQuery || "").trim() || params.streamTitle || "Core Concepts";
  const cardCount = Math.min(15, Math.max(8, Number(params.count) || 10));
  const topics =
    Array.isArray(params.selectedTopics) && params.selectedTopics.length > 0
      ? params.selectedTopics
      : extractTopics(String(params.sourceText || ""), subject);
  const sentences = splitSentences(String(params.sourceText || ""));

  const cards = Array.from({ length: cardCount }, (_, idx) => {
    const topic = topics[idx % topics.length] || subject;
    const refSentence = sentences[idx];
    if (refSentence) {
      return {
        id: `offline-fc-${idx + 1}`,
        topic,
        front: `Recall a key fact from your notes about: ${topic} (#${idx + 1})`,
        back: refSentence,
        hint: `Think about the main idea linked to "${topic}".`,
      };
    }
    return {
      id: `offline-fc-${idx + 1}`,
      topic,
      front: `Explain "${topic}" in ${subject} in your own words.`,
      back: `State the core definition of ${topic}, describe how it works in one sentence, and give one concrete example.`,
      hint: `Start with: "The main purpose of ${topic} is..."`,
    };
  });

  return { cards };
}

export function offlineVoiceEvaluate(params: {
  transcript: string;
  promptQuestion?: string;
  streamTitle?: string;
}) {
  const text = params.transcript.trim();
  const wordCount = text.split(/\s+/).filter(Boolean).length;
  const lower = text.toLowerCase();

  const definedPrinciple =
    wordCount >= 12 ||
    /\b(is|means|refers to|defined as|works by|because|principle|concept|process)\b/.test(lower);
  const connectedExample =
    /\b(example|for instance|such as|like|real[- ]world|analog|imagine|suppose|when you)\b/.test(lower);
  const summarizedTakeaway =
    wordCount >= 25 &&
    /\b(so|therefore|overall|in short|takeaway|main point|ultimately|summary|key)\b/.test(lower);

  const hits = [definedPrinciple, connectedExample, summarizedTakeaway].filter(Boolean).length;
  const scoreLabel =
    hits === 3 ? "Strong (3/3 rubric)" : hits === 2 ? "Developing (2/3 rubric)" : "Starter (1/3 rubric)";

  const missing: string[] = [];
  if (!definedPrinciple) missing.push("state the core definition clearly");
  if (!connectedExample) missing.push("add a concrete real-world example");
  if (!summarizedTakeaway) missing.push("close with a crisp one-sentence takeaway");

  const feedback =
    `Offline rubric check (${wordCount} words in ${params.streamTitle || "your stream"}): ` +
    (missing.length === 0
      ? "Great structure — you defined the principle, connected an example, and wrapped up with a clear takeaway!"
      : `Good start! To strengthen your answer, try to ${missing.join(" and ")}.`) +
    " (Add GEMINI_API_KEY in .env for deep semantic grading.)";

  return {
    scoreLabel,
    definedPrinciple,
    connectedExample,
    summarizedTakeaway,
    feedback,
    followUpPrompt: `Repeat your answer for "${params.promptQuestion || "this concept"}" in under 45 seconds using: Definition → Example → Takeaway.`,
  };
}
