import React, { useState } from "react";
import { STREAM_LIST } from "../data/streams";
import {
  BookmarkRecord,
  ExplanationDepth,
  HistoryEntry,
  LearningLevel,
  PreferredStyle,
  StreamId,
  UserProfile,
} from "../types/study";

import { WeeklyProgressChart } from "./WeeklyProgressChart";

interface ProfileDashboardProps {
  profile: UserProfile;
  email: string;
  history: HistoryEntry[];
  bookmarks: BookmarkRecord[];
  darkMode: boolean;
  onSaveProfile: (updates: Partial<UserProfile>) => Promise<void>;
  onLogStudySession: (entry: {
    title: string;
    streamId: StreamId;
    durationMinutes: number;
    scorePct?: number;
  }) => Promise<void>;
  onDeleteBookmark: (bookmarkId: string) => Promise<void>;
  onLogout: () => Promise<void>;
  onBackToWorkspace: () => void;
}

const LEVELS: LearningLevel[] = [
  "High School",
  "Undergraduate",
  "Graduate",
  "Self-Learner",
  "Competitive Exam",
];

const STYLES: PreferredStyle[] = [
  "Step-by-Step",
  "Visual & Analogies",
  "Concise & Exam-Focused",
  "Socratic Coaching",
  "Deep Academic",
];

const DEPTHS: ExplanationDepth[] = [
  "Quick Intuitive",
  "Balanced",
  "Rigorous & Mathematical",
];

export const ProfileDashboard: React.FC<ProfileDashboardProps> = ({
  profile,
  email,
  history,
  bookmarks,
  darkMode,
  onSaveProfile,
  onLogStudySession,
  onDeleteBookmark,
  onLogout,
  onBackToWorkspace,
}) => {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [learningLevel, setLearningLevel] = useState<LearningLevel>(profile.learningLevel);
  const [preferredStyle, setPreferredStyle] = useState<PreferredStyle>(profile.preferredStyle);
  const [explanationDepth, setExplanationDepth] = useState<ExplanationDepth>(profile.explanationDepth);
  const [preferredStream, setPreferredStream] = useState<StreamId>(profile.preferredStream);
  const [primaryGoal, setPrimaryGoal] = useState(profile.primaryGoal || "");
  const [customInstructions, setCustomInstructions] = useState(profile.customInstructions || "");
  const [interests, setInterests] = useState<string[]>(profile.interests || []);
  const [newInterest, setNewInterest] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleAddInterest = () => {
    const clean = newInterest.trim();
    if (!clean || interests.length >= 10 || interests.includes(clean)) return;
    setInterests((prev) => [...prev, clean]);
    setNewInterest("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveNotice(null);
    setErrorMsg(null);
    try {
      await onSaveProfile({
        displayName,
        learningLevel,
        preferredStyle,
        explanationDepth,
        preferredStream,
        primaryGoal,
        interests,
        customInstructions,
      });
      setSaveNotice("Saved! Every MentoraX explanation, quiz, and guide now adapts to your updated profile.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not save profile changes.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 flex flex-col gap-8">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToWorkspace}
            className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container cursor-pointer"
            aria-label="Back to workspace"
          >
            <span className="material-symbols-outlined text-lg" aria-hidden="true">
              arrow_back
            </span>
          </button>
          <div>
            <span className="font-mono text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
              LEARNER PROFILE &amp; PERSONALIZATION
            </span>
            <h1 className="font-headline text-2xl sm:text-3xl font-bold text-light-on-surface dark:text-dark-on-surface">
              {profile.displayName}&apos;s Dashboard
            </h1>
          </div>
        </div>

        <button
          type="button"
          onClick={onLogout}
          className="inline-flex items-center gap-2 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-4 py-2 font-label text-xs font-semibold text-light-on-surface dark:text-dark-on-surface hover:bg-light-error-container hover:text-light-on-error-container cursor-pointer"
        >
          <span className="material-symbols-outlined text-base" aria-hidden="true">
            logout
          </span>
          <span>Sign Out</span>
        </button>
      </div>

      {/* KPI Metrics Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: "Study Streak", value: `${profile.streakDays} days`, icon: "local_fire_department" },
          { label: "Sessions Completed", value: String(profile.totalSessions), icon: "psychology" },
          { label: "Quizzes Completed", value: String(profile.quizzesCompleted), icon: "quiz" },
          {
            label: "Average Quiz Score",
            value: profile.quizzesCompleted > 0 ? `${Math.round(profile.avgQuizScore)}%` : "—",
            icon: "analytics",
          },
        ].map((stat) => (
          <div
            key={stat.label}
            className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-4 flex items-center gap-3.5"
          >
            <div className="w-10 h-10 rounded-full bg-soft-beige/65 dark:bg-dark-surface-container-high text-deep-mocha dark:text-dark-primary flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-lg" aria-hidden="true">
                {stat.icon}
              </span>
            </div>
            <div>
              <div className="font-mono text-lg font-bold text-light-on-surface dark:text-dark-on-surface tabular-nums">
                {stat.value}
              </div>
              <div className="font-label text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                {stat.label}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Weekly Progress Chart (Study Duration & Quiz Scores via Recharts) */}
      <WeeklyProgressChart
        history={history}
        defaultStream={profile.preferredStream}
        darkMode={darkMode}
        onLogStudySession={onLogStudySession}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Personalization Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-7 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-6 flex flex-col gap-5"
        >
          <div className="flex items-center justify-between border-b border-light-outline-variant/60 pb-4">
            <div className="flex items-center gap-3">
              {profile.photoURL ? (
                <img
                  src={profile.photoURL}
                  alt={profile.displayName}
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-full object-cover border border-light-outline-variant"
                />
              ) : (
                <div className="w-12 h-12 rounded-full bg-light-primary-container text-light-on-primary-container flex items-center justify-center font-headline text-lg font-bold">
                  {profile.displayName.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div>
                <h2 className="font-headline text-xl font-bold">AI Personalization Settings</h2>
                <p className="font-mono text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {email || "Verified Google Account"}
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-semibold">Display Name</span>
              <input
                type="text"
                required
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-deep-mocha"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-semibold">Default Study Stream</span>
              <select
                value={preferredStream}
                onChange={(e) => setPreferredStream(e.target.value as StreamId)}
                className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-deep-mocha"
              >
                {STREAM_LIST.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-semibold">Academic Level</span>
              <select
                value={learningLevel}
                onChange={(e) => setLearningLevel(e.target.value as LearningLevel)}
                className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-deep-mocha"
              >
                {LEVELS.map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {lvl}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="font-label text-xs font-semibold">Teaching Style</span>
              <select
                value={preferredStyle}
                onChange={(e) => setPreferredStyle(e.target.value as PreferredStyle)}
                className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-deep-mocha"
              >
                {STYLES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="font-label text-xs font-semibold">Explanation Depth</span>
            <div className="flex flex-wrap gap-2">
              {DEPTHS.map((depth) => (
                <button
                  key={depth}
                  type="button"
                  onClick={() => setExplanationDepth(depth)}
                  className={`rounded-full px-4 py-1.5 font-label text-xs font-semibold border cursor-pointer transition-colors ${
                    explanationDepth === depth
                      ? "bg-light-primary-container text-light-on-primary-container border-light-primary-container"
                      : "bg-light-surface-container-low dark:bg-dark-surface-container-low border-light-outline-variant dark:border-dark-outline-variant"
                  }`}
                >
                  {depth}
                </button>
              ))}
            </div>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="font-label text-xs font-semibold">Primary Learning Goal</span>
            <input
              type="text"
              maxLength={240}
              value={primaryGoal}
              onChange={(e) => setPrimaryGoal(e.target.value)}
              placeholder="e.g. Ace organic chemistry mechanisms and practice graph algorithms"
              className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-deep-mocha"
            />
          </label>

          {/* Personal Interests for Analogies */}
          <div className="flex flex-col gap-2">
            <span className="font-label text-xs font-semibold">
              Personal Interests for Analogies ({interests.length}/10)
            </span>
            <div className="flex gap-2">
              <input
                type="text"
                maxLength={50}
                value={newInterest}
                onChange={(e) => setNewInterest(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddInterest();
                  }
                }}
                placeholder="Add an interest (e.g. Chess, Music, Cricket, Space)..."
                className="flex-1 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-deep-mocha"
              />
              <button
                type="button"
                onClick={handleAddInterest}
                disabled={!newInterest.trim() || interests.length >= 10}
                className="rounded-full bg-light-secondary-container text-light-on-secondary-container px-4 py-2 font-label text-xs font-semibold disabled:opacity-40 cursor-pointer"
              >
                Add
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {interests.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setInterests((prev) => prev.filter((x) => x !== item))}
                  className="inline-flex items-center gap-1 rounded-full bg-light-surface-container dark:bg-dark-surface-container-high border border-light-outline-variant px-3 py-1 text-xs font-semibold cursor-pointer hover:bg-light-error-container hover:text-light-on-error-container"
                  title="Click to remove"
                >
                  <span>{item}</span>
                  <span aria-hidden="true">×</span>
                </button>
              ))}
            </div>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="font-label text-xs font-semibold">
              Custom MentoraX Instructions (How should MentoraX teach you?)
            </span>
            <textarea
              rows={3}
              maxLength={600}
              value={customInstructions}
              onChange={(e) => setCustomInstructions(e.target.value)}
              placeholder="e.g. Explain concepts intuitively before showing math formulas, highlight real-world engineering examples, and end each response with a quick recall check."
              className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant p-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-deep-mocha"
            />
          </label>

          {saveNotice && (
            <div className="rounded-lg bg-light-secondary-container text-light-on-secondary-container px-4 py-2.5 text-xs font-semibold">
              {saveNotice}
            </div>
          )}
          {errorMsg && (
            <div className="rounded-lg bg-light-error-container text-light-on-error-container px-4 py-2.5 text-xs font-semibold">
              {errorMsg}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="rounded-full bg-light-primary-container text-light-on-primary-container px-6 py-2.5 font-label text-sm font-semibold hover:bg-light-primary disabled:opacity-50 cursor-pointer"
            >
              {saving ? "Saving Preferences..." : "Save Personalization Profile"}
            </button>
          </div>
        </form>

        {/* Right: Bookmarked Prompts & Activity Log */}
        <div className="lg:col-span-5 flex flex-col gap-6">
          <section className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-lg font-bold">Saved Oral Prompts</h2>
              <span className="font-mono text-xs text-light-on-surface-variant tabular-nums">
                {bookmarks.length}
              </span>
            </div>
            {bookmarks.length === 0 ? (
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Bookmark prompts inside Voice Drill to review them here.
              </p>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {bookmarks.map((bm) => (
                  <div
                    key={bm.id}
                    className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low p-3 flex items-start justify-between gap-2 text-xs"
                  >
                    <span>{bm.promptText}</span>
                    <button
                      type="button"
                      onClick={() => onDeleteBookmark(bm.id)}
                      className="text-light-on-surface-variant hover:text-light-error cursor-pointer shrink-0"
                      aria-label="Delete saved prompt"
                    >
                      <span className="material-symbols-outlined text-base">delete</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-lg font-bold">Recent Activity Log</h2>
              <span className="font-mono text-xs text-light-on-surface-variant tabular-nums">
                {history.length}
              </span>
            </div>
            {history.length === 0 ? (
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Complete a chat, topic search, quiz, or oral drill to track progress here.
              </p>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {history.slice(0, 10).map((item) => (
                  <div
                    key={item.id}
                    className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low p-3 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-title text-xs font-semibold truncate">{item.title}</div>
                      <div className="font-mono text-[11px] text-light-on-surface-variant tabular-nums">
                        {item.meta}
                        {typeof item.durationMinutes === "number" && item.durationMinutes > 0
                          ? ` · ${item.durationMinutes} min`
                          : ""}
                      </div>
                    </div>
                    {typeof item.scorePct === "number" && (
                      <span className="font-mono text-xs font-bold text-deep-mocha dark:text-dark-primary tabular-nums shrink-0">
                        {Math.round(item.scorePct)}%
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
