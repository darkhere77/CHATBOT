import React, { useEffect, useRef, useState } from "react";
import { STREAM_LIST, STREAMS } from "../data/streams";
import { StreamId, UserProfile, VoiceEvaluation } from "../types/study";

interface VoiceAssessmentViewProps {
  activeStream: StreamId;
  sourceText: string;
  userProfile: UserProfile;
  bookmarkedPrompts: string[];
  onToggleBookmark: (prompt: string) => void;
  onChangeStream: (stream: StreamId) => void;
  onBack: () => void;
  onRecordHistory: (title: string, meta: string, durationMinutes?: number) => void;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const EXTRA_HINTS = [
  "Tip: Keep your explanation under 60 seconds for crisp clarity.",
  "Tip: Start with the definition, then give your concrete example.",
  "Tip: Pause briefly before your final one-sentence summary.",
];

export const VoiceAssessmentView: React.FC<VoiceAssessmentViewProps> = ({
  activeStream,
  sourceText,
  userProfile,
  bookmarkedPrompts,
  onToggleBookmark,
  onChangeStream,
  onBack,
  onRecordHistory,
}) => {
  const stream = STREAMS[activeStream];
  const [promptText, setPromptText] = useState(stream.voicePrompt);
  const [hintText, setHintText] = useState(stream.voiceHint);
  const [hintIndex, setHintIndex] = useState(0);
  const [listening, setListening] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [editMode, setEditMode] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [evaluation, setEvaluation] = useState<VoiceEvaluation | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [robotTilt, setRobotTilt] = useState(false);
  const [artError, setArtError] = useState(false);
  const [speakFeedback, setSpeakFeedback] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const drillStartRef = useRef<number>(Date.now());

  useEffect(() => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    setSpeechSupported(Boolean(win.SpeechRecognition || win.webkitSpeechRecognition));
  }, []);

  useEffect(() => {
    setPromptText(STREAMS[activeStream].voicePrompt);
    setHintText(STREAMS[activeStream].voiceHint);
    setEvaluation(null);
    setErrorMsg(null);
    setArtError(false);
  }, [activeStream]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore cleanup error
        }
      }
      if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const isBookmarked = bookmarkedPrompts.includes(promptText);

  const toggleListening = () => {
    setErrorMsg(null);
    if (listening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setEditMode(true);
      setErrorMsg("Live browser microphone dictation is unavailable here. Type or paste your spoken answer below.");
      return;
    }

    try {
      const recognition = new SpeechRec();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = "en-US";

      const baseTranscript = transcript.trim();
      recognition.onresult = (event) => {
        let combined = "";
        for (let i = 0; i < event.results.length; i++) {
          combined += event.results[i][0].transcript + " ";
        }
        setTranscript((baseTranscript ? `${baseTranscript} ` : "") + combined.trim());
      };

      recognition.onerror = (event) => {
        setListening(false);
        setEditMode(true);
        if (event.error === "not-allowed") {
          setErrorMsg("Microphone permission was blocked. You can type your response directly below.");
        } else {
          setErrorMsg(`Voice capture notice: ${event.error}. You can edit your transcript directly.`);
        }
      };

      recognition.onend = () => {
        setListening(false);
      };

      recognitionRef.current = recognition;
      recognition.start();
      setListening(true);
    } catch {
      setListening(false);
      setEditMode(true);
      setErrorMsg("Could not start microphone capture. Please type your oral response below.");
    }
  };

  const handleCycleHint = () => {
    const next = (hintIndex + 1) % EXTRA_HINTS.length;
    setHintIndex(next);
    setHintText(EXTRA_HINTS[next]);
    setRobotTilt(true);
    window.setTimeout(() => setRobotTilt(false), 180);
  };

  const handleEvaluate = async () => {
    if (!transcript.trim()) {
      setEditMode(true);
      setErrorMsg("Speak via microphone or type your oral answer before evaluating.");
      return;
    }
    if (listening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setListening(false);
    }

    setEvaluating(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/voice/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          promptQuestion: promptText,
          transcript: transcript.trim(),
          streamTitle: stream.name,
          sourceText,
          userProfile,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Voice evaluation failed");
      }
      const evalResult = data as VoiceEvaluation;
      setEvaluation(evalResult);

      const passed = [
        evalResult.definedPrinciple,
        evalResult.connectedExample,
        evalResult.summarizedTakeaway,
      ].filter(Boolean).length;

      const elapsedMins = Math.max(
        5,
        Math.round((Date.now() - drillStartRef.current) / 60000)
      );
      onRecordHistory(
        `${stream.shortName} oral check (${passed}/3)`,
        `${new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short" })} · Voice Drill`,
        elapsedMins
      );
      drillStartRef.current = Date.now();

      if (speakFeedback && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(evalResult.feedback);
        utter.rate = 1.0;
        window.speechSynthesis.speak(utter);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to evaluate oral response.");
    } finally {
      setEvaluating(false);
    }
  };

  const handleUseFollowUp = () => {
    if (!evaluation?.followUpPrompt) return;
    setPromptText(`"${evaluation.followUpPrompt.replace(/^"|"$/g, "")}"`);
    setTranscript("");
    setEvaluation(null);
    setErrorMsg(null);
  };

  const checklistItems = [
    {
      label: "Define core principle clearly",
      checked: evaluation ? evaluation.definedPrinciple : false,
    },
    {
      label: "Connect to a real-world example",
      checked: evaluation ? evaluation.connectedExample : false,
    },
    {
      label: "Summarize key takeaway in one line",
      checked: evaluation ? evaluation.summarizedTakeaway : false,
    },
  ];
  const passedCount = checklistItems.filter((c) => c.checked).length;

  return (
    <div className="min-h-screen flex flex-col bg-light-surface dark:bg-dark-surface">
      {/* Contextual Header */}
      <header className="border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to study workspace"
              className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface transition-colors hover:bg-light-surface-container cursor-pointer shrink-0"
            >
              <span className="material-symbols-outlined text-lg" aria-hidden="true">
                arrow_back
              </span>
            </button>
            <div className="flex flex-col min-w-0">
              <span className="font-label text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Voice Assessment
              </span>
              <span className="font-headline text-lg font-bold text-light-on-surface dark:text-dark-on-surface truncate">
                MentoraX Oral Coach
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setSpeakFeedback((v) => !v)}
              title="Read mentor coaching aloud"
              className={`hidden sm:inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-label text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                speakFeedback
                  ? "bg-light-primary-container text-light-on-primary-container border-light-primary-container"
                  : "bg-light-surface-container-lowest dark:bg-dark-surface-container border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface"
              }`}
            >
              <span className="material-symbols-outlined text-sm" aria-hidden="true">
                {speakFeedback ? "volume_up" : "volume_off"}
              </span>
              <span>{speakFeedback ? "Audio Feedback On" : "Audio Feedback Off"}</span>
            </button>

            <span className="font-label text-xs font-semibold text-deep-mocha dark:text-dark-primary whitespace-nowrap">
              {stream.name}
            </span>
          </div>
        </div>
      </header>

      {/* Main Assessment Stage */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-8 flex flex-col justify-center">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left / Center Stage: Interactive 3D Robot + Fine-Line Soundwave + Mic Dock */}
          <section className="lg:col-span-7 flex flex-col items-center justify-center rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-6 sm:p-8 relative overflow-hidden">
            {/* Fine-line editorial ripple rings */}
            <div className="relative flex items-center justify-center my-2">
              <div
                className={`w-64 h-64 sm:w-72 sm:h-72 rounded-full bg-soft-beige/45 dark:bg-soft-beige/20 flex items-center justify-center border border-deep-mocha/20 transition-transform duration-300 ${
                  listening ? "scale-105" : ""
                }`}
              >
                <div className="w-52 h-52 sm:w-60 sm:h-60 rounded-full border border-deep-mocha/25 flex items-center justify-center">
                  <div className="w-44 h-44 sm:w-48 sm:h-48 rounded-full border border-deep-mocha/35 flex items-center justify-center bg-soft-beige/60 dark:bg-soft-beige/25">
                    <button
                      type="button"
                      onClick={handleCycleHint}
                      aria-label="Tap robot mentor for a spoken study hint"
                      className="w-40 h-40 sm:w-44 sm:h-44 rounded-full flex items-center justify-center bg-transparent border-0 p-0 cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-light-primary"
                    >
                      <img
                        src="/assets/atelier/stitch_img_1_76f68ec0.png"
                        alt="3D caricature robot mentor listening during oral assessment"
                        referrerPolicy="no-referrer"
                        className={`w-40 h-40 sm:w-44 sm:h-44 object-cover transition-transform duration-150 [mask-image:radial-gradient(circle_at_center,black_52%,transparent_88%)] [-webkit-mask-image:radial-gradient(circle_at_center,black_52%,transparent_88%)] ${
                          robotTilt ? "-rotate-3 scale-105" : ""
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Live Spoken Prompt / Status */}
            <div className="flex flex-col items-center text-center gap-2 mt-4 max-w-lg w-full">
              <p className="font-headline text-2xl sm:text-[28px] font-bold text-light-on-surface dark:text-dark-on-surface leading-snug">
                {listening
                  ? "Go ahead, I'm listening..."
                  : evaluating
                    ? "Reviewing your explanation..."
                    : speechSupported
                      ? "Tap mic to speak, or type your response"
                      : "Type or paste your spoken explanation"}
              </p>
              <p className="font-body text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {hintText}
              </p>
            </div>

            {/* Transcript / Manual Answer Box */}
            <div className="w-full mt-5 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="voice-transcript-box"
                  className="font-label text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
                >
                  Your Oral Response {editMode ? "(Editable)" : ""}
                </label>
                {transcript && (
                  <button
                    type="button"
                    onClick={() => {
                      setTranscript("");
                      setEvaluation(null);
                    }}
                    className="font-label text-xs font-semibold text-deep-mocha dark:text-dark-primary hover:underline cursor-pointer"
                  >
                    Clear transcript
                  </button>
                )}
              </div>
              <textarea
                id="voice-transcript-box"
                rows={4}
                value={transcript}
                onChange={(e) => setTranscript(e.target.value)}
                placeholder="Click the microphone button below to dictate your answer aloud, or type your explanation directly here..."
                className="w-full rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-3.5 font-body text-sm text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant/60 focus:outline-none focus:ring-2 focus:ring-deep-mocha"
              />
            </div>

            {errorMsg && (
              <div className="w-full mt-3 rounded-lg bg-light-error-container text-light-on-error-container px-4 py-2.5 text-xs font-semibold flex items-center gap-2">
                <span className="material-symbols-outlined text-base shrink-0" aria-hidden="true">
                  info
                </span>
                <span>{errorMsg}</span>
              </div>
            )}

            {/* Voice Control Dock (Edit, Mic, Bookmark, Evaluate) */}
            <div className="flex flex-wrap items-center justify-center gap-4 mt-6">
              <button
                type="button"
                onClick={() => setEditMode((v) => !v)}
                aria-label="Toggle transcript edit focus"
                className={`inline-flex items-center justify-center w-12 h-12 rounded-full border transition-colors cursor-pointer ${
                  editMode
                    ? "bg-light-secondary-container text-light-on-secondary-container border-deep-mocha/40"
                    : "bg-light-surface-container-lowest dark:bg-dark-surface-container border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container"
                }`}
              >
                <span className="material-symbols-outlined text-lg" aria-hidden="true">
                  edit
                </span>
              </button>

              <button
                type="button"
                onClick={toggleListening}
                aria-label={listening ? "Pause voice listening" : "Start voice listening"}
                aria-pressed={listening}
                className={`inline-flex items-center justify-center w-16 h-16 rounded-full shadow-sm transition-colors cursor-pointer ${
                  listening
                    ? "bg-light-error text-light-on-error"
                    : "bg-light-primary-container text-light-on-primary-container hover:bg-light-primary hover:text-light-on-primary"
                }`}
              >
                <span className="material-symbols-outlined text-3xl" aria-hidden="true">
                  {listening ? "stop" : "mic"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => onToggleBookmark(promptText)}
                aria-label={isBookmarked ? "Remove prompt bookmark" : "Bookmark this prompt"}
                aria-pressed={isBookmarked}
                className={`inline-flex items-center justify-center w-12 h-12 rounded-full border transition-colors cursor-pointer ${
                  isBookmarked
                    ? "bg-light-secondary-container text-light-on-secondary-container border-deep-mocha/40"
                    : "bg-light-surface-container-lowest dark:bg-dark-surface-container border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container"
                }`}
              >
                <span
                  className={`material-symbols-outlined text-lg ${
                    isBookmarked ? "material-symbols-filled" : ""
                  }`}
                  aria-hidden="true"
                >
                  bookmark
                </span>
              </button>

              <button
                type="button"
                onClick={handleEvaluate}
                disabled={evaluating || !transcript.trim()}
                className="inline-flex items-center gap-2 rounded-full bg-light-primary-container text-light-on-primary-container px-5 py-3 font-label text-sm font-semibold transition-colors hover:bg-light-primary hover:text-light-on-primary disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-base" aria-hidden="true">
                  {evaluating ? "hourglass_top" : "check_circle"}
                </span>
                <span>{evaluating ? "Evaluating..." : "Evaluate Answer"}</span>
              </button>
            </div>

            {evaluation && (
              <div className="w-full mt-6 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-5 text-left space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-title text-sm font-bold text-light-on-surface dark:text-dark-on-surface">
                    MentoraX Oral Feedback
                  </span>
                  <span className="font-mono text-xs font-semibold text-deep-mocha dark:text-dark-primary tabular-nums">
                    {evaluation.scoreLabel}
                  </span>
                </div>
                <p className="font-body text-sm leading-relaxed text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {evaluation.feedback}
                </p>
                {evaluation.followUpPrompt && (
                  <div className="pt-2 border-t border-light-outline-variant/60 dark:border-dark-outline-variant flex flex-wrap items-center justify-between gap-3">
                    <p className="font-body text-xs text-light-on-surface dark:text-dark-on-surface">
                      <span className="font-semibold">Next challenge:</span> {evaluation.followUpPrompt}
                    </p>
                    <button
                      type="button"
                      onClick={handleUseFollowUp}
                      className="rounded-full bg-light-secondary-container text-light-on-secondary-container px-3.5 py-1.5 font-label text-xs font-semibold hover:opacity-90 cursor-pointer whitespace-nowrap"
                    >
                      Practice Follow-Up
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Right Column: Stream Context + Line-Art Sketch + Evaluation Checklist */}
          <aside className="lg:col-span-5 flex flex-col gap-6">
            {/* Stream Switcher */}
            <div className="flex flex-wrap gap-2" role="tablist" aria-label="Switch voice assessment stream">
              {STREAM_LIST.map((s) => {
                const selected = s.id === activeStream;
                return (
                  <button
                    key={s.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => onChangeStream(s.id)}
                    className={`rounded-full px-3.5 py-1.5 font-label text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      selected
                        ? "bg-light-primary-container text-light-on-primary-container"
                        : "bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container"
                    }`}
                  >
                    {s.shortName}
                  </button>
                );
              })}
            </div>

            {/* Stream Prompt & Fine-Line Art Card */}
            <article className="rounded-xl bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-5 flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-title text-lg font-semibold text-light-on-surface dark:text-dark-on-surface">
                  Current Stream Prompt
                </h2>
                <span className="font-mono text-xs text-deep-mocha dark:text-dark-primary">
                  {stream.badge}
                </span>
              </div>
              <div className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-lowest border border-light-outline-variant dark:border-dark-outline-variant overflow-hidden aspect-[4/3] flex items-center justify-center p-4">
                {!artError ? (
                  <img
                    src={stream.image}
                    alt={stream.alt}
                    referrerPolicy="no-referrer"
                    onError={() => setArtError(true)}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-2 text-light-on-surface-variant">
                    <span className="material-symbols-outlined text-4xl">draw</span>
                    <span className="font-label text-xs">{stream.name}</span>
                  </div>
                )}
              </div>
              <p className="font-body text-sm leading-relaxed text-light-on-surface dark:text-dark-on-surface">
                {promptText}
              </p>
            </article>

            {/* Mentor Checklist */}
            <article className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-5 flex flex-col gap-3 shadow-sm">
              <header className="flex items-center justify-between">
                <h2 className="font-title text-lg font-semibold text-light-on-surface dark:text-dark-on-surface">
                  Mentor Checklist
                </h2>
                <span className="font-mono text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                  {String(passedCount).padStart(2, "0")} / 03
                </span>
              </header>
              <div className="flex flex-col gap-2">
                {checklistItems.map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center gap-2.5 rounded-md bg-light-surface-container-low dark:bg-dark-surface-container-low p-3"
                  >
                    <span
                      className={`material-symbols-outlined text-lg ${
                        item.checked
                          ? "text-deep-mocha dark:text-dark-primary material-symbols-filled"
                          : "text-light-on-surface-variant dark:text-dark-on-surface-variant"
                      }`}
                      aria-hidden="true"
                    >
                      {item.checked ? "check_circle" : "radio_button_unchecked"}
                    </span>
                    <span
                      className={`font-body text-sm ${
                        item.checked
                          ? "text-light-on-surface dark:text-dark-on-surface font-medium"
                          : "text-light-on-surface-variant dark:text-dark-on-surface-variant"
                      }`}
                    >
                      {item.label}
                    </span>
                  </div>
                ))}
              </div>
            </article>
          </aside>
        </div>
      </main>
    </div>
  );
};
