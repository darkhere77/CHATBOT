export interface LearnerProfile {
  displayName?: string;
  learningLevel?: string;
  preferredStyle?: string;
  explanationDepth?: string;
  primaryGoal?: string;
  interests?: string[];
  customInstructions?: string;
}

export interface CitationLink {
  url: string;
  title: string;
}

interface WikiArticle {
  title: string;
  url: string;
  extract: string;
  sentences: string[];
}

const STOP_WORDS = new Set([
  "the", "and", "for", "that", "this", "with", "from", "your", "have", "will",
  "into", "about", "there", "their", "which", "would", "could", "should", "been",
  "were", "they", "them", "then", "than", "when", "what", "where", "while", "also",
  "more", "some", "such", "only", "over", "very", "just", "most", "make", "like",
  "does", "each", "many", "much", "both", "between", "through", "during", "before",
  "after", "above", "below", "under", "again", "further", "once", "here", "these",
  "those", "being", "having", "doing", "because", "until", "against", "within",
  "explain", "tell", "define", "mean", "meaning", "difference", "works", "work",
  "give", "help", "know", "want", "learn", "teach", "how", "why", "who", "are",
  "simple", "terms", "tiny", "short", "brief", "quick", "easy", "basic", "please",
  "example", "examples", "detail", "details", "step", "steps", "like", "beginner",
]);

function splitSentences(text: string): string[] {
  return (text || "")
    .replace(/\r/g, "\n")
    .split(/(?<=[.!?])\s+|\n{2,}/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length >= 28);
}

function cleanSearchQuery(raw: string): string {
  return (raw || "")
    .replace(/[?!.,;:"'()[\]{}]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w.toLowerCase()))
    .join(" ")
    .trim()
    .slice(0, 120);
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
      `${base} Overview`,
      "Core Principles",
      "Key Mechanisms",
      "Applications & Examples",
      "Common Misconceptions",
      "Practice & Review",
    ])
  ).slice(0, 6);
}

function scoreSentenceMatch(sentence: string, terms: string[]): number {
  const lower = sentence.toLowerCase();
  let score = 0;
  for (const term of terms) {
    if (lower.includes(term)) {
      score += term.length >= 6 ? 2 : 1;
    }
  }
  return score;
}

function findRelevantSentences(text: string, query: string, limit = 5): string[] {
  const sentences = splitSentences(text);
  if (sentences.length === 0) return [];
  const terms = (query || "")
    .toLowerCase()
    .split(/\W+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w));
  if (terms.length === 0) return sentences.slice(0, limit);

  const ranked = sentences
    .map((sentence, idx) => ({
      sentence,
      idx,
      score: scoreSentenceMatch(sentence, terms),
    }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .slice(0, limit)
    .map((item) => item.sentence);

  return ranked.length > 0 ? ranked : sentences.slice(0, Math.min(2, limit));
}

function learnerPrefix(profile?: LearnerProfile): string {
  const name = profile?.displayName?.trim();
  return name ? `${name}, ` : "";
}

function styleTip(profile?: LearnerProfile): string {
  const style = (profile?.preferredStyle || "").toLowerCase();
  if (style.includes("visual")) {
    return "Sketch a quick box-and-arrow diagram of how each part connects.";
  }
  if (style.includes("code") || style.includes("hands") || style.includes("practical")) {
    return "Try implementing or walking through a minimal concrete example step by step.";
  }
  if (style.includes("story") || style.includes("analogy")) {
    return "Anchor this idea to an everyday analogy and test where the analogy breaks down.";
  }
  return "Restate the core rule in one plain sentence, then test it on a fresh example.";
}

// Keyless live knowledge lookup via Wikipedia's public API (no API key required).
async function fetchWikiArticles(query: string, limit = 2): Promise<WikiArticle[]> {
  const cleaned = cleanSearchQuery(query) || query.trim();
  if (!cleaned) return [];

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);

  try {
    const searchUrl =
      `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(cleaned)}` +
      `&format=json&utf8=1&srlimit=${Math.max(1, Math.min(4, limit))}`;
    const searchRes = await fetch(searchUrl, {
      signal: controller.signal,
      headers: { "User-Agent": "MentoraX-StudyApp/1.0 (local study assistant)" },
    });
    if (!searchRes.ok) return [];
    const searchData = (await searchRes.json()) as {
      query?: { search?: Array<{ pageid: number; title: string }> };
    };
    const hits = searchData.query?.search || [];
    if (hits.length === 0) return [];

    const pageIds = hits.map((h) => h.pageid).join("|");
    const extractUrl =
      `https://en.wikipedia.org/w/api.php?action=query&prop=extracts|info&exintro=true&explaintext=true` +
      `&inprop=url&pageids=${pageIds}&format=json&utf8=1`;
    const extractRes = await fetch(extractUrl, {
      signal: controller.signal,
      headers: { "User-Agent": "MentoraX-StudyApp/1.0 (local study assistant)" },
    });
    if (!extractRes.ok) return [];
    const extractData = (await extractRes.json()) as {
      query?: {
        pages?: Record<
          string,
          { pageid: number; title: string; extract?: string; fullurl?: string }
        >;
      };
    };

    const pages = extractData.query?.pages || {};
    const articles: WikiArticle[] = [];
    for (const hit of hits) {
      const page = pages[String(hit.pageid)];
      if (!page || !page.extract?.trim()) continue;
      const cleanExtract = page.extract.replace(/\s+/g, " ").trim();
      const sentences = splitSentences(cleanExtract);
      if (sentences.length === 0) continue;
      articles.push({
        title: page.title,
        url: page.fullurl || `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title)}`,
        extract: cleanExtract,
        sentences,
      });
    }
    return articles;
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

function toCitations(articles: WikiArticle[]): CitationLink[] {
  return articles.map((a) => ({
    url: a.url,
    title: `${a.title} — Wikipedia`,
  }));
}

function shuffleWithSeed<T>(items: T[], seed: number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.abs((seed * 31 + i * 17) % (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function buildFactBasedQuestion(
  sentence: string,
  topic: string,
  _allSentences: string[],
  idx: number,
  subject: string
) {
  const keywords = extractKeywords(sentence, 3);
  const focus = keywords[0] || topic;
  const answer = sentence.length > 140 ? `${sentence.slice(0, 137)}...` : sentence;

  // Build clear contrasting distractors so only one option is factually true.
  const distractors = [
    `${focus} is completely unrelated to ${topic} and never plays a role in ${subject}.`,
    `In ${subject}, ${focus} operates in the exact opposite way and prevents ${topic} from occurring.`,
    `${focus} is only a hypothetical label with no real mechanism or evidence in ${topic}.`,
  ];

  const rawOptions = [answer, ...distractors];
  const options = shuffleWithSeed(rawOptions, idx + sentence.length);
  const correctIndex = options.indexOf(answer);

  return {
    id: `q-${idx + 1}`,
    topic,
    question:
      keywords.length > 0
        ? `Which statement accurately describes **${focus}** in the context of ${topic}?`
        : `Which statement accurately reflects the concept of **${topic}**?`,
    options,
    correctIndex: correctIndex >= 0 ? correctIndex : 0,
    explanation: `Verified fact: ${answer}`,
  };
}

export async function keylessIngest(params: {
  fileName?: string;
  textContent?: string;
  streamName?: string;
}) {
  const cleanText = String(params.textContent || "").trim();
  const title = params.fileName
    ? params.fileName.replace(/\.[^.]+$/, "")
    : `${params.streamName || "Study"} Source`;

  if (!cleanText) {
    const articles = await fetchWikiArticles(title, 1);
    const extracted = articles[0]?.extract || `Source file: ${params.fileName || title}`;
    return {
      title,
      summary:
        articles[0]?.sentences.slice(0, 2).join(" ") ||
        `Uploaded "${params.fileName || title}". Paste plain text notes anytime for direct passage-level quizzes and flashcards.`,
      extractedText: extracted,
      topics: extractTopics(extracted, params.streamName || title),
    };
  }

  const sentences = splitSentences(cleanText);
  return {
    title,
    summary: sentences.slice(0, 2).join(" ") || cleanText.slice(0, 240),
    extractedText: cleanText,
    topics: extractTopics(cleanText, params.streamName || title),
  };
}

export async function keylessExploreTopic(params: {
  query: string;
  streamName?: string;
  userProfile?: LearnerProfile;
}) {
  const topic = params.query.trim();
  const stream = params.streamName || "General Knowledge";
  const articles = await fetchWikiArticles(topic, 2);
  const primary = articles[0];
  const secondary = articles[1];
  const citations = toCitations(articles);

  if (primary) {
    const combinedText = articles.map((a) => `${a.title}\n${a.extract}`).join("\n\n");
    const subtopics = extractTopics(combinedText, primary.title);
    const corePoints = primary.sentences.slice(0, 6);
    const relatedPoints = secondary?.sentences.slice(0, 3) || [];

    const explanation = [
      `# ${primary.title}`,
      `*Context: ${stream}*`,
      "",
      `## Intuitive Big Picture`,
      corePoints.slice(0, 2).join(" "),
      "",
      `## Core Principles & Details`,
      ...corePoints.slice(2).map((s) => `- ${s}`),
      ...(relatedPoints.length > 0
        ? [
            "",
            `## Related Context: ${secondary.title}`,
            ...relatedPoints.map((s) => `- ${s}`),
          ]
        : []),
      "",
      `## How to Master This`,
      `- ${styleTip(params.userProfile)}`,
      `- Switch to **Quiz** or **Flashcards** to drill verified facts from this topic.`,
    ].join("\n");

    return {
      title: primary.title,
      summary: primary.sentences.slice(0, 2).join(" "),
      explanation,
      extractedText: combinedText,
      topics: subtopics,
      citations,
    };
  }

  const subtopics = extractTopics("", topic);
  const explanation = [
    `# ${topic}`,
    `*Context: ${stream}*`,
    "",
    `## Overview`,
    `${learnerPrefix(params.userProfile)}break **${topic}** into its core definition, step-by-step mechanism, and one concrete example.`,
    "",
    `## Study Checklist`,
    `- **Define it:** Write a one-sentence plain-English explanation of *${topic}*.`,
    `- **Trace how it works:** List the key inputs, steps, and outcomes.`,
    `- **Test it:** Work through one simple example and check edge cases.`,
    `- ${styleTip(params.userProfile)}`,
  ].join("\n");

  return {
    title: topic,
    summary: `Structured study pack for "${topic}" in ${stream}.`,
    explanation,
    extractedText: explanation,
    topics: subtopics,
    citations: [],
  };
}

export async function keylessTutorChat(params: {
  question: string;
  mode?: string;
  streamTitle?: string;
  sourceTitle?: string;
  sourceText?: string;
  hasUploadedNotes?: boolean;
  useWebSearch?: boolean;
  selectedTopics?: string[];
  userProfile?: LearnerProfile;
}) {
  const q = params.question.trim();
  const mode = params.mode || "direct";
  const noteMatches = findRelevantSentences(String(params.sourceText || ""), q, 4);
  const shouldSearch = params.useWebSearch !== false;
  const articles = shouldSearch ? await fetchWikiArticles(q, 2) : [];
  const citations = toCitations(articles);
  const primary = articles[0];
  const secondary = articles[1];
  const scope =
    Array.isArray(params.selectedTopics) && params.selectedTopics.length > 0
      ? params.selectedTopics.join(", ")
      : params.sourceTitle || params.streamTitle || "General Study";

  const lines: string[] = [];

  if (mode === "socratic") {
    lines.push(`### Socratic Coaching: ${primary?.title || q}`);
    if (primary) {
      lines.push("", `**Key foundation to consider:**`, `> ${primary.sentences[0]}`);
    } else if (noteMatches.length > 0) {
      lines.push("", `**Clue from your notes:**`, `> ${noteMatches[0]}`);
    }
    lines.push(
      "",
      `**Think through this step:**`,
      `${learnerPrefix(params.userProfile)}using that idea within **${scope}**, how would you explain in your own words *why* it behaves that way or what happens if a key condition changes?`
    );
  } else if (mode === "deep") {
    lines.push(`### Deep Dive: ${primary?.title || q}`);
    if (primary) {
      lines.push("", `**1. Core Definition & Big Picture**`, primary.sentences.slice(0, 2).join(" "));
      if (primary.sentences.length > 2) {
        lines.push("", `**2. Detailed Mechanisms & Context**`);
        for (const s of primary.sentences.slice(2, 7)) {
          lines.push(`- ${s}`);
        }
      }
      if (secondary) {
        lines.push("", `**3. Connected Concept — ${secondary.title}**`);
        lines.push(secondary.sentences.slice(0, 2).join(" "));
      }
    }
    if (params.hasUploadedNotes && noteMatches.length > 0) {
      lines.push("", `**From Your Uploaded Notes (${params.sourceTitle || "Notes"})**`);
      for (const m of noteMatches) lines.push(`- ${m}`);
    }
    if (!primary && noteMatches.length === 0) {
      lines.push(
        "",
        `Start by decomposing **${q}** into its definition, cause-and-effect steps, boundary conditions, and one concrete example.`
      );
    }
    lines.push("", `**Self-Check:** ${styleTip(params.userProfile)}`);
  } else {
    // Direct Clarity Mode
    if (primary) {
      lines.push(`### ${primary.title}`);
      lines.push("", primary.sentences.slice(0, 3).join(" "));
      if (primary.sentences.length > 3) {
        lines.push("", `**Key Points**`);
        for (const s of primary.sentences.slice(3, 6)) {
          lines.push(`- ${s}`);
        }
      }
      if (secondary && secondary.title !== primary.title) {
        lines.push("", `**Related:** *${secondary.title}* — ${secondary.sentences[0]}`);
      }
    } else if (noteMatches.length > 0) {
      lines.push(`### Answer from Your Notes`);
      for (const m of noteMatches) lines.push(`- ${m}`);
    } else {
      lines.push(
        `### ${q}`,
        "",
        `Here's a crisp framework to understand **${q}** (${scope}):`,
        `- **Core definition:** Identify what it is and the exact problem it solves.`,
        `- **Key mechanism:** Trace the main steps or relationships in order.`,
        `- **Example:** Ground it in one concrete case you can recall easily.`
      );
    }

    if (primary && params.hasUploadedNotes && noteMatches.length > 0) {
      lines.push("", `**From Your Notes (${params.sourceTitle || "Notes"})**`);
      for (const m of noteMatches.slice(0, 2)) lines.push(`- ${m}`);
    }

    lines.push("", `**Next step:** ${styleTip(params.userProfile)}`);
  }

  return {
    reply: lines.join("\n"),
    citations,
  };
}

export async function keylessStudyGuide(params: {
  streamTitle?: string;
  sourceTitle?: string;
  sourceText?: string;
  selectedTopics?: string[];
  topicQuery?: string;
  userProfile?: LearnerProfile;
}) {
  const subject =
    String(params.topicQuery || "").trim() ||
    params.sourceTitle ||
    params.streamTitle ||
    "Study Topic";
  const noteSentences = splitSentences(String(params.sourceText || ""));
  const articles =
    noteSentences.length < 4 ? await fetchWikiArticles(subject, 2) : [];
  const primary = articles[0];
  const combinedSentences = [
    ...noteSentences,
    ...(primary?.sentences || []),
  ];
  const topics =
    Array.isArray(params.selectedTopics) && params.selectedTopics.length > 0
      ? params.selectedTopics
      : extractTopics(combinedSentences.join(" "), subject);

  const lines: string[] = [
    `# Study Guide: ${primary?.title || subject}`,
    "",
    `## Personalized Overview`,
    combinedSentences.length >= 2
      ? combinedSentences.slice(0, 2).join(" ")
      : `${learnerPrefix(params.userProfile)}this guide breaks **${subject}** (${params.streamTitle || "General Study"}) into clear, testable core concepts.`,
    "",
    `## Core Principles & Definitions`,
  ];

  if (combinedSentences.length > 0) {
    for (const s of combinedSentences.slice(0, 6)) {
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
    `- **Step 1 (Identify):** Match the problem to the relevant subtopic (${topics.slice(0, 3).join(", ")}).`,
    `- **Step 2 (Apply):** Trace one concrete example using the principles above.`,
    `- **Step 3 (Verify):** Check edge cases and restate the outcome simply.`,
    `- **Study tip:** ${styleTip(params.userProfile)}`,
    "",
    `## Common Pitfalls & Misconceptions`,
    `- Mixing up closely related definitions instead of contrasting them side by side.`,
    `- Re-reading passively without recalling answers from memory first.`,
    "",
    `## Rapid Self-Check Prompts`,
    `1. Explain **${primary?.title || subject}** in two plain sentences without looking at notes.`,
    `2. Which principle from *${topics[0] || subject}* connects to a real-world example?`,
    `3. What is the single easiest mistake to make on this topic?`
  );

  return { markdown: lines.join("\n") };
}

export async function keylessGenerateQuiz(params: {
  streamTitle?: string;
  sourceText?: string;
  selectedTopics?: string[];
  topicQuery?: string;
  numQuestions?: number;
}) {
  const subject =
    String(params.topicQuery || "").trim() || params.streamTitle || "Core Concepts";
  const count = Math.min(10, Math.max(3, Number(params.numQuestions) || 5));

  let sourceSentences = splitSentences(String(params.sourceText || ""));
  if (sourceSentences.length < count) {
    const articles = await fetchWikiArticles(subject, 2);
    const wikiSentences = articles.flatMap((a) => a.sentences);
    sourceSentences = Array.from(new Set([...sourceSentences, ...wikiSentences]));
  }

  const topics =
    Array.isArray(params.selectedTopics) && params.selectedTopics.length > 0
      ? params.selectedTopics
      : extractTopics(sourceSentences.join(" "), subject);

  const questions = Array.from({ length: count }, (_, idx) => {
    const topic = topics[idx % topics.length] || subject;
    const sentence = sourceSentences[idx % Math.max(1, sourceSentences.length)];
    if (sentence) {
      return buildFactBasedQuestion(sentence, topic, sourceSentences, idx, subject);
    }

    const rawOptions = [
      `Explaining the core mechanism of ${topic} and verifying it with an example`,
      `Only skimming headings without recalling concepts from memory`,
      `Skipping definitions and memorizing isolated exceptions`,
      `Avoiding any comparison between ${topic} and related ideas`,
    ];
    const options = shuffleWithSeed(rawOptions, idx + 3);
    return {
      id: `q-${idx + 1}`,
      topic,
      question: `When mastering "${topic}" in ${subject}, which approach builds the strongest understanding?`,
      options,
      correctIndex: options.indexOf(rawOptions[0]),
      explanation: `Active recall paired with clear definitions and concrete examples builds durable mastery of ${topic}.`,
    };
  });

  return { questions };
}

export function keylessQuizRemediate(params: {
  missedItems?: Array<{
    topic?: string;
    question?: string;
    userAnswer?: string;
    correctAnswer?: string;
  }>;
  streamTitle?: string;
}) {
  const items = Array.isArray(params.missedItems) ? params.missedItems : [];
  const lines = [`## Targeted Review (${params.streamTitle || "Study Pack"})`, ""];
  items.forEach((item, idx) => {
    lines.push(
      `### ${idx + 1}. ${item.topic || "Key Concept"}`,
      `- **Question:** ${item.question || ""}`,
      `- **Your choice:** ${item.userAnswer || "—"}`,
      `- **Correct answer:** ${item.correctAnswer || "—"}`,
      `- **Why to review:** Compare your choice against the verified fact above and write a one-line distinction in your own words.`,
      `- **Quick check:** Without looking back, state the true statement for **${item.topic || "this concept"}**.`,
      ""
    );
  });
  return { remediation: lines.join("\n") };
}

export async function keylessGenerateFlashcards(params: {
  streamTitle?: string;
  sourceText?: string;
  selectedTopics?: string[];
  topicQuery?: string;
  count?: number;
}) {
  const subject =
    String(params.topicQuery || "").trim() || params.streamTitle || "Core Concepts";
  const cardCount = Math.min(15, Math.max(8, Number(params.count) || 10));

  let sourceSentences = splitSentences(String(params.sourceText || ""));
  if (sourceSentences.length < cardCount) {
    const articles = await fetchWikiArticles(subject, 2);
    const wikiSentences = articles.flatMap((a) => a.sentences);
    sourceSentences = Array.from(new Set([...sourceSentences, ...wikiSentences]));
  }

  const topics =
    Array.isArray(params.selectedTopics) && params.selectedTopics.length > 0
      ? params.selectedTopics
      : extractTopics(sourceSentences.join(" "), subject);

  const cards = Array.from({ length: cardCount }, (_, idx) => {
    const topic = topics[idx % topics.length] || subject;
    const sentence = sourceSentences[idx % Math.max(1, sourceSentences.length)];
    if (sentence) {
      const keywords = extractKeywords(sentence, 2);
      const focusTerm = keywords[0] || topic;
      return {
        id: `fc-${idx + 1}`,
        topic,
        front: `What is the key fact about **${focusTerm}** in ${topic}?`,
        back: sentence,
        hint: `Recall how "${focusTerm}" connects to ${topic}.`,
      };
    }
    return {
      id: `fc-${idx + 1}`,
      topic,
      front: `Explain "${topic}" in ${subject} in your own words.`,
      back: `State the core definition of ${topic}, how it works in one sentence, and one real-world example.`,
      hint: `Start with: "The main purpose of ${topic} is..."`,
    };
  });

  return { cards };
}

export function keylessVoiceEvaluate(params: {
  transcript: string;
  promptQuestion?: string;
  streamTitle?: string;
  sourceText?: string;
}) {
  const text = params.transcript.trim();
  const wordCount = text.split(/\s+/).filter(Boolean).length;
  const lower = text.toLowerCase();

  const refKeywords = extractKeywords(`${params.promptQuestion || ""} ${params.sourceText || ""}`, 10).map((k) =>
    k.toLowerCase()
  );
  const matchedKeywords = refKeywords.filter((kw) => lower.includes(kw));

  const definedPrinciple =
    wordCount >= 12 ||
    matchedKeywords.length >= 2 ||
    /\b(is|means|refers to|defined as|works by|because|principle|concept|process)\b/.test(lower);
  const connectedExample =
    /\b(example|for instance|such as|like|real[- ]world|analog|imagine|suppose|when you)\b/.test(lower);
  const summarizedTakeaway =
    wordCount >= 22 &&
    /\b(so|therefore|overall|in short|takeaway|main point|ultimately|summary|key|means)\b/.test(lower);

  const hits = [definedPrinciple, connectedExample, summarizedTakeaway].filter(Boolean).length;
  const scoreLabel =
    hits === 3
      ? "Mastery (3/3 rubric)"
      : hits === 2
        ? "Developing (2/3 rubric)"
        : "Starter (1/3 rubric)";

  const missing: string[] = [];
  if (!definedPrinciple) missing.push("state the core definition clearly");
  if (!connectedExample) missing.push("add a concrete real-world example");
  if (!summarizedTakeaway) missing.push("close with a crisp one-sentence takeaway");

  const coverageNote =
    matchedKeywords.length > 0
      ? ` Key concepts mentioned: ${matchedKeywords.slice(0, 4).join(", ")}.`
      : "";

  const feedback =
    (missing.length === 0
      ? `Strong answer (${wordCount} words)! You clearly defined the principle, connected a concrete example, and summarized the key takeaway.`
      : `Good response (${wordCount} words). To make it even stronger, try to ${missing.join(" and ")}.`) +
    coverageNote;

  return {
    scoreLabel,
    definedPrinciple,
    connectedExample,
    summarizedTakeaway,
    feedback,
    followUpPrompt: `Deliver a crisp 30-second answer to "${params.promptQuestion || "this concept"}" following: Definition → Example → Takeaway.`,
  };
}
