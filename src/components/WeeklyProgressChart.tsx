import React, { useMemo, useState } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { STREAM_LIST } from "../data/streams";
import { HistoryEntry, StreamId } from "../types/study";

interface WeeklyProgressChartProps {
  history: HistoryEntry[];
  defaultStream: StreamId;
  darkMode: boolean;
  onLogStudySession?: (entry: {
    title: string;
    streamId: StreamId;
    durationMinutes: number;
    scorePct?: number;
  }) => Promise<void>;
}

type MetricView = "combined" | "duration" | "scores";
type WindowRange = 7 | 14;

interface DailyChartPoint {
  dayKey: string;
  dayLabel: string;
  fullDate: string;
  durationMinutes: number;
  avgQuizScore: number | null;
  sessionCount: number;
  quizCount: number;
}

const FALLBACK_DURATION_BY_KIND: Record<HistoryEntry["kind"], number> = {
  quiz: 12,
  guide: 15,
  voice: 10,
  flashcards: 10,
  topic: 8,
  document: 10,
  tutor: 6,
};

function getLocalDayKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: DailyChartPoint }>;
}

const WeeklyTooltip: React.FC<CustomTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;

  return (
    <div className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant px-3.5 py-2.5 shadow-sm text-xs space-y-1.5">
      <div className="font-title font-bold text-light-on-surface dark:text-dark-on-surface">
        {point.fullDate}
      </div>
      <div className="flex items-center justify-between gap-5 text-light-on-surface-variant dark:text-dark-on-surface-variant">
        <span>Study Duration</span>
        <span className="font-mono font-semibold text-light-on-surface dark:text-dark-on-surface tabular-nums">
          {point.durationMinutes} min
        </span>
      </div>
      <div className="flex items-center justify-between gap-5 text-light-on-surface-variant dark:text-dark-on-surface-variant">
        <span>Quiz Score</span>
        <span className="font-mono font-semibold text-light-tertiary dark:text-dark-tertiary tabular-nums">
          {point.avgQuizScore !== null ? `${point.avgQuizScore}%` : "No quiz"}
        </span>
      </div>
      <div className="flex items-center justify-between gap-5 text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant border-t border-light-outline-variant/50 pt-1">
        <span>Sessions logged</span>
        <span className="font-mono tabular-nums">
          {point.sessionCount} ({point.quizCount} quiz{point.quizCount === 1 ? "" : "zes"})
        </span>
      </div>
    </div>
  );
};

export const WeeklyProgressChart: React.FC<WeeklyProgressChartProps> = ({
  history,
  defaultStream,
  darkMode,
  onLogStudySession,
}) => {
  const [metricView, setMetricView] = useState<MetricView>("combined");
  const [windowDays, setWindowDays] = useState<WindowRange>(7);
  const [streamFilter, setStreamFilter] = useState<"all" | StreamId>("all");

  // Optional inline manual session logger (writes directly to Firestore studyHistory)
  const [showLogForm, setShowLogForm] = useState(false);
  const [logTitle, setLogTitle] = useState("");
  const [logStream, setLogStream] = useState<StreamId>(defaultStream);
  const [logMinutes, setLogMinutes] = useState("25");
  const [logScore, setLogScore] = useState("");
  const [logging, setLogging] = useState(false);
  const [logError, setLogError] = useState<string | null>(null);

  const chartData = useMemo<DailyChartPoint[]>(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const buckets = new Map<
      string,
      {
        dayLabel: string;
        fullDate: string;
        durationMinutes: number;
        scoreSum: number;
        quizCount: number;
        sessionCount: number;
      }
    >();
    const orderedKeys: string[] = [];

    for (let offset = windowDays - 1; offset >= 0; offset -= 1) {
      const d = new Date(today);
      d.setDate(today.getDate() - offset);
      const key = getLocalDayKey(d);
      orderedKeys.push(key);
      buckets.set(key, {
        dayLabel:
          windowDays === 7
            ? d.toLocaleDateString("en-US", { weekday: "short" })
            : d.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
        fullDate: d.toLocaleDateString("en-US", {
          weekday: "short",
          month: "short",
          day: "numeric",
        }),
        durationMinutes: 0,
        scoreSum: 0,
        quizCount: 0,
        sessionCount: 0,
      });
    }

    for (const item of history) {
      if (streamFilter !== "all" && item.streamId !== streamFilter) continue;
      const parsedDate = new Date(item.createdAt);
      if (Number.isNaN(parsedDate.getTime())) continue;
      const key = getLocalDayKey(parsedDate);
      const bucket = buckets.get(key);
      if (!bucket) continue;

      const mins =
        typeof item.durationMinutes === "number" && item.durationMinutes > 0
          ? item.durationMinutes
          : FALLBACK_DURATION_BY_KIND[item.kind] ?? 6;

      bucket.durationMinutes += mins;
      bucket.sessionCount += 1;

      if (typeof item.scorePct === "number" && Number.isFinite(item.scorePct)) {
        bucket.scoreSum += item.scorePct;
        bucket.quizCount += 1;
      }
    }

    return orderedKeys.map((key) => {
      const b = buckets.get(key)!;
      return {
        dayKey: key,
        dayLabel: b.dayLabel,
        fullDate: b.fullDate,
        durationMinutes: Math.round(b.durationMinutes),
        avgQuizScore: b.quizCount > 0 ? Math.round(b.scoreSum / b.quizCount) : null,
        sessionCount: b.sessionCount,
        quizCount: b.quizCount,
      };
    });
  }, [history, windowDays, streamFilter]);

  const summary = useMemo(() => {
    const totalMinutes = chartData.reduce((acc, d) => acc + d.durationMinutes, 0);
    const activeDays = chartData.filter((d) => d.sessionCount > 0).length;
    const totalQuizzes = chartData.reduce((acc, d) => acc + d.quizCount, 0);
    const scoredDays = chartData.filter((d) => d.avgQuizScore !== null);
    const periodAvgScore =
      scoredDays.length > 0
        ? Math.round(
            scoredDays.reduce((acc, d) => acc + (d.avgQuizScore ?? 0), 0) / scoredDays.length
          )
        : null;
    return { totalMinutes, activeDays, totalQuizzes, periodAvgScore };
  }, [chartData]);

  const hasAnyData = summary.totalMinutes > 0 || summary.totalQuizzes > 0;

  const colors = {
    bar: darkMode ? "#E0C1A6" : "#98785A",
    barHover: darkMode ? "#F9DEBE" : "#59432F",
    line: darkMode ? "#B8C8D8" : "#24333F",
    dotFill: darkMode ? "#170C00" : "#FFFFFF",
    grid: darkMode ? "#4E453E" : "#E5D8CC",
    axis: darkMode ? "#D2C4BA" : "#4E453E",
  };

  const handleManualLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onLogStudySession) return;
    const mins = Math.round(Number(logMinutes));
    if (!logTitle.trim() || !Number.isFinite(mins) || mins < 1 || mins > 600) {
      setLogError("Enter a session topic and duration between 1 and 600 minutes.");
      return;
    }

    let scoreVal: number | undefined;
    if (logScore.trim() !== "") {
      const parsed = Number(logScore);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
        setLogError("Quiz score must be between 0 and 100%.");
        return;
      }
      scoreVal = Math.round(parsed);
    }

    setLogging(true);
    setLogError(null);
    try {
      await onLogStudySession({
        title: logTitle.trim(),
        streamId: logStream,
        durationMinutes: mins,
        ...(scoreVal !== undefined ? { scorePct: scoreVal } : {}),
      });
      setLogTitle("");
      setLogMinutes("25");
      setLogScore("");
      setShowLogForm(false);
    } catch (err) {
      setLogError(err instanceof Error ? err.message : "Could not log study session.");
    } finally {
      setLogging(false);
    }
  };

  return (
    <section
      aria-label="Weekly study duration and quiz scores"
      className="rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant p-5 sm:p-6 flex flex-col gap-5"
    >
      {/* Header + Interactive Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-light-outline-variant/60 pb-4">
        <div className="space-y-1">
          <h2 className="font-headline text-xl font-bold text-light-on-surface dark:text-dark-on-surface">
            Weekly Study Progress
          </h2>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant font-mono tabular-nums">
            <span>{summary.totalMinutes} min studied</span>
            <span aria-hidden="true">·</span>
            <span>
              {summary.activeDays}/{windowDays} active days
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {summary.totalQuizzes} quiz{summary.totalQuizzes === 1 ? "" : "zes"}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Avg score {summary.periodAvgScore !== null ? `${summary.periodAvgScore}%` : "—"}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Metric Segmented Switch */}
          <div
            role="group"
            aria-label="Chart metrics"
            className="inline-flex items-center p-1 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant/60"
          >
            {(
              [
                { id: "combined", label: "Combined" },
                { id: "duration", label: "Study Time" },
                { id: "scores", label: "Quiz Scores" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMetricView(opt.id)}
                className={`px-3 py-1.5 rounded-md font-label text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  metricView === opt.id
                    ? "bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface shadow-xs"
                    : "text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Window Range Switch */}
          <div
            role="group"
            aria-label="Date window"
            className="inline-flex items-center p-1 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant/60"
          >
            {([7, 14] as const).map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => setWindowDays(days)}
                className={`px-2.5 py-1.5 rounded-md font-mono text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 tabular-nums ${
                  windowDays === days
                    ? "bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface shadow-xs"
                    : "text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface"
                }`}
              >
                {days}d
              </button>
            ))}
          </div>

          {/* Stream Filter */}
          <select
            aria-label="Filter chart by study stream"
            value={streamFilter}
            onChange={(e) => setStreamFilter(e.target.value as "all" | StreamId)}
            className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant px-3 py-1.5 font-label text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-deep-mocha cursor-pointer"
          >
            <option value="all">All Streams</option>
            {STREAM_LIST.map((s) => (
              <option key={s.id} value={s.id}>
                {s.shortName}
              </option>
            ))}
          </select>

          {onLogStudySession && (
            <button
              type="button"
              onClick={() => {
                setShowLogForm((v) => !v);
                setLogError(null);
              }}
              className="rounded-lg bg-light-primary-container text-light-on-primary-container px-3.5 py-1.5 font-label text-xs font-semibold hover:bg-light-primary transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {showLogForm ? "Close" : "+ Log Study Session"}
            </button>
          )}
        </div>
      </div>

      {/* Inline Manual Study Session Logger */}
      {showLogForm && onLogStudySession && (
        <form
          onSubmit={handleManualLog}
          className="rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant p-4 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
        >
          <label className="sm:col-span-4 flex flex-col gap-1">
            <span className="font-label text-xs font-semibold">Topic or Session</span>
            <input
              type="text"
              required
              maxLength={120}
              value={logTitle}
              onChange={(e) => setLogTitle(e.target.value)}
              placeholder="e.g. Organic Reactions Practice"
              className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-deep-mocha"
            />
          </label>

          <label className="sm:col-span-3 flex flex-col gap-1">
            <span className="font-label text-xs font-semibold">Stream</span>
            <select
              value={logStream}
              onChange={(e) => setLogStream(e.target.value as StreamId)}
              className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-deep-mocha"
            >
              {STREAM_LIST.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.shortName}
                </option>
              ))}
            </select>
          </label>

          <label className="sm:col-span-2 flex flex-col gap-1">
            <span className="font-label text-xs font-semibold">Minutes</span>
            <input
              type="number"
              min={1}
              max={600}
              required
              value={logMinutes}
              onChange={(e) => setLogMinutes(e.target.value)}
              className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant px-3 py-1.5 text-xs font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-deep-mocha"
            />
          </label>

          <label className="sm:col-span-2 flex flex-col gap-1">
            <span className="font-label text-xs font-semibold">Quiz % (opt.)</span>
            <input
              type="number"
              min={0}
              max={100}
              value={logScore}
              onChange={(e) => setLogScore(e.target.value)}
              placeholder="e.g. 88"
              className="rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant px-3 py-1.5 text-xs font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-deep-mocha"
            />
          </label>

          <div className="sm:col-span-1 flex justify-end">
            <button
              type="submit"
              disabled={logging}
              className="w-full rounded-lg bg-light-primary-container text-light-on-primary-container px-3 py-1.5 font-label text-xs font-semibold hover:bg-light-primary disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {logging ? "..." : "Save"}
            </button>
          </div>

          {logError && (
            <div className="sm:col-span-12 text-xs text-light-error font-semibold">
              {logError}
            </div>
          )}
        </form>
      )}

      {/* Explicit Accessible Legend */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
        <div className="flex flex-wrap items-center gap-5">
          {metricView !== "scores" && (
            <div className="flex items-center gap-2">
              <span
                className="w-3 h-3 rounded-xs inline-block"
                style={{ backgroundColor: colors.bar }}
                aria-hidden="true"
              />
              <span className="font-label font-semibold">Study Duration (min)</span>
            </div>
          )}
          {metricView !== "duration" && (
            <div className="flex items-center gap-2">
              <span
                className="w-4 h-0.5 inline-block relative"
                style={{ backgroundColor: colors.line }}
                aria-hidden="true"
              />
              <span className="font-label font-semibold">Quiz Score (%)</span>
            </div>
          )}
        </div>
        <span className="font-mono text-[11px]">
          Hover any day for session breakdown
        </span>
      </div>

      {/* Recharts Visualization Canvas or Empty State */}
      {!hasAnyData ? (
        <div className="h-[260px] rounded-lg border border-dashed border-light-outline-variant dark:border-dark-outline-variant flex flex-col items-center justify-center text-center px-6 gap-3 bg-light-surface-container-low/40 dark:bg-dark-surface-container-low/40">
          <span className="material-symbols-outlined text-3xl text-warm-taupe" aria-hidden="true">
            insights
          </span>
          <div className="space-y-1 max-w-md">
            <h3 className="font-title text-sm font-bold text-light-on-surface dark:text-dark-on-surface">
              No study activity recorded for this filter yet
            </h3>
            <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Every quiz, topic discovery, study guide, flashcard deck, and oral drill you complete automatically plots here across time.
            </p>
          </div>
          {onLogStudySession && !showLogForm && (
            <button
              type="button"
              onClick={() => setShowLogForm(true)}
              className="rounded-lg bg-light-primary-container text-light-on-primary-container px-4 py-2 font-label text-xs font-semibold hover:bg-light-primary cursor-pointer"
            >
              Log First Study Session
            </button>
          )}
        </div>
      ) : (
        <div className="w-full h-[290px]" role="region" aria-label="Study duration and quiz score chart">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={chartData}
              margin={{ top: 12, right: 12, left: -8, bottom: 4 }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke={colors.grid}
              />
              <XAxis
                dataKey="dayLabel"
                tick={{ fill: colors.axis, fontSize: 11, fontFamily: "Source Code Pro, monospace" }}
                axisLine={{ stroke: colors.grid }}
                tickLine={false}
                dy={6}
              />
              {metricView !== "scores" && (
                <YAxis
                  yAxisId="duration"
                  orientation="left"
                  allowDecimals={false}
                  tickFormatter={(v) => `${v}m`}
                  tick={{ fill: colors.axis, fontSize: 11, fontFamily: "Source Code Pro, monospace" }}
                  axisLine={false}
                  tickLine={false}
                  width={44}
                />
              )}
              {metricView !== "duration" && (
                <YAxis
                  yAxisId="score"
                  orientation={metricView === "scores" ? "left" : "right"}
                  domain={[0, 100]}
                  ticks={[0, 25, 50, 75, 100]}
                  tickFormatter={(v) => `${v}%`}
                  tick={{ fill: colors.line, fontSize: 11, fontFamily: "Source Code Pro, monospace" }}
                  axisLine={false}
                  tickLine={false}
                  width={44}
                />
              )}
              <Tooltip
                content={<WeeklyTooltip />}
                cursor={{
                  fill: darkMode ? "rgba(224, 193, 166, 0.08)" : "rgba(152, 120, 90, 0.09)",
                }}
              />
              {metricView !== "scores" && (
                <Bar
                  yAxisId="duration"
                  dataKey="durationMinutes"
                  name="Study Duration (min)"
                  fill={colors.bar}
                  radius={[6, 6, 0, 0]}
                  maxBarSize={38}
                />
              )}
              {metricView !== "duration" && (
                <Line
                  yAxisId="score"
                  type="monotone"
                  dataKey="avgQuizScore"
                  name="Quiz Score (%)"
                  stroke={colors.line}
                  strokeWidth={2.5}
                  connectNulls
                  dot={{
                    r: 4,
                    fill: colors.dotFill,
                    stroke: colors.line,
                    strokeWidth: 2,
                  }}
                  activeDot={{
                    r: 6,
                    fill: colors.line,
                    stroke: colors.dotFill,
                    strokeWidth: 2,
                  }}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
};
