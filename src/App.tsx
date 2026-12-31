import React, { useCallback, useEffect, useState } from "react";
import { onAuthStateChanged, User } from "firebase/auth";
import { LoginView } from "./components/LoginView";
import { ProfileDashboard } from "./components/ProfileDashboard";
import { RobotMentor } from "./components/RobotMentor";
import { StudyStudio } from "./components/StudyStudio";
import { VoiceAssessmentView } from "./components/VoiceAssessmentView";
import { WelcomeView } from "./components/WelcomeView";
import { STREAM_LIST, STREAMS } from "./data/streams";
import {
  addBookmark,
  addHistoryEntry,
  auth,
  ensureUserProfile,
  listBookmarks,
  listChatThreads,
  listHistoryEntries,
  logoutUser,
  removeBookmark,
  saveUserProfilePreferences,
} from "./lib/firebase";
import {
  AppView,
  BookmarkRecord,
  ChatThread,
  HistoryEntry,
  NotificationItem,
  StreamId,
  StudioTab,
  StudySource,
  UserProfile,
} from "./types/study";

const DARK_MODE_KEY = "mentorax_dark_mode_v1";

const DEFAULT_NOTIFICATIONS: NotificationItem[] = [
  {
    id: "n-1",
    title: "Topic Finder Ready (No Notes Needed)",
    detail: "Search any subject in Study Studio to generate grounded explanations, quizzes, and flashcards instantly.",
    time: "Tip",
    read: false,
  },
  {
    id: "n-2",
    title: "Personalize Your AI Coach",
    detail: "Set your learning level, style, and interests in your Profile Dashboard so MentoraX adapts to you.",
    time: "Profile",
    read: false,
  },
];

function makeStarterSource(streamId: StreamId): StudySource {
  const s = STREAMS[streamId];
  return {
    id: `starter-${streamId}`,
    title: s.starterTitle,
    streamId,
    summary: s.starterSummary,
    extractedText: s.starterText,
    topics: s.starterTopics,
    isCustomUpload: false,
    uploadedAt: new Date().toISOString(),
  };
}

function getHistoryIcon(kind: HistoryEntry["kind"]): string {
  switch (kind) {
    case "voice":
      return "graphic_eq";
    case "tutor":
      return "chat_bubble";
    case "quiz":
      return "quiz";
    case "flashcards":
      return "style";
    case "document":
      return "upload_file";
    case "topic":
      return "travel_explore";
    default:
      return "edit_note";
  }
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [userEmail, setUserEmail] = useState("");
  const [loadingAccount, setLoadingAccount] = useState(false);
  const [accountError, setAccountError] = useState<string | null>(null);

  const [view, setView] = useState<AppView>("workspace");
  const [activeStream, setActiveStream] = useState<StreamId>("science");
  const [studioTab, setStudioTab] = useState<StudioTab>("tutor");
  const [activeSource, setActiveSource] = useState<StudySource>(() =>
    makeStarterSource("science")
  );

  const [chatThreads, setChatThreads] = useState<ChatThread[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [bookmarks, setBookmarks] = useState<BookmarkRecord[]>([]);

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    return localStorage.getItem(DARK_MODE_KEY) === "true";
  });

  const [notifications, setNotifications] = useState<NotificationItem[]>(DEFAULT_NOTIFICATIONS);
  const [openDrawer, setOpenDrawer] = useState<"streak" | "notifications" | null>(null);
  const [bubbleOverride, setBubbleOverride] = useState<string | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [streamArtFailed, setStreamArtFailed] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
    localStorage.setItem(DARK_MODE_KEY, String(darkMode));
  }, [darkMode]);

  const loadAccountData = useCallback(async (u: User) => {
    setLoadingAccount(true);
    setAccountError(null);
    try {
      const [{ profile, email }, threads, hist, bms] = await Promise.all([
        ensureUserProfile(u),
        listChatThreads(u.uid),
        listHistoryEntries(u.uid),
        listBookmarks(u.uid),
      ]);
      setUserProfile(profile);
      setUserEmail(email);
      setActiveStream(profile.preferredStream);
      setActiveSource(makeStarterSource(profile.preferredStream));
      setChatThreads(threads);
      setHistory(hist);
      setBookmarks(bms);
    } catch (err) {
      setAccountError(
        err instanceof Error ? err.message : "Could not load your MentoraX profile."
      );
    } finally {
      setLoadingAccount(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setAuthUser(u);
      setAuthReady(true);
      if (u) {
        loadAccountData(u);
      } else {
        setUserProfile(null);
        setUserEmail("");
        setChatThreads([]);
        setHistory([]);
        setBookmarks([]);
      }
    });
    return unsub;
  }, [loadAccountData]);

  const refreshThreads = async () => {
    if (!authUser) return;
    const threads = await listChatThreads(authUser.uid);
    setChatThreads(threads);
  };

  const handleSelectStream = (id: StreamId) => {
    setActiveStream(id);
    setStreamArtFailed(false);
    setBubbleOverride(`Switched to ${STREAMS[id].name}!`);
    if (!activeSource.isCustomUpload && !activeSource.isDiscoveredTopic) {
      setActiveSource(makeStarterSource(id));
    }
  };

  const handleSaveProfile = async (updates: Partial<UserProfile>) => {
    if (!authUser || !userProfile) return;
    await saveUserProfilePreferences(authUser.uid, updates);
    const updated: UserProfile = { ...userProfile, ...updates };
    setUserProfile(updated);
    if (updates.preferredStream) {
      handleSelectStream(updates.preferredStream);
    }
  };

  const handleRecordHistory = async (
    title: string,
    kind: HistoryEntry["kind"],
    meta: string,
    scorePct?: number,
    streamId: StreamId = activeStream,
    durationMinutes?: number
  ) => {
    if (!authUser || !userProfile) return;
    const defaultMinutesByKind: Record<HistoryEntry["kind"], number> = {
      quiz: 12,
      guide: 15,
      voice: 10,
      flashcards: 10,
      topic: 8,
      document: 10,
      tutor: 6,
    };
    const resolvedDuration =
      typeof durationMinutes === "number" && durationMinutes > 0
        ? Math.min(600, Math.round(durationMinutes))
        : defaultMinutesByKind[kind];

    try {
      const saved = await addHistoryEntry(authUser.uid, {
        title,
        streamId,
        kind,
        meta,
        durationMinutes: resolvedDuration,
        ...(typeof scorePct === "number" ? { scorePct } : {}),
      });
      setHistory((prev) => [saved, ...prev].slice(0, 100));

      const nextSessions = userProfile.totalSessions + 1;
      const profileUpdates: Partial<UserProfile> = {
        totalSessions: nextSessions,
      };
      if (kind === "quiz" && typeof scorePct === "number") {
        const prevQuizzes = userProfile.quizzesCompleted;
        const nextQuizzes = prevQuizzes + 1;
        const nextAvg =
          (userProfile.avgQuizScore * prevQuizzes + scorePct) / nextQuizzes;
        profileUpdates.quizzesCompleted = nextQuizzes;
        profileUpdates.avgQuizScore = Number(nextAvg.toFixed(1));
      }
      await saveUserProfilePreferences(authUser.uid, profileUpdates);
      setUserProfile((prev) => (prev ? { ...prev, ...profileUpdates } : prev));
    } catch {
      // Non-fatal history sync error logged in handleFirestoreError
    }
  };

  const handleLogStudySession = async (entry: {
    title: string;
    streamId: StreamId;
    durationMinutes: number;
    scorePct?: number;
  }) => {
    const todayLabel = new Date().toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
    });
    const kind: HistoryEntry["kind"] =
      typeof entry.scorePct === "number" ? "quiz" : "topic";
    const meta =
      typeof entry.scorePct === "number"
        ? `${todayLabel} · Logged Quiz`
        : `${todayLabel} · Self-Study`;
    await handleRecordHistory(
      entry.title,
      kind,
      meta,
      entry.scorePct,
      entry.streamId,
      entry.durationMinutes
    );
  };

  const handleToggleBookmark = async (promptText: string) => {
    if (!authUser) return;
    const existing = bookmarks.find((b) => b.promptText === promptText);
    if (existing) {
      await removeBookmark(authUser.uid, existing.id);
      setBookmarks((prev) => prev.filter((b) => b.id !== existing.id));
    } else {
      const created = await addBookmark(authUser.uid, promptText, activeStream);
      setBookmarks((prev) => [created, ...prev]);
    }
  };

  const handleDeleteBookmark = async (bookmarkId: string) => {
    if (!authUser) return;
    await removeBookmark(authUser.uid, bookmarkId);
    setBookmarks((prev) => prev.filter((b) => b.id !== bookmarkId));
  };

  const scrollToStudio = (tab?: StudioTab) => {
    if (tab) setStudioTab(tab);
    setView("workspace");
    window.setTimeout(() => {
      document.getElementById("study-studio")?.scrollIntoView({ behavior: "smooth" });
    }, 60);
  };

  // Auth loading gate
  if (!authReady || (authUser && loadingAccount && !userProfile)) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-light-surface dark:bg-dark-surface gap-3">
        <span className="w-11 h-11 rounded-full bg-light-primary-container text-light-on-primary-container flex items-center justify-center">
          <span className="material-symbols-outlined text-xl" aria-hidden="true">
            auto_stories
          </span>
        </span>
        <p className="font-headline text-xl font-bold text-light-on-surface dark:text-dark-on-surface">
          Loading MentoraX...
        </p>
      </div>
    );
  }

  if (!authUser) {
    return <LoginView />;
  }

  if (accountError || !userProfile) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-light-surface dark:bg-dark-surface p-6">
        <div className="max-w-md w-full rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant p-6 space-y-4 text-center">
          <h2 className="font-headline text-xl font-bold">Profile Sync Issue</h2>
          <p className="text-xs text-light-on-surface-variant break-words">
            {accountError || "Could not load user profile."}
          </p>
          <div className="flex justify-center gap-3">
            <button
              type="button"
              onClick={() => loadAccountData(authUser)}
              className="rounded-full bg-light-primary-container text-light-on-primary-container px-5 py-2 text-xs font-semibold cursor-pointer"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={logoutUser}
              className="rounded-full border border-light-outline-variant px-5 py-2 text-xs font-semibold cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  const currentStream = STREAMS[activeStream];
  const unreadCount = notifications.filter((n) => !n.read).length;
  const firstName = userProfile.displayName.split(" ")[0] || "Learner";

  if (view === "welcome") {
    return (
      <WelcomeView
        selectedStream={activeStream}
        onSelectStream={handleSelectStream}
        onContinue={() => setView("workspace")}
      />
    );
  }

  if (view === "voice") {
    return (
      <VoiceAssessmentView
        activeStream={activeStream}
        sourceText={activeSource.extractedText}
        userProfile={userProfile}
        bookmarkedPrompts={bookmarks.map((b) => b.promptText)}
        onToggleBookmark={handleToggleBookmark}
        onChangeStream={handleSelectStream}
        onBack={() => setView("workspace")}
        onRecordHistory={(title, meta, durationMinutes) =>
          handleRecordHistory(title, "voice", meta, undefined, activeStream, durationMinutes)
        }
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface">
      {/* Top Editorial App Bar */}
      <header className="border-b border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4">
          {/* Brand + Signed-in Profile Trigger */}
          <button
            type="button"
            onClick={() => setView("profile")}
            className="flex items-center gap-3 shrink-0 text-left cursor-pointer hover:opacity-90"
            title="Open Profile Dashboard"
          >
            {userProfile.photoURL && !avatarFailed ? (
              <img
                src={userProfile.photoURL}
                alt={userProfile.displayName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="w-10 h-10 sm:w-11 sm:h-11 rounded-full object-cover border border-light-outline-variant"
              />
            ) : (
              <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-light-primary-container text-light-on-primary-container flex items-center justify-center font-headline font-bold">
                {userProfile.displayName.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="flex flex-col">
              <span className="font-label text-[11px] font-semibold text-deep-mocha dark:text-dark-primary whitespace-nowrap">
                MentoraX
              </span>
              <span className="font-title text-sm sm:text-base font-semibold whitespace-nowrap">
                {userProfile.displayName}
              </span>
            </div>
          </button>

          {/* Primary Single-Line Navigation */}
          <nav aria-label="Workspace views" className="hidden md:flex items-center gap-6">
            <button
              type="button"
              onClick={() => {
                setView("workspace");
                window.scrollTo({ top: 0, behavior: "smooth" });
              }}
              className={`font-label text-sm font-semibold hover:underline underline-offset-4 cursor-pointer whitespace-nowrap shrink-0 ${
                view === "workspace"
                  ? "text-light-on-surface dark:text-dark-on-surface underline"
                  : "text-light-on-surface-variant dark:text-dark-on-surface-variant"
              }`}
            >
              Workspace
            </button>
            <button
              type="button"
              onClick={() => scrollToStudio("tutor")}
              className="font-label text-sm font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface hover:underline underline-offset-4 cursor-pointer whitespace-nowrap shrink-0"
            >
              MentoraX Chat
            </button>
            <button
              type="button"
              onClick={() => scrollToStudio("discover")}
              className="font-label text-sm font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface hover:underline underline-offset-4 cursor-pointer whitespace-nowrap shrink-0"
            >
              Topic Finder
            </button>
            <button
              type="button"
              onClick={() => setView("voice")}
              className="font-label text-sm font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface hover:underline underline-offset-4 cursor-pointer whitespace-nowrap shrink-0"
            >
              Voice Drill
            </button>
            <button
              type="button"
              onClick={() => setView("profile")}
              className={`font-label text-sm font-semibold hover:underline underline-offset-4 cursor-pointer whitespace-nowrap shrink-0 ${
                view === "profile"
                  ? "text-light-on-surface dark:text-dark-on-surface underline"
                  : "text-light-on-surface-variant dark:text-dark-on-surface-variant"
              }`}
            >
              Profile
            </button>
          </nav>

          {/* Actions: Streak, Theme, Notifications */}
          <div className="flex items-center gap-2 shrink-0 relative">
            <button
              type="button"
              onClick={() => setOpenDrawer((d) => (d === "streak" ? null : "streak"))}
              className="inline-flex items-center gap-1.5 rounded-full bg-light-primary-container text-light-on-primary-container px-3.5 py-2 font-label text-xs font-semibold transition-colors hover:bg-light-primary cursor-pointer whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-sm" aria-hidden="true">
                auto_stories
              </span>
              <span className="tabular-nums">{userProfile.streakDays}-Day Streak</span>
            </button>

            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label={darkMode ? "Switch to light theme" : "Switch to dark theme"}
              className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container cursor-pointer"
            >
              <span className="material-symbols-outlined text-lg" aria-hidden="true">
                {darkMode ? "light_mode" : "dark_mode"}
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                setOpenDrawer((d) => (d === "notifications" ? null : "notifications"))
              }
              aria-label="Study notifications"
              className="relative inline-flex items-center justify-center w-10 h-10 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container cursor-pointer"
            >
              <span className="material-symbols-outlined text-lg" aria-hidden="true">
                notifications
              </span>
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-light-primary text-light-on-primary text-[10px] font-mono font-bold flex items-center justify-center tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>

            {/* Streak & Quick Profile Popover */}
            {openDrawer === "streak" && (
              <div className="absolute right-0 top-12 w-80 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant p-4 shadow-md z-40 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-title text-sm font-bold">Study Momentum</h3>
                  <button
                    type="button"
                    onClick={() => handleSaveProfile({ streakDays: userProfile.streakDays + 1 })}
                    className="rounded-full bg-light-secondary-container text-light-on-secondary-container px-2.5 py-1 text-xs font-semibold cursor-pointer"
                  >
                    + Log Today
                  </button>
                </div>
                <p className="text-xs text-light-on-surface-variant">
                  Streak: <strong className="tabular-nums">{userProfile.streakDays} days</strong> ·
                  Sessions: <strong className="tabular-nums">{userProfile.totalSessions}</strong> ·
                  Saved prompts: <strong className="tabular-nums">{bookmarks.length}</strong>
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setOpenDrawer(null);
                    setView("profile");
                  }}
                  className="w-full rounded-full border border-light-outline-variant py-1.5 font-label text-xs font-semibold hover:bg-light-surface-container cursor-pointer"
                >
                  Open Profile Dashboard
                </button>
              </div>
            )}

            {/* Notifications Popover */}
            {openDrawer === "notifications" && (
              <div className="absolute right-0 top-12 w-80 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant p-4 shadow-md z-40 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-title text-sm font-bold">Study Reminders</h3>
                  <button
                    type="button"
                    onClick={() =>
                      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
                    }
                    className="text-xs font-semibold text-deep-mocha dark:text-dark-primary hover:underline cursor-pointer"
                  >
                    Mark all read
                  </button>
                </div>
                <div className="space-y-2">
                  {notifications.map((n) => (
                    <div
                      key={n.id}
                      className={`p-2.5 rounded-lg border text-xs ${
                        n.read
                          ? "bg-light-surface-container-low/50 border-light-outline-variant/50 opacity-75"
                          : "bg-light-surface-container-low dark:bg-dark-surface-container-high border-light-outline-variant"
                      }`}
                    >
                      <div className="flex items-center justify-between font-semibold mb-0.5">
                        <span>{n.title}</span>
                        <span className="font-mono text-[10px] text-light-on-surface-variant">
                          {n.time}
                        </span>
                      </div>
                      <p className="text-light-on-surface-variant">{n.detail}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {view === "profile" ? (
        <ProfileDashboard
          profile={userProfile}
          email={userEmail}
          history={history}
          bookmarks={bookmarks}
          darkMode={darkMode}
          onSaveProfile={handleSaveProfile}
          onLogStudySession={handleLogStudySession}
          onDeleteBookmark={handleDeleteBookmark}
          onLogout={logoutUser}
          onBackToWorkspace={() => setView("workspace")}
        />
      ) : (
        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 flex flex-col gap-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left Column */}
            <div className="lg:col-span-7 flex flex-col gap-8">
              {/* Hero Banner */}
              <section className="rounded-xl bg-soft-beige dark:bg-dark-surface-container-high p-6 sm:p-8 relative overflow-hidden border border-deep-mocha/15">
                <svg
                  className="pointer-events-none absolute -top-6 -right-6 w-44 h-44 text-deep-mocha/15 dark:text-dark-primary/15"
                  viewBox="0 0 160 160"
                  fill="none"
                  aria-hidden="true"
                >
                  <path d="M20 140 C60 110, 90 40, 140 20" stroke="currentColor" strokeWidth="1.25" />
                  <path d="M40 150 C85 120, 105 55, 150 40" stroke="currentColor" strokeWidth="1" />
                  <rect x="108" y="18" width="16" height="16" stroke="currentColor" strokeWidth="1" />
                  <rect x="124" y="34" width="16" height="16" stroke="currentColor" strokeWidth="1" />
                  <circle cx="96" cy="48" r="10" stroke="currentColor" strokeWidth="1" />
                </svg>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center relative">
                  <div className="md:col-span-7 flex flex-col gap-4">
                    <div className="inline-flex items-center gap-1.5 self-start rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant px-3.5 py-1">
                      <span className="material-symbols-outlined text-base text-deep-mocha dark:text-dark-primary" aria-hidden="true">
                        psychology
                      </span>
                      <span className="font-label text-xs font-semibold">
                        MentoraX Personalized AI
                      </span>
                    </div>

                    <h1 className="font-display text-3xl sm:text-[40px] leading-[1.15] font-bold text-balance">
                      Welcome back, {firstName}
                    </h1>

                    <p className="font-body text-sm sm:text-base leading-relaxed text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-prose">
                      Tuned for <strong>{userProfile.learningLevel}</strong> ·{" "}
                      <strong>{userProfile.preferredStyle}</strong>. Ask anything like ChatGPT, find &amp; explain topics without notes, or practice oral drills.
                    </p>

                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => scrollToStudio("tutor")}
                        className="inline-flex items-center justify-center gap-2 rounded-full bg-light-primary-container text-light-on-primary-container px-5 py-2.5 font-label text-sm font-semibold hover:bg-light-primary active:scale-95 cursor-pointer whitespace-nowrap"
                      >
                        <span>Open MentoraX Chat</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => scrollToStudio("discover")}
                        className="inline-flex items-center justify-center gap-1.5 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant px-4 py-2.5 font-label text-sm font-semibold hover:bg-light-surface-container cursor-pointer whitespace-nowrap"
                      >
                        <span className="material-symbols-outlined text-base text-deep-mocha dark:text-dark-primary" aria-hidden="true">
                          travel_explore
                        </span>
                        <span>Find Any Topic</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setView("voice")}
                        className="inline-flex items-center justify-center gap-1.5 rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant px-4 py-2.5 font-label text-sm font-semibold hover:bg-light-surface-container cursor-pointer whitespace-nowrap"
                      >
                        <span className="material-symbols-outlined text-base text-deep-mocha dark:text-dark-primary" aria-hidden="true">
                          mic
                        </span>
                        <span>Voice</span>
                      </button>
                    </div>
                  </div>

                  <div className="md:col-span-5 flex justify-center md:justify-end">
                    <RobotMentor
                      variant="hero"
                      externalBubbleText={bubbleOverride}
                      onInteract={() => setBubbleOverride(null)}
                      lines={[
                        `Hi ${firstName}! Ask me any topic.`,
                        "No notes? I'll search & explain it clearly!",
                        `Style: ${userProfile.preferredStyle}`,
                        "Edit preferences anytime in Profile!",
                      ]}
                    />
                  </div>
                </div>
              </section>

              {/* Interaction Modes */}
              <section className="flex flex-col gap-4">
                <div className="flex items-baseline justify-between">
                  <h2 className="font-headline text-2xl font-semibold">Choose how to learn</h2>
                  <span className="font-mono text-xs text-light-on-surface-variant">
                    3 WORKFLOWS READY
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-stretch">
                  <button
                    type="button"
                    onClick={() => scrollToStudio("tutor")}
                    className="text-left h-full rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant p-6 flex flex-col gap-3 hover:bg-light-surface-container cursor-pointer"
                  >
                    <div className="w-11 h-11 rounded-full bg-light-primary-container text-light-on-primary-container flex items-center justify-center">
                      <span className="material-symbols-outlined text-xl" aria-hidden="true">
                        chat_bubble
                      </span>
                    </div>
                    <div className="flex flex-col gap-1">
                      <h3 className="font-title text-lg font-semibold">Chat with MentoraX</h3>
                      <p className="font-body text-xs font-semibold text-deep-mocha dark:text-dark-primary">
                        ChatGPT-style + Web Search
                      </p>
                    </div>
                    <p className="font-body text-sm text-light-on-surface-variant leading-relaxed">
                      Ask open questions, explore topics with or without notes, and save threads to your account.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setView("voice")}
                    className="text-left h-full rounded-xl bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant p-6 flex flex-col gap-3 hover:bg-light-surface-container-high cursor-pointer"
                  >
                    <div className="w-11 h-11 rounded-full bg-warm-taupe text-light-on-primary flex items-center justify-center">
                      <span className="material-symbols-outlined text-xl" aria-hidden="true">
                        graphic_eq
                      </span>
                    </div>
                    <div className="flex flex-col gap-1">
                      <h3 className="font-title text-lg font-semibold">Talk with MentoraX</h3>
                      <p className="font-body text-xs font-semibold text-deep-mocha dark:text-dark-primary">
                        Personalized oral drill
                      </p>
                    </div>
                    <p className="font-body text-sm text-light-on-surface-variant leading-relaxed">
                      Explain concepts aloud and get rubric feedback tailored to your level.
                    </p>
                  </button>
                </div>
              </section>

              {/* Study Streams Selector */}
              <section className="flex flex-col gap-4">
                <div className="flex items-baseline justify-between">
                  <h2 className="font-headline text-2xl font-semibold">Study streams</h2>
                  <span className="font-mono text-xs text-light-on-surface-variant">
                    4 STREAMS
                  </span>
                </div>

                <div className="flex flex-wrap gap-2" role="tablist" aria-label="Study stream subjects">
                  {STREAM_LIST.map((s) => {
                    const selected = s.id === activeStream;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => handleSelectStream(s.id)}
                        className={`inline-flex items-center gap-2 rounded-full px-4 py-2 font-label text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                          selected
                            ? "bg-light-primary-container text-light-on-primary-container border-light-primary-container"
                            : "bg-light-surface-container-low dark:bg-dark-surface-container border-light-outline-variant hover:bg-light-surface-container"
                        }`}
                      >
                        <span>{s.shortName}</span>
                        <span className="font-mono text-[11px] opacity-80">{s.badge}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>

            {/* Right Column: Active Stream Card + Recent History */}
            <aside className="lg:col-span-5 flex flex-col gap-8">
              <article className="rounded-xl bg-light-surface-container dark:bg-dark-surface-container border border-light-outline-variant p-6 flex flex-col gap-4">
                <header className="flex items-center justify-between gap-2">
                  <div className="flex flex-col">
                    <span className="font-label text-xs font-semibold text-light-on-surface-variant">
                      Active Stream Motif
                    </span>
                    <h2 className="font-headline text-xl font-bold">{currentStream.name}</h2>
                  </div>
                  <span className="font-mono text-xs text-deep-mocha dark:text-dark-primary">
                    {currentStream.badge}
                  </span>
                </header>

                <div className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container-lowest border border-light-outline-variant overflow-hidden aspect-[4/3] flex items-center justify-center p-4">
                  {!streamArtFailed ? (
                    <img
                      src={currentStream.image}
                      alt={currentStream.alt}
                      referrerPolicy="no-referrer"
                      onError={() => setStreamArtFailed(true)}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-2 text-light-on-surface-variant">
                      <span className="material-symbols-outlined text-4xl">draw</span>
                      <span className="font-label text-xs">{currentStream.name}</span>
                    </div>
                  )}
                </div>

                <p className="font-body text-sm text-light-on-surface-variant leading-relaxed">
                  {currentStream.description}
                </p>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <span className="font-mono text-xs text-light-on-surface-variant tabular-nums">
                    {activeSource.topics.length} topics active
                  </span>
                  <button
                    type="button"
                    onClick={() => scrollToStudio("tutor")}
                    className="inline-flex items-center gap-1.5 rounded-full bg-light-primary-container text-light-on-primary-container px-4 py-2 font-label text-xs font-semibold hover:bg-light-primary cursor-pointer whitespace-nowrap"
                  >
                    <span>Open MentoraX Studio</span>
                    <span className="material-symbols-outlined text-sm" aria-hidden="true">
                      arrow_forward
                    </span>
                  </button>
                </div>
              </article>

              {/* Synced Recent History */}
              <section className="flex flex-col gap-3">
                <div className="flex items-baseline justify-between">
                  <h2 className="font-headline text-xl font-bold">Recent history</h2>
                  <button
                    type="button"
                    onClick={() => setView("profile")}
                    className="font-mono text-xs text-deep-mocha dark:text-dark-primary hover:underline cursor-pointer tabular-nums"
                  >
                    {history.length} SAVED · VIEW ALL
                  </button>
                </div>

                {history.length === 0 ? (
                  <div className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant p-4 text-xs text-light-on-surface-variant">
                    Your recent chats, topic searches, quizzes, and oral drills will appear here.
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {history.slice(0, 4).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          handleSelectStream(item.streamId);
                          if (item.kind === "voice") {
                            setView("voice");
                          } else if (item.kind === "quiz") {
                            scrollToStudio("quiz");
                          } else if (item.kind === "flashcards") {
                            scrollToStudio("flashcards");
                          } else if (item.kind === "guide") {
                            scrollToStudio("guide");
                          } else if (item.kind === "topic") {
                            scrollToStudio("discover");
                          } else {
                            scrollToStudio("tutor");
                          }
                        }}
                        className="w-full text-left rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant p-3.5 flex items-center justify-between gap-3 hover:bg-light-surface-container-low cursor-pointer"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-full bg-soft-beige dark:bg-dark-surface-container-high text-deep-mocha dark:text-dark-primary flex items-center justify-center shrink-0">
                            <span className="material-symbols-outlined text-lg" aria-hidden="true">
                              {getHistoryIcon(item.kind)}
                            </span>
                          </div>
                          <div className="flex flex-col min-w-0">
                            <h3 className="font-title text-sm font-semibold truncate">
                              {item.title}
                            </h3>
                            <span className="font-mono text-xs text-light-on-surface-variant tabular-nums">
                              {item.meta}
                            </span>
                          </div>
                        </div>
                        <span className="material-symbols-outlined text-light-on-surface-variant shrink-0" aria-hidden="true">
                          chevron_right
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </aside>
          </div>

          {/* Full Functional MentoraX Studio */}
          <StudyStudio
            uid={authUser.uid}
            userProfile={userProfile}
            stream={currentStream}
            source={activeSource}
            activeTab={studioTab}
            chatThreads={chatThreads}
            onRefreshThreads={refreshThreads}
            onChangeTab={setStudioTab}
            onUpdateSource={setActiveSource}
            onResetSource={() => setActiveSource(makeStarterSource(activeStream))}
            onOpenProfile={() => setView("profile")}
            onRecordHistory={(title, kind, meta, scorePct, durationMinutes) =>
              handleRecordHistory(title, kind, meta, scorePct, activeStream, durationMinutes)
            }
          />
        </main>
      )}
    </div>
  );
}
