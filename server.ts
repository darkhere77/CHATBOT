import "dotenv/config";
import express from "express";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MODEL_ID = "gemini-helium";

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

async function runWithRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes("429") ||
        msg.includes("503") ||
        msg.includes("UNAVAILABLE") ||
        msg.includes("ECONNRESET");
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 400 * Math.pow(2, attempt - 1)));
    }
  }
  throw lastError;
}

function formatApiError(err: unknown): { status: number; message: string } {
  if (err && typeof err === "object" && "status" in err && typeof (err as { status: unknown }).status === "number") {
    const status = (err as { status: number }).status;
    const message = err instanceof Error ? err.message : "Request failed";
    return { status, message };
  }
  const message = err instanceof Error ? err.message : "Unexpected Gemini API error";
  if (message.includes("API_KEY_INVALID") || message.includes("PERMISSION_DENIED")) {
    return {
      status: 403,
      message: "Gemini API key was rejected or is missing. Verify GEMINI_API_KEY in Settings > Secrets.",
    };
  }
  if (message.includes("RESOURCE_EXHAUSTED") || message.includes("429")) {
    return {
      status: 429,
      message: "Rate limit or quota reached on the Gemini API. Please retry shortly or check quota in Settings > Secrets.",
    };
  }
  return { status: 500, message };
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
    const hasKey = Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== "MY_GEMINI_API_KEY"
    );
    res.json({ ok: true, geminiConfigured: hasKey, model: MODEL_ID });
  });

  // 1. Document Ingestion (Text, PDF, or Image with Vision OCR + Topic Extraction)
  app.post("/api/ingest", async (req, res) => {
    try {
      const { fileName, mimeType, textContent, base64Data, streamName } = req.body ?? {};
      if (!textContent && !base64Data) {
        res.status(400).json({ error: "Provide textContent or base64Data to ingest a study source." });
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
        `1. Extract all readable text, headings, equations, labels, and diagram descriptions cleanly into "extractedText" (preserve technical precision; transcribe handwritten or scanned visuals faithfully if image/PDF).\n` +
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
            "You are an expert academic archivist and visual OCR engine. Extract faithful, complete study text and well-structured topic labels strictly from the provided source.",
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

  // 2. Study Tutor Chat (Direct Answers or Socratic Coaching)
  app.post("/api/tutor/chat", async (req, res) => {
    try {
      const {
        question,
        mode = "direct",
        streamTitle = "General Study",
        sourceText = "",
        selectedTopics = [],
        history = [],
      } = req.body ?? {};

      if (!question || !String(question).trim()) {
        res.status(400).json({ error: "Please enter a question for your study mentor." });
        return;
      }

      const ai = getAiClient();
      const contextSlice = buildContextSlice(String(sourceText), Array.isArray(selectedTopics) ? selectedTopics : []);
      const topicScope =
        Array.isArray(selectedTopics) && selectedTopics.length > 0
          ? `Active topic filter: ${selectedTopics.join(", ")}.`
          : "No single topic filter active; draw from the full active study pack.";

      const modeInstruction =
        mode === "socratic"
          ? "Socratic Coaching Mode: Do NOT immediately hand over the full final answer. Acknowledge what the student got right, surface the core intuition or principle, ask one sharp guiding question or small intermediate step, and offer a subtle hint."
          : "Direct Clarity Mode: Give a crisp, step-by-step explanation grounded in the active study material, include equations or concrete examples where helpful, and highlight 1–2 key takeaways at the end.";

      const systemInstruction =
        `You are Atelier Mentor, an insightful, encouraging academic tutor for ${streamTitle}.\n` +
        `${modeInstruction}\n` +
        `${topicScope}\n` +
        `Ground your reasoning strictly in the provided study source whenever relevant; if a concept goes slightly beyond the source text, explicitly say so.\n\n` +
        `ACTIVE STUDY CONTEXT:\n${contextSlice || "No document uploaded yet — teach clearly using foundational principles of " + streamTitle + "."}`;

      const priorHistoryText = Array.isArray(history) && history.length > 0
        ? history
            .slice(-8)
            .map((m: { role?: string; content?: string }) =>
              `${m.role === "assistant" ? "Mentor" : "Student"}: ${String(m.content || "")}`
            )
            .join("\n\n")
        : "";

      const promptInput = priorHistoryText
        ? `Previous conversation:\n${priorHistoryText}\n\nStudent's new message: ${String(question).trim()}`
        : String(question).trim();

      const interaction = await runWithRetry(() =>
        ai.interactions.create({
          model: MODEL_ID,
          input: promptInput,
          system_instruction: systemInstruction,
          store: false,
        })
      );

      res.json({
        reply: interaction.output_text?.trim() || "I could not generate a response for that question.",
      });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // 3. Structured Study Guide Generator
  app.post("/api/study-guide", async (req, res) => {
    try {
      const {
        streamTitle = "Study Pack",
        sourceTitle = "Active Notes",
        sourceText = "",
        selectedTopics = [],
      } = req.body ?? {};

      const ai = getAiClient();
      const contextSlice = buildContextSlice(String(sourceText), Array.isArray(selectedTopics) ? selectedTopics : []);
      if (!contextSlice) {
        res.status(400).json({ error: "Load a study stream or upload notes before generating a study guide." });
        return;
      }

      const topicLabel =
        Array.isArray(selectedTopics) && selectedTopics.length > 0
          ? selectedTopics.join(", ")
          : "All topics in the source";

      const interaction = await runWithRetry(() =>
        ai.interactions.create({
          model: MODEL_ID,
          input:
            `Create a comprehensive, exam-ready Markdown study guide for "${sourceTitle}" (${streamTitle}).\n` +
            `Focus scope: ${topicLabel}.\n\n` +
            `Include these sections:\n` +
            `## Executive Summary\n` +
            `## Core Principles & Definitions\n` +
            `## Worked Frameworks / Equations\n` +
            `## Common Pitfalls & Misconceptions\n` +
            `## Rapid Self-Check Prompts\n\n` +
            `SOURCE MATERIAL:\n${contextSlice}`,
          system_instruction:
            "You are an academic editor creating crisp, high-signal Markdown study guides. Use clean headings, bullet points, bold key terms, and exact definitions from the source.",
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

  // 4. Adaptive MCQ Quiz Generator
  app.post("/api/quiz/generate", async (req, res) => {
    try {
      const {
        streamTitle = "Study Pack",
        sourceText = "",
        selectedTopics = [],
        difficulty = "Medium",
        numQuestions = 5,
      } = req.body ?? {};

      const ai = getAiClient();
      const contextSlice = buildContextSlice(String(sourceText), Array.isArray(selectedTopics) ? selectedTopics : []);
      if (!contextSlice) {
        res.status(400).json({ error: "Please select or upload study material first." });
        return;
      }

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
          : "Cover the core concepts across the document.";

      const interaction = await runWithRetry(() =>
        ai.interactions.create({
          model: MODEL_ID,
          input:
            `Generate exactly ${count} multiple-choice questions at ${difficulty} difficulty for ${streamTitle}.\n` +
            `${topicFocus}\n` +
            `Each question must have exactly 4 distinct answer options (no "A)" prefixes inside options, just clean choice text) and a zero-based correctIndex (0..3), plus a concise 2-sentence explanation.\n\n` +
            `SOURCE MATERIAL:\n${contextSlice}`,
          system_instruction:
            "You are a precision assessment author. Create unambiguous MCQs with plausible distractors and accurate explanations grounded in the source.",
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
        topic: q.topic || selectedTopics[0] || streamTitle,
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

  // 5. Quiz Remediation for Missed Concepts
  app.post("/api/quiz/remediate", async (req, res) => {
    try {
      const { missedItems = [], sourceText = "", streamTitle = "Study Pack" } = req.body ?? {};
      if (!Array.isArray(missedItems) || missedItems.length === 0) {
        res.status(400).json({ error: "No missed questions provided for remediation." });
        return;
      }

      const ai = getAiClient();
      const contextSlice = buildContextSlice(String(sourceText), [], 12000);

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
            `A student missed these quiz items in ${streamTitle}. Provide targeted remediation in clear Markdown:\n` +
            `- Diagnose why the chosen distractor was tempting\n` +
            `- Rebuild the underlying mental model simply\n` +
            `- End with 1 quick verification check question per missed concept.\n\n` +
            `MISSED ITEMS:\n${summaryList}\n\nSOURCE CONTEXT:\n${contextSlice}`,
          system_instruction:
            "You are a supportive academic coach turning quiz mistakes into durable intuition.",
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

  // 6. Flashcards Generator
  app.post("/api/flashcards/generate", async (req, res) => {
    try {
      const {
        streamTitle = "Study Pack",
        sourceText = "",
        selectedTopics = [],
        count = 10,
      } = req.body ?? {};

      const ai = getAiClient();
      const contextSlice = buildContextSlice(String(sourceText), Array.isArray(selectedTopics) ? selectedTopics : []);
      if (!contextSlice) {
        res.status(400).json({ error: "Please load or upload study material first." });
        return;
      }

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
          : "Distribute cards evenly across the key concepts.";

      const interaction = await runWithRetry(() =>
        ai.interactions.create({
          model: MODEL_ID,
          input:
            `Create ${cardCount} active-recall flashcards for ${streamTitle}.\n` +
            `${topicFocus}\n` +
            `Front: crisp question or concept prompt. Back: concise, accurate answer (1–3 sentences). Hint: short memory cue without giving away the answer.\n\n` +
            `SOURCE MATERIAL:\n${contextSlice}`,
          system_instruction:
            "You are an expert spaced-repetition card designer. Craft atomic, high-yield flashcards.",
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
          topic: c.topic || selectedTopics[0] || streamTitle,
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

  // 7. Oral Voice Assessment Evaluator
  app.post("/api/voice/evaluate", async (req, res) => {
    try {
      const {
        promptQuestion,
        transcript,
        streamTitle = "Study Stream",
        sourceText = "",
      } = req.body ?? {};

      if (!transcript || !String(transcript).trim()) {
        res.status(400).json({ error: "Speak or type your oral explanation before submitting for mentor evaluation." });
        return;
      }

      const ai = getAiClient();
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
            `Evaluate the student's spoken answer for the ${streamTitle} oral assessment.\n\n` +
            `PROMPT QUESTION:\n${String(promptQuestion || "")}\n\n` +
            `STUDENT SPOKEN TRANSCRIPT:\n${String(transcript).trim()}\n\n` +
            (contextSlice ? `REFERENCE NOTES:\n${contextSlice}\n\n` : "") +
            `Grade against 3 rubric criteria:\n` +
            `1. definedPrinciple: Did they define or explain the core principle accurately?\n` +
            `2. connectedExample: Did they connect it to a concrete or real-world example?\n` +
            `3. summarizedTakeaway: Did they close with or articulate a crisp core takeaway?\n` +
            `Provide encouraging, specific coaching feedback in "feedback" (2-4 sentences) and one sharp next-question challenge in "followUpPrompt".`,
          system_instruction:
            "You are Atelier Mentor conducting a supportive yet rigorous oral examination.",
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
    console.log(`Atelier Mentor server running at http://0.0.0.0:${port}`);
  });
}

startServer();
