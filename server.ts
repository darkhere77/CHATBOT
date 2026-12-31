import "dotenv/config";
import express from "express";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import {
  keylessExploreTopic,
  keylessGenerateFlashcards,
  keylessGenerateQuiz,
  keylessIngest,
  keylessQuizRemediate,
  keylessStudyGuide,
  keylessTutorChat,
  keylessVoiceEvaluate,
} from "./server-offline.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "25mb" }));

  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      mode: "keyless",
      engine: "MentoraX Knowledge Engine",
      brand: "MentoraX",
    });
  });

  // 1. Document Ingestion
  app.post("/api/ingest", async (req, res) => {
    try {
      const { fileName, textContent, base64Data, streamName } = req.body ?? {};
      if (!textContent && !base64Data) {
        res.status(400).json({ error: "Provide textContent or base64Data to ingest a study source." });
        return;
      }
      const result = await keylessIngest({ fileName, textContent, streamName });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to ingest study source.";
      res.status(500).json({ error: message });
    }
  });

  // 2. Discover & Explain ANY Topic (Live Wikipedia Grounding — No API Key Required)
  app.post("/api/topics/explore", async (req, res) => {
    try {
      const { query, streamName = "General Knowledge", userProfile } = req.body ?? {};
      const topicQuery = String(query || "").trim();
      if (!topicQuery) {
        res.status(400).json({ error: "Enter any topic or concept you want MentoraX to find and explain." });
        return;
      }
      const result = await keylessExploreTopic({ query: topicQuery, streamName, userProfile });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to explore topic.";
      res.status(500).json({ error: message });
    }
  });

  // 3. AI Tutor Chat (Notes + Live Knowledge Lookup — No API Key Required)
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
        userProfile,
      } = req.body ?? {};

      if (!question || !String(question).trim()) {
        res.status(400).json({ error: "Please enter a question or message for MentoraX." });
        return;
      }

      const result = await keylessTutorChat({
        question: String(question),
        mode,
        streamTitle,
        sourceTitle,
        sourceText,
        hasUploadedNotes,
        useWebSearch,
        selectedTopics,
        userProfile,
      });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to generate tutor reply.";
      res.status(500).json({ error: message });
    }
  });

  // 4. Structured Study Guide Generator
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

      const result = await keylessStudyGuide({
        streamTitle,
        sourceTitle,
        sourceText,
        selectedTopics,
        topicQuery,
        userProfile,
      });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to generate study guide.";
      res.status(500).json({ error: message });
    }
  });

  // 5. Adaptive MCQ Quiz Generator
  app.post("/api/quiz/generate", async (req, res) => {
    try {
      const {
        streamTitle = "Study Pack",
        sourceText = "",
        selectedTopics = [],
        topicQuery = "",
        numQuestions = 5,
      } = req.body ?? {};

      const result = await keylessGenerateQuiz({
        streamTitle,
        sourceText,
        selectedTopics,
        topicQuery,
        numQuestions,
      });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to generate quiz.";
      res.status(500).json({ error: message });
    }
  });

  // 6. Quiz Remediation
  app.post("/api/quiz/remediate", async (req, res) => {
    try {
      const { missedItems = [], streamTitle = "Study Pack" } = req.body ?? {};
      if (!Array.isArray(missedItems) || missedItems.length === 0) {
        res.status(400).json({ error: "No missed questions provided for remediation." });
        return;
      }
      res.json(keylessQuizRemediate({ missedItems, streamTitle }));
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to generate remediation.";
      res.status(500).json({ error: message });
    }
  });

  // 7. Flashcards Generator
  app.post("/api/flashcards/generate", async (req, res) => {
    try {
      const {
        streamTitle = "Study Pack",
        sourceText = "",
        selectedTopics = [],
        topicQuery = "",
        count = 10,
      } = req.body ?? {};

      const result = await keylessGenerateFlashcards({
        streamTitle,
        sourceText,
        selectedTopics,
        topicQuery,
        count,
      });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to generate flashcards.";
      res.status(500).json({ error: message });
    }
  });

  // 8. Oral Voice Assessment Evaluator
  app.post("/api/voice/evaluate", async (req, res) => {
    try {
      const {
        promptQuestion,
        transcript,
        streamTitle = "Study Stream",
        sourceText = "",
      } = req.body ?? {};

      if (!transcript || !String(transcript).trim()) {
        res.status(400).json({ error: "Speak or type your oral explanation before submitting for MentoraX evaluation." });
        return;
      }

      res.json(
        keylessVoiceEvaluate({
          transcript: String(transcript),
          promptQuestion,
          streamTitle,
          sourceText,
        })
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to evaluate oral response.";
      res.status(500).json({ error: message });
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
