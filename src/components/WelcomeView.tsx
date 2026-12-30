import React, { useState } from "react";
import { STREAM_LIST, STREAMS } from "../data/streams";
import { StreamId } from "../types/study";
import { RobotMentor } from "./RobotMentor";

interface WelcomeViewProps {
  selectedStream: StreamId;
  onSelectStream: (stream: StreamId) => void;
  onContinue: () => void;
}

export const WelcomeView: React.FC<WelcomeViewProps> = ({
  selectedStream,
  onSelectStream,
  onContinue,
}) => {
  const [bubbleOverride, setBubbleOverride] = useState<string | null>(null);

  const handleChooseStream = (id: StreamId) => {
    onSelectStream(id);
    setBubbleOverride(`${STREAMS[id].shortName} looks great—let's go!`);
  };

  return (
    <div className="min-h-screen flex flex-col relative overflow-x-clip bg-light-surface dark:bg-dark-surface">
      {/* Subtle Editorial Line-Art Corner Motif */}
      <svg
        className="pointer-events-none absolute -top-10 -right-10 w-80 h-80 text-deep-mocha/10 dark:text-dark-primary/10"
        viewBox="0 0 240 240"
        fill="none"
        aria-hidden="true"
      >
        <path d="M24 210 C80 155, 130 60, 212 28" stroke="currentColor" strokeWidth="1.25" />
        <path d="M48 224 C108 168, 152 80, 224 52" stroke="currentColor" strokeWidth="1" />
        <rect x="160" y="24" width="20" height="20" stroke="currentColor" strokeWidth="1" />
        <rect x="180" y="44" width="20" height="20" stroke="currentColor" strokeWidth="1" />
        <circle cx="136" cy="70" r="14" stroke="currentColor" strokeWidth="1" />
      </svg>

      {/* Minimal Brand Header */}
      <header className="max-w-6xl w-full mx-auto px-6 py-5 flex items-center justify-between relative z-10">
        <div className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-full bg-light-primary-container text-light-on-primary-container flex items-center justify-center">
            <span className="material-symbols-outlined text-lg" aria-hidden="true">
              auto_stories
            </span>
          </span>
          <span className="font-headline text-xl font-bold text-light-on-surface dark:text-dark-on-surface whitespace-nowrap">
            Atelier Mentor
          </span>
        </div>
        <button
          type="button"
          onClick={onContinue}
          className="font-label text-xs font-semibold text-deep-mocha dark:text-dark-primary underline underline-offset-4 hover:opacity-80 cursor-pointer whitespace-nowrap"
        >
          Skip to workspace
        </button>
      </header>

      {/* Center Onboarding Hero */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-6 flex items-center relative z-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center w-full">
          {/* Left Copy & Stream Selector */}
          <div className="lg:col-span-6 flex flex-col gap-6">
            <div className="inline-flex items-center gap-2 self-start rounded-full bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-4 py-1.5">
              <span className="material-symbols-outlined text-base text-deep-mocha dark:text-dark-primary" aria-hidden="true">
                school
              </span>
              <span className="font-label text-xs font-semibold text-light-on-surface dark:text-dark-on-surface">
                Personal Study Companion
              </span>
            </div>

            <h1 className="font-display text-4xl sm:text-[44px] leading-tight font-bold text-light-on-surface dark:text-dark-on-surface text-balance">
              Meet your study mentor!
            </h1>

            <p className="font-body text-base leading-relaxed text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-prose">
              Pick your primary stream of study to unlock tailored oral voice drills, grounded Socratic notes, adaptive quizzes, and Anki flashcards.
            </p>

            {/* Stream Selection Controls */}
            <div className="flex flex-wrap gap-2" role="group" aria-label="Choose your study stream">
              {STREAM_LIST.map((stream) => {
                const active = selectedStream === stream.id;
                return (
                  <button
                    key={stream.id}
                    type="button"
                    onClick={() => handleChooseStream(stream.id)}
                    className={`rounded-full px-4 py-2 font-label text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? "bg-light-primary-container text-light-on-primary-container"
                        : "bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container"
                    }`}
                  >
                    {stream.name}
                  </button>
                );
              })}
            </div>

            <div className="pt-2 flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={onContinue}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-light-primary-container text-light-on-primary-container px-8 py-3.5 font-label text-sm font-semibold transition-colors hover:bg-light-primary hover:text-light-on-primary cursor-pointer"
              >
                <span>Get Started</span>
                <span className="material-symbols-outlined text-lg" aria-hidden="true">
                  arrow_forward
                </span>
              </button>
            </div>
          </div>

          {/* Right: Interactive 3D Caricature Robot */}
          <div className="lg:col-span-6 flex flex-col items-center justify-center">
            <RobotMentor
              variant="onboarding"
              sizeClass="w-72 h-72 sm:w-80 sm:h-80"
              externalBubbleText={bubbleOverride}
              onInteract={() => setBubbleOverride(null)}
              lines={[
                "Need our help now?",
                "I adapt to your study stream!",
                "Tap Get Started whenever you're ready.",
              ]}
            />
          </div>
        </div>
      </main>

      <footer className="max-w-6xl w-full mx-auto px-6 py-4 flex items-center justify-between text-light-on-surface-variant dark:text-dark-on-surface-variant relative z-10 border-t border-light-outline-variant/40 dark:border-dark-outline-variant/40">
        <span className="font-mono text-xs tabular-nums">STEP 01 · CHOOSE STREAM</span>
        <span className="font-label text-xs font-semibold">Voice, Documents &amp; Quiz Ready</span>
      </footer>
    </div>
  );
};
