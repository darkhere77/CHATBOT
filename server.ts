import "dotenv/config";
import express from "express";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";
import {
  offlineExploreTopic,
  offlineGenerateFlashcards,
  offlineGenerateQuiz,
  offlineIngest,
  offlineQuizRemediate,
  offlineStudyGuide,
  offlineTutorChat,
  offlineVoiceEvaluate,
} from "./server-offline.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MODEL_ID = "gemini-helium";

interface UserPersonalizationPayload {
  displayName?: string;
  learningLevel?: string;
  preferredStyle?: string;
  explanationDepth?: string;
  primaryGoal?: string;
  interests?: string[];
  customInstructions?: string;
}

interface CitationLink {
  url: string;
  title: string;
}

function hasGeminiKey(): boolean {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  return Boolean(apiKey && apiKey !== "MY_GEMINI_API_KEY");
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    throw Object.assign(
      new Error("GEMINI_API_KEY is not configured. Please add it in Settings > Secrets."),
      { status: 500 }
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

async function runWithRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isQuotaExhausted =
        msg.includes("exceeded your current quota") || msg.includes("RESOURCE_EXHAUSTED");
      const isTransient =
        !isQuotaExhausted &&
        (msg.includes("503") ||
          msg.includes("UNAVAILABLE") ||
          msg.includes("ECONNRESET"));
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 400 * Math.pow(2, attempt - 1)));
    }
  }
  throw lastError;
}

function formatApiError(err: unknown): { status: number; message: string } {
  const message = err instanceof Error ? err.message : "Unexpected Gemini API error";
  if (message.includes("API_KEY_INVALID") || message.includes("PERMISSION_DENIED")) {
    return {
      status: 403,
      message: "Gemini API key was rejected or is missing. Verify GEMINI_API_KEY in Settings > Secrets.",
    };
  }
  if (
    message.includes("RESOURCE_EXHAUSTED") ||
    message.includes("exceeded your current quota") ||
    message.includes("429")
  ) {
    return {
      status: 429,
      message: "Rate limit or quota reached on the Gemini API. Please retry shortly or check quota in Settings > Secrets.",
    };
  }
  if (err && typeof err === "object" && "status" in err && typeof (err as { status: unknown }).status === "number") {
    return { status: (err as { status: number }).status, message };
  }
  return { status: 500, message };
}

function buildPersonalizationInstruction(profile?: UserPersonalizationPayload): string {
  if (!profile) {
    return "Adapt explanations clearly with helpful examples and structured formatting.";
  }
  const parts: string[] = ["LEARNER PERSONALIZATION PROFILE (tailor your tone, examples, pacing, and depth specifically to this learner):"];
  if (profile.displayName) parts.push(`- Learner Name: ${profile.displayName}`);
  if (profile.learningLevel) parts.push(`- Academic Level: ${profile.learningLevel}`);
  if (profile.preferredStyle) parts.push(`- Preferred Teaching Style: ${profile.preferredStyle}`);
  if (profile.explanationDepth) parts.push(`- Explanation Depth: ${profile.explanationDepth}`);
  if (profile.primaryGoal) parts.push(`- Primary Study Goal: ${profile.primaryGoal}`);
  if (Array.isArray(profile.interests) && profile.interests.length > 0) {
    parts.push(`- Learner Interests (use for relatable analogies when natural): ${profile.interests.join(", ")}`);
  }
  if (profile.customInstructions) {
    parts.push(`- Custom Learner Instructions: ${profile.customInstructions}`);
  }
  return parts.join("\n");
}

function extractUrlCitations(interaction: { steps?: unknown[] }): CitationLink[] {
  const seen = new Set<string>();
  const citations: CitationLink[] = [];
  const steps = Array.isArray(interaction.steps) ? interaction.steps : [];

  for (const step of steps) {
    if (step && typeof step === "object" && (step as { type?: string }).type === "model_output") {
      const content = (step as { content?: unknown[] }).content;
      if (!Array.isArray(content)) continue;
      for (const block of content) {
        if (block && typeof block === "object" && (block as { type?: string }).type === "text") {
          const annotations = (block as { annotations?: unknown[] }).annotations;
          if (!Array.isArray(annotations)) continue;
          for (const ann of annotations) {
            if (
              ann &&
              typeof ann === "object" &&
              (ann as { type?: string }).type === "url_citation" &&
              typeof (ann as { url?: string }).url === "string"
            ) {
              const url = (ann as { url: string }).url;
              if (!seen.has(url) && citations.length < 8) {
                seen.add(url);
                citations.push({
                  url,
                  title:
                    typeof (ann as { title?: string }).title === "string" &&
                    (ann as { title: string }).title.trim()
                      ? (ann as { title: string }).title.trim()
                      : url.replace(/^https?:\/\/(www\.)?/, "").split("/")[0],
                });
              }
            }
          }
        }
      }
    }
  }

  return citations;
}

function buildContextSlice(
  sourceText: string,
  selectedTopics: string[],
  maxChars = 18000
): string {
  const clean = (sourceText || "").trim();
  if (!clean) return "";
  if (clean.length <= maxChars && selectedTopics.length === 0) {
    return clean;
  }

  const paragraphs = clean
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (selectedTopics.length > 0 && paragraphs.length > 1) {
    const lowerTopics = selectedTopics.map((t) => t.toLowerCase());
    const scored = paragraphs.map((p, idx) => {
      const lp = p.toLowerCase();
      let score = 0;
      for (const topic of lowerTopics) {
        if (lp.includes(topic)) {
          score += 3;
        } else {
          const words = topic.split(/\s+/).filter((w) => w.length > 3);
          for (const w of words) {
            if (lp.includes(w)) score += 1;
          }
        }
      }
      return { p, idx, score };
    });

    const prioritized = [...scored]
      .sort((a, b) => b.score - a.score || a.idx - b.idx)
      .slice(0, 28)
      .sort((a, b) => a.idx - b.idx)
      .map((item) => item.p)
      .join("\n\n");

    return prioritized.slice(0, maxChars);
  }

  return clean.slice(0, maxChars);
}

function safeParseJson<T>(raw: string | undefined, fallbackMsg: string): T {
  const text = (raw || "").trim();
  if (!text) {
    throw Object.assign(new Error(fallbackMsg), { status: 502 });
  }
  const cleaned = text
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    throw Object.assign(new Error(`${fallbackMsg} (Invalid structured output)`), { status: 502 });
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "25mb" }));

  app.get("/api/health", (_req, res) => {
    const hasKey = hasGeminiKey();
    res.json({
      ok: true,
      geminiConfigured: hasKey,
      mode: hasKey ? "gemini" : "offline",
      model: MODEL_ID,
      brand: "MentoraX",
    });
  });

  // 1. Document Ingestion (Text, PDF, or Image with Vision OCR + Topic Extraction)
  app.post("/api/ingest", async (req, res) => {
    try {
      const { fileName, mimeType, textContent, base64Data, streamName, userProfile } = req.body ?? {};
      if (!textContent && !base64Data) {
        res.status(400).json({ error: "Provide textContent or base64Data to ingest a study source." });
        return;
      }

      if (!hasGeminiKey()) {
        res.json(offlineIngest({ fileName, textContent, streamName }));
        return;
      }

      const ai = getAiClient();
      const ingestSchema = {
        type: "object",
        properties: {
          title: { type: "string" },
          summary: { type: "string" },
          extractedText: { type: "string" },
          topics: {
            type: "array",
            items: { type: "string" },
          },
        },
        required: ["title", "summary", "extractedText", "topics"],
      };

      const promptText =
        `Analyze this study document${fileName ? ` ("${fileName}")` : ""}${
          streamName ? ` in the ${streamName} stream` : ""
        }.\n` +
        `1. Extract all readable text, headings, equations, labels, and diagram descriptions cleanly into "extractedText".\n` +
        `2. Provide a crisp 2-3 sentence overview in "summary".\n` +
        `3. Identify between 5 and 10 distinct, concrete study topics in "topics" suitable for filtering tutoring, quizzes, and flashcards.\n` +
        `4. Suggest a concise document title in "title".`;

      const inputBlocks: Array<Record<string, unknown>> = [];
      if (base64Data && mimeType) {
        if (mimeType === "application/pdf") {
          inputBlocks.push({
            type: "document",
            mime_type: "application/pdf",
            data: String(base64Data),
          });
        } else if (String(mimeType).startsWith("image/")) {
          inputBlocks.push({
            type: "image",
            mime_type: String(mimeType),
            data: String(base64Data),
          });
        }
      }
      if (textContent) {
        inputBlocks.push({
          type: "text",
          text: `${promptText}\n\n---\nSOURCE TEXT:\n${String(textContent).slice(0, 60000)}`,
        });
      } else {
        inputBlocks.push({ type: "text", text: promptText });
      }

      const interaction = await runWithRetry(() =>
        ai.interactions.create({
          model: MODEL_ID,
          input: inputBlocks as never,
          system_instruction:
            "You are MentoraX, an academic archivist and visual OCR engine. Extract faithful, complete study text and well-structured topic labels strictly from the provided source.\n" +
            buildPersonalizationInstruction(userProfile),
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: ingestSchema,
          },
          store: false,
        })
      );

      const parsed = safeParseJson<{
        title: string;
        summary: string;
        extractedText: string;
        topics: string[];
      }>(interaction.output_text, "Failed to extract document structure");

      const normalizedTopics = Array.from(
        new Set(
          (parsed.topics || [])
            .map((t) => t.trim())
            .filter(Boolean)
            .slice(0, 12)
        )
      );

      res.json({
        title: parsed.title || fileName || "Uploaded Study Source",
        summary: parsed.summary || "",
        extractedText: parsed.extractedText || String(textContent || ""),
        topics: normalizedTopics,
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 2. Discover & Explain ANY Topic (No Notes Required — Grounded via Google Search + Syllabus Synthesis)
  app.post("/api/topics/explore", async (req, res) => {
    try {
      const { query, streamName = "General Knowledge", userProfile } = req.body ?? {};
      const topicQuery = String(query || "").trim();
      if (!topicQuery) {
        res.status(400).json({ error: "Enter any topic or concept you want MentoraX to find and explain." });
        return;
      }

      if (!hasGeminiKey()) {
        res.json(offlineExploreTopic({ query: topicQuery, streamName, userProfile }));
        return;
      }

      const ai = getAiClient();
      const personalization = buildPersonalizationInstruction(userProfile);

      const syllabusSchema = {
        type: "object",
        properties: {
          title: { type: "string" },
          summary: { type: "string" },
          topics: {
            type: "array",
            items: { type: "string" },
          },
          studyPackNotes: { type: "string" },
        },
        required: ["title", "summary", "topics", "studyPackNotes"],
      };

      const [groundedInteraction, structuredInteraction] = await Promise.all([
        runWithRetry(() =>
          ai.interactions.create({
            model: MODEL_ID,
            input:
              `The learner wants to learn about: "${topicQuery}" (context: ${streamName}).\n` +
              `Find authoritative information and deliver a clear, personalized Markdown explanation including:\n` +
              `1. Intuitive Big Picture (why it matters)\n` +
              `2. Core Mechanisms / Principles explained step by step\n` +
              `3. Concrete Real-World Examples or Analogies\n` +
              `4. Common Misconceptions & Key Takeaways`,
            system_instruction:
              `You are MentoraX, an adaptive AI tutor. The user has NOT provided notes, so research and explain this topic clearly from first principles and web search.\n${personalization}`,
            tools: [{ type: "google_search" }],
            store: false,
          })
        ),
        runWithRetry(() =>
          ai.interactions.create({
            model: MODEL_ID,
            input:
              `Create a structured active-learning study pack for the topic "${topicQuery}" tailored to this learner.\n` +
              `Include: a clean title, a 2-sentence summary, 6 to 8 structured subtopics in "topics", and rich reference notes (800-1400 words in Markdown with definitions, formulas/frameworks, examples, and key distinctions) in "studyPackNotes".`,
            system_instruction:
              `You are MentoraX creating a structured curriculum module without requiring uploaded notes.\n${personalization}`,
            response_format: {
              type: "text",
              mime_type: "application/json",
              schema: syllabusSchema,
            },
            store: false,
          })
        ),
      ]);

      const parsed = safeParseJson<{
        title: string;
        summary: string;
        topics: string[];
        studyPackNotes: string;
      }>(structuredInteraction.output_text, "Failed to organize discovered topic");

      const citations = extractUrlCitations(groundedInteraction as unknown as { steps?: unknown[] });
      const explanation =
        groundedInteraction.output_text?.trim() || parsed.studyPackNotes;

      res.json({
        title: parsed.title || topicQuery,
        summary: parsed.summary || "",
        explanation,
        extractedText: `${explanation}\n\n---\n\n${parsed.studyPackNotes || ""}`,
        topics: Array.from(new Set((parsed.topics || []).map((t) => t.trim()).filter(Boolean))).slice(0, 10),
        citations,
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 3. ChatGPT-Style AI Tutor Chat (Works WITH OR WITHOUT Notes + Personalized + Optional Web Search Grounding)
  app.post("/api/tutor/chat", async (req, res) => {
    try {
      const {
        question,
        mode = "direct",
        streamTitle = "General Study",
        sourceTitle = "",
        sourceText = "",
        hasUploadedNotes = false,
        useWebSearch = true,
        selectedTopics = [],
        history = [],
        userProfile,
      } = req.body ?? {};

      if (!question || !String(question).trim()) {
        res.status(400).json({ error: "Please enter a question or message for MentoraX." });
        return;
      }

      if (!hasGeminiKey()) {
        res.json(
          offlineTutorChat({
            question: String(question),
            mode,
            streamTitle,
            sourceTitle,
            sourceText,
            selectedTopics,
            userProfile,
          })
        );
        return;
      }

      const ai = getAiClient();
      const contextSlice = buildContextSlice(
        String(sourceText),
        Array.isArray(selectedTopics) ? selectedTopics : [],
        14000
      );
      const topicScope =
        Array.isArray(selectedTopics) && selectedTopics.length > 0
          ? `Active topic focus: ${selectedTopics.join(", ")}.`
          : "Open topic scope — answer freely across any subject requested by the learner.";

      let modeInstruction =
        "Direct Clarity Mode: Answer like an expert personal tutor (similar to ChatGPT, well-structured with Markdown headings, clear intuition, examples, equations/code if relevant, and 1-2 crisp next-step prompts).";
      if (mode === "socratic") {
        modeInstruction =
          "Socratic Coaching Mode: Acknowledge what the student understands, explain just the key intuition or hint needed right now, and ask 1 sharp guiding question to help them reason to the next step.";
      } else if (mode === "deep") {
        modeInstruction =
          "Deep Dive Mode: Provide a comprehensive, first-principles breakdown covering intuition, formal definitions/mechanics, edge cases, real-world analogies, and a self-check challenge.";
      }

      const personalization = buildPersonalizationInstruction(userProfile);

      const sourceBlock = hasUploadedNotes && contextSlice
        ? `UPLOADED USER STUDY NOTES ("${sourceTitle}"):\n${contextSlice}\n\nNote: Prioritize the user's uploaded notes when answering questions about them, and proactively search/explain missing concepts clearly if the notes are incomplete or the user asks a broader question.`
        : contextSlice
          ? `OPTIONAL STUDY CONTEXT (${sourceTitle || streamTitle}):\n${contextSlice}\n\nNote: Feel free to answer ANY question the user asks—even completely unrelated to these reference notes—and discover/explain new topics thoroughly.`
          : "No notes uploaded. Discover, research, and explain any topic the learner asks clearly from first principles.";

      const systemInstruction =
        `You are MentoraX, a personalized, ChatGPT-class AI study companion and research mentor.\n` +
        `${personalization}\n\n` +
        `${modeInstruction}\n` +
        `${topicScope}\n\n` +
        `${sourceBlock}`;

      const priorHistoryText =
        Array.isArray(history) && history.length > 0
          ? history
              .slice(-10)
              .map((m: { role?: string; content?: string }) =>
                `${m.role === "assistant" ? "MentoraX" : "Learner"}: ${String(m.content || "")}`
              )
              .join("\n\n")
          : "";

      const promptInput = priorHistoryText
        ? `Previous conversation:\n${priorHistoryText}\n\nLearner's new message: ${String(question).trim()}`
        : String(question).trim();

      const interaction = await runWithRetry(() =>
        ai.interactions.create({
          model: MODEL_ID,
          input: promptInput,
          system_instruction: systemInstruction,
          ...(useWebSearch ? { tools: [{ type: "google_search" }] } : {}),
          store: false,
        })
      );

      const citations = useWebSearch
        ? extractUrlCitations(interaction as unknown as { steps?: unknown[] })
        : [];

      res.json({
        reply: interaction.output_text?.trim() || "I could not generate a response for that prompt.",
        citations,
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 4. Personalized Structured Study Guide Generator (Works With Notes OR Any Topic)
  app.post("/api/study-guide", async (req, res) => {
    try {
      const {
        streamTitle = "Study Pack",
        sourceTitle = "Active Topic",
        sourceText = "",
        selectedTopics = [],
        topicQuery = "",
        userProfile,
      } = req.body ?? {};

      if (!hasGeminiKey()) {
        res.json(
          offlineStudyGuide({
            streamTitle,
            sourceTitle,
            sourceText,
            selectedTopics,
            topicQuery,
            userProfile,
          })
        );
        return;
      }

      const ai = getAiClient();
      const contextSlice = buildContextSlice(
        String(sourceText),
        Array.isArray(selectedTopics) ? selectedTopics : []
      );
      const subjectLabel = String(topicQuery || "").trim() || sourceTitle || streamTitle;
      const personalization = buildPersonalizationInstruction(userProfile);

      const topicLabel =
        Array.isArray(selectedTopics) && selectedTopics.length > 0
          ? selectedTopics.join(", ")
          : subjectLabel;

      const interaction = await runWithRetry(() =>
        ai.interactions.create({
          model: MODEL_ID,
          input:
            `Create a comprehensive, personalized Markdown study guide for "${subjectLabel}" (${streamTitle}).\n` +
            `Focus scope: ${topicLabel}.\n\n` +
            `Include these sections:\n` +
            `## Personalized Overview\n` +
            `## Core Principles & Definitions\n` +
            `## Worked Frameworks / Examples\n` +
            `## Common Pitfalls & Misconceptions\n` +
            `## Rapid Self-Check Prompts\n\n` +
            (contextSlice
              ? `REFERENCE MATERIAL:\n${contextSlice}`
              : "No notes were uploaded—synthesize an authoritative, self-contained study guide from first principles."),
          system_instruction:
            `You are MentoraX creating a high-signal Markdown study guide tailored strictly to the learner's needs.\n${personalization}`,
          store: false,
        })
      );

      res.json({
        markdown: interaction.output_text?.trim() || "",
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 5. Personalized Adaptive MCQ Quiz Generator (Works With Notes OR Any Topic)
  app.post("/api/quiz/generate", async (req, res) => {
    try {
      const {
        streamTitle = "Study Pack",
        sourceText = "",
        selectedTopics = [],
        topicQuery = "",
        difficulty = "Medium",
        numQuestions = 5,
        userProfile,
      } = req.body ?? {};

      if (!hasGeminiKey()) {
        res.json(
          offlineGenerateQuiz({
            streamTitle,
            sourceText,
            selectedTopics,
            topicQuery,
            numQuestions,
          })
        );
        return;
      }

      const ai = getAiClient();
      const contextSlice = buildContextSlice(
        String(sourceText),
        Array.isArray(selectedTopics) ? selectedTopics : []
      );
      const subjectLabel = String(topicQuery || "").trim() || streamTitle;
      const personalization = buildPersonalizationInstruction(userProfile);

      const count = Math.min(10, Math.max(3, Number(numQuestions) || 5));
      const quizSchema = {
        type: "object",
        properties: {
          questions: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                topic: { type: "string" },
                question: { type: "string" },
                options: {
                  type: "array",
                  items: { type: "string" },
                },
                correctIndex: { type: "integer" },
                explanation: { type: "string" },
              },
              required: ["id", "topic", "question", "options", "correctIndex", "explanation"],
            },
          },
        },
        required: ["questions"],
      };

      const topicFocus =
        Array.isArray(selectedTopics) && selectedTopics.length > 0
          ? `Focus strictly on: ${selectedTopics.join(", ")}.`
          : `Cover core concepts across ${subjectLabel}.`;

      const interaction = await runWithRetry(() =>
        ai.interactions.create({
          model: MODEL_ID,
          input:
            `Generate exactly ${count} multiple-choice questions at ${difficulty} difficulty for ${subjectLabel}.\n` +
            `${topicFocus}\n` +
            `Each question must have 4 distinct answer options (no "A)" prefixes inside options) and zero-based correctIndex (0..3), plus a personalized 2-sentence explanation.\n\n` +
            (contextSlice
              ? `SOURCE MATERIAL:\n${contextSlice}`
              : `No notes uploaded — craft rigorous questions directly on ${subjectLabel}.`),
          system_instruction:
            `You are MentoraX crafting personalized assessment questions.\n${personalization}`,
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: quizSchema,
          },
          store: false,
        })
      );

      const parsed = safeParseJson<{
        questions: Array<{
          id: string;
          topic: string;
          question: string;
          options: string[];
          correctIndex: number;
          explanation: string;
        }>;
      }>(interaction.output_text, "Failed to generate quiz questions");

      const cleaned = (parsed.questions || []).slice(0, count).map((q, idx) => ({
        id: q.id || `q-${idx + 1}`,
        topic: q.topic || selectedTopics[0] || subjectLabel,
        question: q.question,
        options: Array.isArray(q.options) ? q.options.slice(0, 4) : [],
        correctIndex:
          typeof q.correctIndex === "number" && q.correctIndex >= 0 && q.correctIndex < 4
            ? q.correctIndex
            : 0,
        explanation: q.explanation || "",
      }));

      res.json({ questions: cleaned });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 6. Personalized Quiz Remediation
  app.post("/api/quiz/remediate", async (req, res) => {
    try {
      const { missedItems = [], sourceText = "", streamTitle = "Study Pack", userProfile } = req.body ?? {};
      if (!Array.isArray(missedItems) || missedItems.length === 0) {
        res.status(400).json({ error: "No missed questions provided for remediation." });
        return;
      }

      if (!hasGeminiKey()) {
        res.json(offlineQuizRemediate({ missedItems, streamTitle }));
        return;
      }

      const ai = getAiClient();
      const contextSlice = buildContextSlice(String(sourceText), [], 12000);
      const personalization = buildPersonalizationInstruction(userProfile);

      const summaryList = missedItems
        .map(
          (item: { topic?: string; question?: string; userAnswer?: string; correctAnswer?: string }, i: number) =>
            `${i + 1}. Topic: ${item.topic || streamTitle}\n   Question: ${item.question}\n   Student answered: ${item.userAnswer}\n   Correct answer: ${item.correctAnswer}`
        )
        .join("\n\n");

      const interaction = await runWithRetry(() =>
        ai.interactions.create({
          model: MODEL_ID,
          input:
            `A learner missed these quiz items in ${streamTitle}. Provide targeted, personalized remediation in clear Markdown:\n` +
            `- Diagnose why the chosen distractor was tempting\n` +
            `- Rebuild the underlying mental model using their preferred learning style\n` +
            `- End with 1 quick verification check question per missed concept.\n\n` +
            `MISSED ITEMS:\n${summaryList}` +
            (contextSlice ? `\n\nREFERENCE CONTEXT:\n${contextSlice}` : ""),
          system_instruction:
            `You are MentoraX turning quiz mistakes into durable intuition.\n${personalization}`,
          store: false,
        })
      );

      res.json({
        remediation: interaction.output_text?.trim() || "",
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 7. Personalized Flashcards Generator (Works With Notes OR Any Topic)
  app.post("/api/flashcards/generate", async (req, res) => {
    try {
      const {
        streamTitle = "Study Pack",
        sourceText = "",
        selectedTopics = [],
        topicQuery = "",
        count = 10,
        userProfile,
      } = req.body ?? {};

      if (!hasGeminiKey()) {
        res.json(
          offlineGenerateFlashcards({
            streamTitle,
            sourceText,
            selectedTopics,
            topicQuery,
            count,
          })
        );
        return;
      }

      const ai = getAiClient();
      const contextSlice = buildContextSlice(
        String(sourceText),
        Array.isArray(selectedTopics) ? selectedTopics : []
      );
      const subjectLabel = String(topicQuery || "").trim() || streamTitle;
      const personalization = buildPersonalizationInstruction(userProfile);

      const cardCount = Math.min(15, Math.max(8, Number(count) || 10));
      const flashcardSchema = {
        type: "object",
        properties: {
          cards: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                topic: { type: "string" },
                front: { type: "string" },
                back: { type: "string" },
                hint: { type: "string" },
              },
              required: ["id", "topic", "front", "back", "hint"],
            },
          },
        },
        required: ["cards"],
      };

      const topicFocus =
        Array.isArray(selectedTopics) && selectedTopics.length > 0
          ? `Prioritize topics: ${selectedTopics.join(", ")}.`
          : `Distribute cards evenly across key concepts of ${subjectLabel}.`;

      const interaction = await runWithRetry(() =>
        ai.interactions.create({
          model: MODEL_ID,
          input:
            `Create ${cardCount} active-recall flashcards for ${subjectLabel}.\n` +
            `${topicFocus}\n` +
            `Front: crisp question or concept prompt. Back: concise, accurate answer tailored to the learner (1–3 sentences). Hint: short memory cue without spoiling the answer.\n\n` +
            (contextSlice
              ? `SOURCE MATERIAL:\n${contextSlice}`
              : `No notes uploaded — design cards directly from first-principles mastery of ${subjectLabel}.`),
          system_instruction:
            `You are MentoraX crafting spaced-repetition flashcards.\n${personalization}`,
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: flashcardSchema,
          },
          store: false,
        })
      );

      const parsed = safeParseJson<{
        cards: Array<{ id: string; topic: string; front: string; back: string; hint: string }>;
      }>(interaction.output_text, "Failed to generate flashcards");

      res.json({
        cards: (parsed.cards || []).slice(0, cardCount).map((c, idx) => ({
          id: c.id || `fc-${idx + 1}`,
          topic: c.topic || selectedTopics[0] || subjectLabel,
          front: c.front,
          back: c.back,
          hint: c.hint || "",
        })),
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 8. Personalized Oral Voice Assessment Evaluator
  app.post("/api/voice/evaluate", async (req, res) => {
    try {
      const {
        promptQuestion,
        transcript,
        streamTitle = "Study Stream",
        sourceText = "",
        userProfile,
      } = req.body ?? {};

      if (!transcript || !String(transcript).trim()) {
        res.status(400).json({ error: "Speak or type your oral explanation before submitting for MentoraX evaluation." });
        return;
      }

      if (!hasGeminiKey()) {
        res.json(
          offlineVoiceEvaluate({
            transcript: String(transcript),
            promptQuestion,
            streamTitle,
          })
        );
        return;
      }

      const ai = getAiClient();
      const personalization = buildPersonalizationInstruction(userProfile);
      const evalSchema = {
        type: "object",
        properties: {
          scoreLabel: { type: "string" },
          definedPrinciple: { type: "boolean" },
          connectedExample: { type: "boolean" },
          summarizedTakeaway: { type: "boolean" },
          feedback: { type: "string" },
          followUpPrompt: { type: "string" },
        },
        required: [
          "scoreLabel",
          "definedPrinciple",
          "connectedExample",
          "summarizedTakeaway",
          "feedback",
          "followUpPrompt",
        ],
      };

      const contextSlice = buildContextSlice(String(sourceText), [], 8000);
      const interaction = await runWithRetry(() =>
        ai.interactions.create({
          model: MODEL_ID,
          input:
            `Evaluate the learner's spoken answer for the ${streamTitle} oral assessment.\n\n` +
            `PROMPT QUESTION:\n${String(promptQuestion || "")}\n\n` +
            `LEARNER SPOKEN TRANSCRIPT:\n${String(transcript).trim()}\n\n` +
            (contextSlice ? `REFERENCE NOTES:\n${contextSlice}\n\n` : "") +
            `Grade against 3 rubric criteria:\n` +
            `1. definedPrinciple: Did they define or explain the core principle accurately?\n` +
            `2. connectedExample: Did they connect it to a concrete or real-world example?\n` +
            `3. summarizedTakeaway: Did they close with or articulate a crisp core takeaway?\n` +
            `Provide encouraging, personalized coaching feedback in "feedback" (2-4 sentences) and one tailored next challenge in "followUpPrompt".`,
          system_instruction:
            `You are MentoraX conducting an encouraging yet rigorous oral examination.\n${personalization}`,
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: evalSchema,
          },
          store: false,
        })
      );

      const parsed = safeParseJson<{
        scoreLabel: string;
        definedPrinciple: boolean;
        connectedExample: boolean;
        summarizedTakeaway: boolean;
        feedback: string;
        followUpPrompt: string;
      }>(interaction.output_text, "Failed to evaluate oral response");

      res.json(parsed);
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      const indexFile = path.join(distDir, "index.html");
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send("Build output missing. Run npm run build first.");
      }
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, "0.0.0.0", () => {
    console.log(`MentoraX server running at http://0.0.0.0:${port}`);
  });
}

startServer();
