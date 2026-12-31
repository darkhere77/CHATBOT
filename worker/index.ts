import {
  keylessExploreTopic,
  keylessGenerateFlashcards,
  keylessGenerateQuiz,
  keylessIngest,
  keylessQuizRemediate,
  keylessStudyGuide,
  keylessTutorChat,
  keylessVoiceEvaluate,
  type LearnerProfile,
} from "../server-offline.ts";

interface AiBinding {
  run: (
    model: string,
    inputs: {
      messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
      max_tokens?: number;
      temperature?: number;
    }
  ) => Promise<{ response?: string }>;
}

interface AssetsBinding {
  fetch: (request: Request) => Promise<Response>;
}

export interface Env {
  AI?: AiBinding;
  ASSETS: AssetsBinding;
}

const AI_MODEL = "@cf/meta/llama-3.1-8b-instruct";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function profileInstructions(profile?: LearnerProfile): string {
  if (!profile) return "Adapt explanations clearly with helpful examples and Markdown formatting.";
  const lines = ["Learner profile:"];
  if (profile.displayName) lines.push(`- Name: ${profile.displayName}`);
  if (profile.learningLevel) lines.push(`- Level: ${profile.learningLevel}`);
  if (profile.preferredStyle) lines.push(`- Preferred style: ${profile.preferredStyle}`);
  if (profile.explanationDepth) lines.push(`- Depth: ${profile.explanationDepth}`);
  if (profile.primaryGoal) lines.push(`- Goal: ${profile.primaryGoal}`);
  if (Array.isArray(profile.interests) && profile.interests.length > 0) {
    lines.push(`- Interests: ${profile.interests.join(", ")}`);
  }
  if (profile.customInstructions) lines.push(`- Custom instructions: ${profile.customInstructions}`);
  return lines.join("\n");
}

function parseJsonFromAi<T>(raw: string | undefined): T | null {
  if (!raw) return null;
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function runAi(
  env: Env,
  system: string,
  messages: Array<{ role: "user" | "assistant"; content: string }>,
  maxTokens = 900,
  temperature = 0.4
): Promise<string | null> {
  if (!env.AI) return null;
  const models = [AI_MODEL, "@cf/meta/llama-3.1-8b-instruct-fast", "@cf/meta/llama-3.2-3b-instruct"];
  for (const model of models) {
    try {
      const result = await env.AI.run(model, {
        messages: [{ role: "system", content: system }, ...messages],
        max_tokens: maxTokens,
        temperature,
      });
      const text = result?.response?.trim();
      if (text) return text;
    } catch (err) {
      console.error(`Workers AI error (${model}):`, err instanceof Error ? err.message : String(err));
    }
  }
  return null;
}

async function handleApi(request: Request, env: Env, pathname: string): Promise<Response> {
  if (pathname === "/api/health" && request.method === "GET") {
    return json({
      ok: true,
      mode: env.AI ? "cloudflare-workers-ai" : "keyless",
      model: env.AI ? AI_MODEL : "MentoraX Knowledge Engine",
      brand: "MentoraX",
    });
  }

  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  try {
    // 1. Document Ingestion
    if (pathname === "/api/ingest") {
      const { fileName, textContent, base64Data, streamName } = body;
      if (!textContent && !base64Data) {
        return json({ error: "Provide textContent or base64Data to ingest a study source." }, 400);
      }
      const fallback = await keylessIngest({
        fileName: fileName ? String(fileName) : undefined,
        textContent: textContent ? String(textContent) : undefined,
        streamName: streamName ? String(streamName) : undefined,
      });

      if (textContent && env.AI) {
        const aiText = await runAi(
          env,
          'Return ONLY valid JSON with keys: {"title": string, "summary": string, "topics": string[]}. Extract 5-8 concise study topics.',
          [{ role: "user", content: String(textContent).slice(0, 6000) }],
          450,
          0.2
        );
        const parsed = parseJsonFromAi<{ title?: string; summary?: string; topics?: string[] }>(aiText ?? undefined);
        if (parsed?.summary && Array.isArray(parsed.topics) && parsed.topics.length > 0) {
          return json({
            title: parsed.title || fallback.title,
            summary: parsed.summary,
            extractedText: fallback.extractedText,
            topics: Array.from(new Set(parsed.topics.map((t) => t.trim()).filter(Boolean))).slice(0, 10),
          });
        }
      }
      return json(fallback);
    }

    // 2. Discover & Explain ANY Topic (Workers AI + Wikipedia Grounding)
    if (pathname === "/api/topics/explore") {
      const topicQuery = String(body.query || "").trim();
      const streamName = String(body.streamName || "General Knowledge");
      const userProfile = body.userProfile as LearnerProfile | undefined;
      if (!topicQuery) {
        return json({ error: "Enter any topic or concept you want MentoraX to find and explain." }, 400);
      }

      const grounded = await keylessExploreTopic({ query: topicQuery, streamName, userProfile });
      const aiExplanation = await runAi(
        env,
        `You are MentoraX, an accurate, friendly AI tutor. Use the provided reference facts to give a clear, accurate Markdown explanation covering: (1) Big Picture, (2) Core Principles step-by-step, (3) Concrete Example/Analogy, (4) Common Misconceptions & Key Takeaways.\n${profileInstructions(userProfile)}`,
        [
          {
            role: "user",
            content: `Topic: "${topicQuery}" (context: ${streamName}).\n\nVerified reference context:\n${grounded.extractedText.slice(0, 3500)}`,
          },
        ],
        1000,
        0.4
      );

      return json({
        ...grounded,
        explanation: aiExplanation || grounded.explanation,
        extractedText: aiExplanation ? `${aiExplanation}\n\n---\n\n${grounded.extractedText}` : grounded.extractedText,
      });
    }

    // 3. AI Chatbot Tutor (Conversational Workers AI + Notes + Wikipedia Citations)
    if (pathname === "/api/tutor/chat") {
      const question = String(body.question || "").trim();
      if (!question) {
        return json({ error: "Please enter a question or message for MentoraX." }, 400);
      }
      const mode = String(body.mode || "direct");
      const streamTitle = String(body.streamTitle || "General Study");
      const sourceTitle = String(body.sourceTitle || "");
      const sourceText = String(body.sourceText || "");
      const hasUploadedNotes = Boolean(body.hasUploadedNotes);
      const useWebSearch = body.useWebSearch !== false;
      const selectedTopics = Array.isArray(body.selectedTopics) ? body.selectedTopics.map(String) : [];
      const history = Array.isArray(body.history) ? body.history : [];
      const userProfile = body.userProfile as LearnerProfile | undefined;

      const grounded = await keylessTutorChat({
        question,
        mode,
        streamTitle,
        sourceTitle,
        sourceText,
        hasUploadedNotes,
        useWebSearch,
        selectedTopics,
        userProfile,
      });

      const modeInstruction =
        mode === "socratic"
          ? "Socratic Mode: Give a brief hint and ask 1 sharp guiding question to help the student reason to the answer."
          : mode === "deep"
            ? "Deep Dive Mode: Give a thorough first-principles breakdown with definitions, mechanics, edge cases, and a self-check."
            : "Direct Clarity Mode: Answer naturally like ChatGPT — accurate, concise, well-formatted Markdown with examples and 1 next-step prompt.";

      const chatMessages: Array<{ role: "user" | "assistant"; content: string }> = history
        .slice(-8)
        .map((m: { role?: string; content?: string }) => ({
          role: m.role === "assistant" ? ("assistant" as const) : ("user" as const),
          content: String(m.content || ""),
        }));

      const contextNote = [
        sourceText ? `Study notes (${sourceTitle || streamTitle}):\n${sourceText.slice(0, 3000)}` : "",
        grounded.reply ? `Reference facts:\n${grounded.reply.slice(0, 2000)}` : "",
      ]
        .filter(Boolean)
        .join("\n\n");

      chatMessages.push({
        role: "user",
        content: contextNote
          ? `${question}\n\n[Internal reference to ground accuracy — do not mention this bracketed note:]\n${contextNote}`
          : question,
      });

      const aiReply = await runAi(
        env,
        `You are MentoraX, a smart, conversational AI study mentor. Be accurate, warm, and natural.\n${modeInstruction}\n${profileInstructions(userProfile)}`,
        chatMessages,
        900,
        0.45
      );

      return json({
        reply: aiReply || grounded.reply,
        citations: grounded.citations,
      });
    }

    // 4. Study Guide Generator
    if (pathname === "/api/study-guide") {
      const streamTitle = String(body.streamTitle || "Study Pack");
      const sourceTitle = String(body.sourceTitle || "Active Topic");
      const sourceText = String(body.sourceText || "");
      const selectedTopics = Array.isArray(body.selectedTopics) ? body.selectedTopics.map(String) : [];
      const topicQuery = String(body.topicQuery || "");
      const userProfile = body.userProfile as LearnerProfile | undefined;

      const fallback = await keylessStudyGuide({
        streamTitle,
        sourceTitle,
        sourceText,
        selectedTopics,
        topicQuery,
        userProfile,
      });

      const subject = topicQuery.trim() || sourceTitle || streamTitle;
      const aiGuide = await runAi(
        env,
        `You are MentoraX writing a crisp, accurate Markdown study guide with sections: ## Personalized Overview, ## Core Principles & Definitions, ## Worked Frameworks / Examples, ## Common Pitfalls & Misconceptions, ## Rapid Self-Check Prompts.\n${profileInstructions(userProfile)}`,
        [
          {
            role: "user",
            content: `Create a study guide for "${subject}" (${streamTitle}). Focus: ${selectedTopics.join(", ") || subject}.\n\nReference:\n${fallback.markdown.slice(0, 3000)}`,
          },
        ],
        1100,
        0.35
      );

      return json({ markdown: aiGuide || fallback.markdown });
    }

    // 5. Quiz Generator
    if (pathname === "/api/quiz/generate") {
      const streamTitle = String(body.streamTitle || "Study Pack");
      const sourceText = String(body.sourceText || "");
      const selectedTopics = Array.isArray(body.selectedTopics) ? body.selectedTopics.map(String) : [];
      const topicQuery = String(body.topicQuery || "");
      const difficulty = String(body.difficulty || "Medium");
      const numQuestions = Math.min(10, Math.max(3, Number(body.numQuestions) || 5));

      const fallback = await keylessGenerateQuiz({
        streamTitle,
        sourceText,
        selectedTopics,
        topicQuery,
        numQuestions,
      });

      const subject = topicQuery.trim() || streamTitle;
      const aiRaw = await runAi(
        env,
        `Return ONLY valid JSON: {"questions":[{"id":"q-1","topic":"...","question":"...","options":["...","...","...","..."],"correctIndex":0,"explanation":"..."}]}. Generate exactly ${numQuestions} accurate ${difficulty} MCQs with 4 distinct options (no A/B/C/D prefixes) and zero-based correctIndex (0..3).`,
        [
          {
            role: "user",
            content: `Topic: ${subject}. Focus: ${selectedTopics.join(", ") || subject}.\nReference:\n${sourceText.slice(0, 3000)}`,
          },
        ],
        1100,
        0.3
      );

      const parsed = parseJsonFromAi<{
        questions?: Array<{
          id?: string;
          topic?: string;
          question?: string;
          options?: string[];
          correctIndex?: number;
          explanation?: string;
        }>;
      }>(aiRaw ?? undefined);

      if (parsed?.questions && parsed.questions.length >= 3) {
        const cleaned = parsed.questions
          .filter((q) => q.question && Array.isArray(q.options) && q.options.length === 4)
          .slice(0, numQuestions)
          .map((q, idx) => ({
            id: q.id || `q-${idx + 1}`,
            topic: q.topic || selectedTopics[0] || subject,
            question: String(q.question),
            options: q.options!.map(String),
            correctIndex:
              typeof q.correctIndex === "number" && q.correctIndex >= 0 && q.correctIndex < 4
                ? q.correctIndex
                : 0,
            explanation: String(q.explanation || ""),
          }));
        if (cleaned.length >= 3) {
          return json({ questions: cleaned });
        }
      }

      return json(fallback);
    }

    // 6. Quiz Remediation
    if (pathname === "/api/quiz/remediate") {
      const missedItems = Array.isArray(body.missedItems) ? body.missedItems : [];
      const streamTitle = String(body.streamTitle || "Study Pack");
      if (missedItems.length === 0) {
        return json({ error: "No missed questions provided for remediation." }, 400);
      }

      const fallback = keylessQuizRemediate({ missedItems: missedItems as never, streamTitle });
      const aiRem = await runAi(
        env,
        "You are MentoraX turning quiz mistakes into clear understanding. Write concise Markdown diagnosing each mistake and ending with a quick check question.",
        [{ role: "user", content: JSON.stringify(missedItems).slice(0, 3000) }],
        700,
        0.35
      );
      return json({ remediation: aiRem || fallback.remediation });
    }

    // 7. Flashcards Generator
    if (pathname === "/api/flashcards/generate") {
      const streamTitle = String(body.streamTitle || "Study Pack");
      const sourceText = String(body.sourceText || "");
      const selectedTopics = Array.isArray(body.selectedTopics) ? body.selectedTopics.map(String) : [];
      const topicQuery = String(body.topicQuery || "");
      const count = Math.min(15, Math.max(8, Number(body.count) || 10));

      const fallback = await keylessGenerateFlashcards({
        streamTitle,
        sourceText,
        selectedTopics,
        topicQuery,
        count,
      });

      const subject = topicQuery.trim() || streamTitle;
      const aiRaw = await runAi(
        env,
        `Return ONLY valid JSON: {"cards":[{"id":"fc-1","topic":"...","front":"...","back":"...","hint":"..."}]}. Create exactly ${count} accurate active-recall flashcards.`,
        [
          {
            role: "user",
            content: `Topic: ${subject}. Focus: ${selectedTopics.join(", ") || subject}.\nReference:\n${sourceText.slice(0, 3000)}`,
          },
        ],
        1100,
        0.35
      );

      const parsed = parseJsonFromAi<{
        cards?: Array<{
          id?: string;
          topic?: string;
          front?: string;
          back?: string;
          hint?: string;
        }>;
      }>(aiRaw ?? undefined);

      if (parsed?.cards && parsed.cards.length >= 4) {
        const cleaned = parsed.cards
          .filter((c) => c.front && c.back)
          .slice(0, count)
          .map((c, idx) => ({
            id: c.id || `fc-${idx + 1}`,
            topic: c.topic || selectedTopics[0] || subject,
            front: String(c.front),
            back: String(c.back),
            hint: String(c.hint || ""),
          }));
        if (cleaned.length >= 4) {
          return json({ cards: cleaned });
        }
      }

      return json(fallback);
    }

    // 8. Voice Assessment Evaluator
    if (pathname === "/api/voice/evaluate") {
      const promptQuestion = String(body.promptQuestion || "");
      const transcript = String(body.transcript || "").trim();
      const streamTitle = String(body.streamTitle || "Study Stream");
      const sourceText = String(body.sourceText || "");

      if (!transcript) {
        return json({ error: "Speak or type your oral explanation before submitting for MentoraX evaluation." }, 400);
      }

      const fallback = keylessVoiceEvaluate({
        transcript,
        promptQuestion,
        streamTitle,
        sourceText,
      });

      const aiRaw = await runAi(
        env,
        'Return ONLY valid JSON: {"scoreLabel":string,"definedPrinciple":boolean,"connectedExample":boolean,"summarizedTakeaway":boolean,"feedback":string,"followUpPrompt":string}. Grade strictly and encouragingly.',
        [
          {
            role: "user",
            content: `Stream: ${streamTitle}\nPrompt: ${promptQuestion}\nStudent answer: ${transcript}`,
          },
        ],
        450,
        0.3
      );

      const parsed = parseJsonFromAi<{
        scoreLabel?: string;
        definedPrinciple?: boolean;
        connectedExample?: boolean;
        summarizedTakeaway?: boolean;
        feedback?: string;
        followUpPrompt?: string;
      }>(aiRaw ?? undefined);

      if (parsed?.feedback && typeof parsed.definedPrinciple === "boolean") {
        return json({
          scoreLabel: parsed.scoreLabel || fallback.scoreLabel,
          definedPrinciple: Boolean(parsed.definedPrinciple),
          connectedExample: Boolean(parsed.connectedExample),
          summarizedTakeaway: Boolean(parsed.summarizedTakeaway),
          feedback: parsed.feedback,
          followUpPrompt: parsed.followUpPrompt || fallback.followUpPrompt,
        });
      }

      return json(fallback);
    }

    return json({ error: "Not found" }, 404);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unexpected server error";
    return json({ error: message }, 500);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      return handleApi(request, env, url.pathname);
    }
    return env.ASSETS.fetch(request);
  },
};
