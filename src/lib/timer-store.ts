"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import {
  finishNow,
  initialTimer,
  pause,
  reset,
  setMinutes,
  start,
  tick,
  type Completion,
  type FocusSession,
  type TimerState,
} from "@/domain/timer";
import {
  applySettings,
  beat,
  checkReview,
  cleanSettings,
  DEFAULT_SETTINGS,
  initialStopwatch,
  keepGoing,
  pause as swPause,
  postponeBreak,
  resume as swResume,
  skipBreak,
  start as swStart,
  stop as swStop,
  stopAt,
  tick as swTick,
  type StopwatchEvent,
  type StopwatchResult,
  type StopwatchSettings,
  type StopwatchState,
} from "@/domain/stopwatch";

export const TIMER_KEY = "atlas-timer";
const KEEP = 600;

const pad = (n: number) => String(n).padStart(2, "0");
const hhmm = (ms: number) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const dayOf = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** What a session is run with: the countdown timer, or the stopwatch that counts up. */
export type SessionMode = "timer" | "stopwatch";

interface TimerStore {
  timer: TimerState;
  mode: SessionMode;
  stopwatch: StopwatchState;
  swSettings: StopwatchSettings;
  projectId: string | null;
  /** The task being worked on (its title), or null for free work. */
  task: string | null;
  sessions: FocusSession[];
  /** Breaks lived through to the end, per day, so "pauses respectées" is honest. */
  breaks: Record<string, number>;

  toggle: (now: number) => void;
  resetTimer: () => void;
  finish: (now: number) => Completion;
  tick: (now: number) => Completion;
  setMinutes: (minutes: number) => void;
  setProject: (projectId: string | null, task?: string | null) => void;
  setTask: (task: string | null) => void;

  setMode: (mode: SessionMode) => void;
  /** Start, pause or resume the stopwatch. */
  swToggle: (now: number) => void;
  /** Ends the stopwatch and records the real time worked. */
  swFinish: (now: number) => StopwatchResult | null;
  /** Ends it as of a moment the person gives (after a sleep, a restart, a forgotten stopwatch). */
  swFinishAt: (at: number, now: number) => StopwatchResult | null;
  /** Advances breaks and questions to `now`; says which break event happened, if any. */
  swTick: (now: number) => StopwatchEvent;
  swSkipBreak: (now: number) => void;
  swPostpone: (now: number) => void;
  swKeepGoing: (now: number) => void;
  setSwSettings: (patch: Partial<StopwatchSettings>, now: number) => void;
  /** Corrects the duration of a recorded session. */
  editSession: (id: string, minutes: number) => void;
  /** Adds sessions timed elsewhere (a paired phone); one already here keeps what it says. */
  importSessions: (incoming: FocusSession[]) => void;
}

function recordWork(s: TimerStore, done: StopwatchResult | null): Partial<TimerStore> {
  if (!done) return {};
  const session: FocusSession = {
    id: `${done.endedAt}`,
    day: dayOf(done.endedAt),
    from: hhmm(done.startedAt),
    to: hhmm(done.endedAt),
    projectId: s.projectId,
    task: s.task,
    minutes: done.minutes,
  };
  return { sessions: [...s.sessions, session].slice(-KEEP) };
}

function record(s: TimerStore, done: Completion): Partial<TimerStore> {
  if (!done) return {};
  if (done.kind === "break") {
    const day = dayOf(Date.now());
    return { breaks: { ...s.breaks, [day]: (s.breaks[day] ?? 0) + 1 } };
  }
  const session: FocusSession = {
    id: `${done.endedAt}`,
    day: dayOf(done.endedAt),
    from: hhmm(done.startedAt),
    to: hhmm(done.endedAt),
    projectId: s.projectId,
    task: s.task,
    minutes: done.minutes,
  };
  return { sessions: [...s.sessions, session].slice(-KEEP) };
}

const storage = createJSONStorage(() => {
  try {
    return window.localStorage;
  } catch {
    return { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  }
});

export const useTimer = create<TimerStore>()(
  persist(
    (set, get) => ({
      timer: initialTimer(25),
      mode: "timer" as SessionMode,
      stopwatch: initialStopwatch(),
      swSettings: DEFAULT_SETTINGS,
      projectId: null,
      task: null,
      sessions: [],
      breaks: {},

      toggle: (now) => {
        const { timer } = get();
        if (timer.mode === "break") return;
        set({ timer: timer.running ? pause(timer, now) : start(timer, now) });
      },
      resetTimer: () => set((s) => ({ timer: reset(s.timer) })),
      finish: (now) => {
        const r = finishNow(get().timer, now);
        set((s) => ({ timer: r.state, ...record(s, r.done) }));
        return r.done;
      },
      tick: (now) => {
        const r = tick(get().timer, now);
        if (r.state !== get().timer) set((s) => ({ timer: r.state, ...record(s, r.done) }));
        return r.done;
      },
      setMinutes: (minutes) => set((s) => ({ timer: setMinutes(s.timer, minutes) })),
      setProject: (projectId, task = null) => set({ projectId, task }),
      setTask: (task) => set({ task }),

      setMode: (mode) => {
        const { timer, stopwatch } = get();
        if (timer.running || timer.mode === "break" || stopwatch.phase !== "idle") return;
        set({ mode });
      },
      swToggle: (now) => {
        const { stopwatch: w, swSettings } = get();
        set({
          stopwatch:
            w.phase === "idle"
              ? swStart(w, now, swSettings)
              : w.phase === "working"
                ? swPause(w, now)
                : w.phase === "paused"
                  ? swResume(w, now)
                  : w,
        });
      },
      swFinish: (now) => {
        const r = swStop(get().stopwatch, now);
        set((s) => ({ stopwatch: r.state, ...recordWork(s, r.done) }));
        return r.done;
      },
      swFinishAt: (at, now) => {
        const r = stopAt(get().stopwatch, at, now);
        set((s) => ({ stopwatch: r.state, ...recordWork(s, r.done) }));
        return r.done;
      },
      swTick: (now) => {
        const { stopwatch, swSettings } = get();
        if (stopwatch.phase === "idle") return null;
        // Look first (a gap is judged against the last heartbeat), then advance, then beat.
        const asked = checkReview(stopwatch, now);
        const r = swTick(asked, now, swSettings);
        const next = r.state.review ? r.state : beat(r.state, now);
        if (next !== stopwatch) set({ stopwatch: next });
        return r.event;
      },
      swSkipBreak: (now) =>
        set((s) => ({ stopwatch: skipBreak(s.stopwatch, now, s.swSettings).state })),
      swPostpone: (now) => set((s) => ({ stopwatch: postponeBreak(s.stopwatch, now).state })),
      swKeepGoing: (now) => set((s) => ({ stopwatch: keepGoing(s.stopwatch, now) })),
      setSwSettings: (patch, now) =>
        set((s) => {
          const swSettings = cleanSettings({ ...s.swSettings, ...patch });
          return { swSettings, stopwatch: applySettings(s.stopwatch, now, swSettings) };
        }),
      importSessions: (incoming) =>
        set((s) => {
          const known = new Set(s.sessions.map((x) => x.id));
          const added = incoming.filter((x) => !known.has(x.id));
          if (added.length === 0) return {};
          const sessions = [...s.sessions, ...added].sort((a, b) => Number(a.id) - Number(b.id));
          return { sessions: sessions.slice(-KEEP) };
        }),
      editSession: (id, minutes) =>
        set((s) => ({
          sessions: s.sessions.map((x) =>
            x.id === id
              ? { ...x, minutes: Math.min(1440, Math.max(1, Math.round(minutes) || 1)) }
              : x,
          ),
        })),
    }),
    {
      name: TIMER_KEY,
      version: 1,
      storage,
      // Hydrated in an effect (like the other preferences), so the first render matches the server's.
      skipHydration: true,
      partialize: (s) => ({
        timer: s.timer,
        mode: s.mode,
        stopwatch: s.stopwatch,
        swSettings: s.swSettings,
        projectId: s.projectId,
        task: s.task,
        sessions: s.sessions,
        breaks: s.breaks,
      }),
    },
  ),
);
