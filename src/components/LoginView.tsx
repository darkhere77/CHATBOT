import React, { useState } from "react";
import { signInWithGoogle } from "../lib/firebase";
import { RobotMentor } from "./RobotMentor";

export const LoginView: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleGoogleLogin = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Could not complete sign-in.";
      if (msg.includes("popup-closed-by-user")) {
        setErrorMsg("Sign-in window was closed before finishing. Please try again.");
      } else if (msg.includes("popup-blocked")) {
        setErrorMsg("Your browser blocked the sign-in popup. Please allow popups for this site and retry.");
      } else {
        setErrorMsg(msg);
      }
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface relative overflow-x-clip">
      <svg
        className="pointer-events-none absolute -top-12 -right-12 w-80 h-80 text-deep-mocha/10 dark:text-dark-primary/10"
        viewBox="0 0 240 240"
        fill="none"
        aria-hidden="true"
      >
        <path d="M24 210 C80 155, 130 60, 212 28" stroke="currentColor" strokeWidth="1.25" />
        <path d="M48 224 C108 168, 152 80, 224 52" stroke="currentColor" strokeWidth="1" />
        <rect x="160" y="24" width="20" height="20" stroke="currentColor" strokeWidth="1" />
        <rect x="180" y="44" width="20" height="20" stroke="currentColor" strokeWidth="1" />
      </svg>

      <header className="max-w-6xl w-full mx-auto px-6 py-5 flex items-center justify-between relative z-10">
        <div className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-full bg-light-primary-container text-light-on-primary-container flex items-center justify-center">
            <span className="material-symbols-outlined text-lg" aria-hidden="true">
              auto_stories
            </span>
          </span>
          <span className="font-headline text-xl font-bold whitespace-nowrap">
            MentoraX
          </span>
        </div>
        <span className="font-mono text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
          PERSONALIZED STUDY AI
        </span>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-8 flex items-center relative z-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center w-full">
          <div className="lg:col-span-6 flex flex-col gap-6">
            <div className="inline-flex items-center gap-2 self-start rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-4 py-1.5">
              <span className="material-symbols-outlined text-base text-deep-mocha dark:text-dark-primary" aria-hidden="true">
                verified_user
              </span>
              <span className="font-label text-xs font-semibold">
                Sign in to unlock your personal workspace
              </span>
            </div>

            <h1 className="font-display text-4xl sm:text-[46px] leading-[1.12] font-bold text-balance">
              Learn any topic, tailored to how you think.
            </h1>

            <p className="font-body text-base leading-relaxed text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-prose">
              Sign in with Google to sync your personal learning profile, saved ChatGPT-style mentor threads, discovered topics (even without notes), quiz scores, and flashcards across every device.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              {[
                { icon: "travel_explore", title: "Find Any Topic", desc: "Explain concepts even without notes" },
                { icon: "tune", title: "Tailored to You", desc: "Adapts to level, style & goals" },
                { icon: "forum", title: "ChatGPT-Style Threads", desc: "Saved conversations & web sources" },
              ].map((feat) => (
                <div
                  key={feat.title}
                  className="rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-3.5 space-y-1"
                >
                  <span className="material-symbols-outlined text-lg text-deep-mocha dark:text-dark-primary" aria-hidden="true">
                    {feat.icon}
                  </span>
                  <div className="font-title text-xs font-bold">{feat.title}</div>
                  <div className="font-body text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {feat.desc}
                  </div>
                </div>
              ))}
            </div>

            {errorMsg && (
              <div className="rounded-lg bg-light-error-container text-light-on-error-container px-4 py-3 text-xs font-semibold">
                {errorMsg}
              </div>
            )}

            <div className="pt-2">
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={loading}
                className="inline-flex items-center justify-center gap-3 rounded-full bg-light-primary-container text-light-on-primary-container px-7 py-3.5 font-label text-sm font-semibold transition-colors hover:bg-light-primary hover:text-light-on-primary disabled:opacity-60 cursor-pointer shadow-sm"
              >
                <span className="material-symbols-outlined text-lg" aria-hidden="true">
                  login
                </span>
                <span>{loading ? "Signing in with Google..." : "Continue with Google"}</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-6 flex flex-col items-center justify-center">
            <div className="rounded-2xl bg-soft-beige/65 dark:bg-dark-surface-container-high border border-deep-mocha/15 p-8 w-full max-w-md flex flex-col items-center">
              <RobotMentor
                variant="onboarding"
                sizeClass="w-64 h-64 sm:w-72 sm:h-72"
                lines={[
                  "Welcome to MentoraX! Sign in to begin.",
                  "No notes? Tell me any topic and I'll teach it!",
                  "Set your style in your Profile Dashboard anytime.",
                ]}
              />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
