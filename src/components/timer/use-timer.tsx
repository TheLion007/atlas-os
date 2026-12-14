"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useGraph } from "@/client/hooks";
import type { ApiObject } from "@/domain/api-types";
import { descendantsOf } from "@/domain/project-view";
import { useI18n } from "@/i18n/I18nProvider";
import { celebrate, useFeedback } from "@/lib/feedback/celebrate";
import { usePrefs } from "@/lib/feedback/prefs";
import { playSound } from "@/lib/feedback/sound";
import { phoneSessions } from "@/client/phone";
import { usePhoneNotes } from "./use-phone-notes";
import { useTimer } from "@/lib/timer-store";
import { remainingMs, SESSION_POINTS, totalMs, type Completion } from "@/domain/timer";
import { MIN as MS_MIN, type StopwatchEvent } from "@/domain/stopwatch";
import { desktopBridge } from "@/lib/desktop";
import { useUi } from "../shell/ui-store";
import { StopwatchOverlay } from "./StopwatchOverlay";

/** The time left on the timer, refreshed while it runs. */
export function useRemaining(): number {
  const timer = useTimer((s) => s.timer);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!timer.running) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [timer.running]);
  // A stale `now` can only overstate the time for a quarter of a second after a start.
  return Math.min(totalMs(timer), remainingMs(timer, now));
}

/** "25:00". */
export function clock(ms: number): string {
  const s = Math.ceil(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/** How much of the current countdown is left, 0–1. */
export function useFraction(): number {
  const left = useRemaining();
  const timer = useTimer((s) => s.timer);
  return Math.min(1, Math.max(0, left / totalMs(timer)));
}

export interface TimerTarget {
  projects: ApiObject[];
  projectId: string | null;
  /** Open tasks of the chosen project, most urgent first. */
  tasks: ApiObject[];
  /** The task title being focused on; "" means free work. */
  task: string;
}

const dueOf = (n: ApiObject): string => {
  const d = n.details?.due;
  return typeof d === "string" && d ? d : "9999";
};

/**
 * What the timer is aimed at: the chosen project and task, or by default the first project and its
 * most urgent open task. Nothing is stored until you choose or start.
 */
export function useTimerTarget(): TimerTarget {
  const graph = useGraph();
  const chosenProject = useTimer((s) => s.projectId);
  const chosenTask = useTimer((s) => s.task);
  const nodes = useMemo(() => graph.data?.nodes ?? [], [graph.data]);
  const edges = useMemo(() => graph.data?.edges ?? [], [graph.data]);
  const projects = useMemo(
    () =>
      nodes
        .filter((n) => n.type === "project" && n.status !== "dropped")
        .sort((a, b) => a.title.localeCompare(b.title)),
    [nodes],
  );
  const projectId = projects.find((p) => p.id === chosenProject)?.id ?? projects[0]?.id ?? null;
  const tasks = useMemo(() => {
    if (!projectId) return [];
    const inside = descendantsOf(projectId, edges);
    return nodes
      .filter(
        (n) =>
          n.type === "task" && inside.has(n.id) && (n.status === "draft" || n.status === "active"),
      )
      .sort((a, b) => dueOf(a).localeCompare(dueOf(b)));
  }, [nodes, edges, projectId]);
  const task =
    chosenTask !== null && (chosenTask === "" || tasks.some((x) => x.title === chosenTask))
      ? chosenTask
      : (tasks[0]?.title ?? "");
  return { projects, projectId, tasks, task };
}

/** What the end of a session or a break does to the person: sound, points, confetti, a word. */
export function useTimerEffects() {
  const { t } = useI18n();
  const pushToast = useUi((s) => s.pushToast);
  return useCallback(
    (done: Completion) => {
      if (!done) return;
      if (done.kind === "focus") {
        usePrefs.getState().addPoints(SESSION_POINTS);
        celebrate();
        pushToast(t("tm.sessionDone"), undefined, SESSION_POINTS);
      } else {
        playSound("create");
        useFeedback.getState().react("happy", t("tm.sayRested"));
        pushToast(t("tm.breakDone"));
      }
    },
    [pushToast, t],
  );
}

/** The timer's three buttons, with the right reaction to each (and to a forbidden one). */
export function useTimerActions() {
  const { t } = useI18n();
  const effects = useTimerEffects();
  const target = useTimerTarget();
  const store = useTimer;
  return {
    toggle: () => {
      const s = store.getState();
      if (s.stopwatch.phase !== "idle") {
        // One thing at a time: a running stopwatch is not shadowed by a countdown.
        playSound("error");
        useFeedback.getState().react("sleep", t("tm.sw.busy"));
        return;
      }
      if (s.timer.mode === "break") {
        playSound("error");
        useFeedback.getState().react("sleep", t("tm.sayBreak"));
        return;
      }
      playSound("click");
      const starting = !s.timer.running;
      if (starting) s.setProject(target.projectId, target.task);
      s.toggle(Date.now());
      if (starting) useFeedback.getState().react("happy", t("tm.sayGo"));
    },
    reset: () => {
      const s = store.getState();
      if (s.timer.mode === "break") {
        playSound("error");
        useFeedback.getState().react("sleep", t("tm.sayNoReset"));
        return;
      }
      playSound("click");
      s.resetTimer();
    },
    finish: () => {
      const s = store.getState();
      if (s.timer.mode === "break") {
        playSound("error");
        return;
      }
      effects(s.finish(Date.now()));
    },
  };
}

/** The timer's start/pause as one stable callback, for key handlers and the palette. */
export function useTimerToggle(): () => void {
  const actions = useTimerActions();
  const ref = useRef(actions.toggle);
  useEffect(() => {
    ref.current = actions.toggle;
  });
  return useCallback(() => ref.current(), []);
}

/**
 * Keeps the timer honest wherever you are in the app: it rehydrates the saved state, and ends a
 * session or a break when its time is up (also when the tab was asleep and just woke).
 */
export function TimerEngine() {
  usePhoneNotes();
  const effects = useTimerEffects();
  const onBreakEvent = useBreakEvents();
  useEffect(() => {
    // What a phone timed is added to the list: at opening, then every minute.
    const fetchPhone = () =>
      void phoneSessions()
        .then((r) => useTimer.getState().importSessions(r.sessions))
        .catch(() => {});
    let id: number | undefined;
    void Promise.resolve(useTimer.persist.rehydrate()).then(() => {
      fetchPhone();
      id = window.setInterval(fetchPhone, 60_000);
    });
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    const run = () => {
      const now = Date.now();
      effects(useTimer.getState().tick(now));
      onBreakEvent(useTimer.getState().swTick(now));
    };
    const id = window.setInterval(run, 1000);
    document.addEventListener("visibilitychange", run);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", run);
    };
  }, [effects, onBreakEvent]);
  return <StopwatchOverlay />;
}

/** Time worked on the stopwatch, refreshed while it counts or rests. */
export function useStopwatchNow(): number {
  const phase = useTimer((s) => s.stopwatch.phase);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (phase !== "working" && phase !== "resting") return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [phase]);
  return now;
}

/** "1:05:09" — the stopwatch has no upper limit, so hours come first when needed. */
export function clockHms(ms: number): string {
  const s = Math.floor(Math.max(0, ms) / 1000);
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** "1 h 05" / "12 min" for a duration in ms, as the day's summary writes it. */
export function workedLabel(ms: number): string {
  const m = Math.round(ms / MS_MIN);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
}

/** Tells the person with a system notification (the desktop app), when they allow it. */
export function notify(title: string, body: string): void {
  try {
    const bridge = desktopBridge();
    if (bridge?.notify) void bridge.notify(title, body);
    else if (typeof Notification !== "undefined" && Notification.permission === "granted")
      new Notification(title, { body });
  } catch {
    /* a notification that cannot be shown is not worth an error */
  }
}

/** A break begins or ends: Pip, a toast, a sound and a system notification say so. */
export function useBreakEvents() {
  const { t } = useI18n();
  const pushToast = useUi((s) => s.pushToast);
  return useCallback(
    (event: StopwatchEvent) => {
      if (event === "break-start") {
        const rest = useTimer.getState().swSettings.restMin;
        const text = t("tm.sw.breakToast", { count: rest });
        playSound("create");
        useFeedback.getState().react("sleep", t("tm.sw.sayRest"));
        pushToast(text);
        notify(t("tm.sw.rest"), text);
      } else if (event === "break-end") {
        playSound("create");
        useFeedback.getState().react("happy", t("tm.sw.sayRestOver"));
        pushToast(t("tm.sw.breakOverToast"));
        notify(t("tm.sw.rest"), t("tm.sw.breakOverToast"));
      }
    },
    [pushToast, t],
  );
}

/** The stopwatch's buttons, with the right reaction to each. */
export function useStopwatchActions() {
  const { t } = useI18n();
  const pushToast = useUi((s) => s.pushToast);
  const target = useTimerTarget();
  const store = useTimer;
  return {
    toggle: () => {
      const s = store.getState();
      if (s.timer.running || s.timer.mode === "break") {
        playSound("error");
        return;
      }
      playSound("click");
      const starting = s.stopwatch.phase === "idle";
      if (starting) s.setProject(target.projectId, target.task);
      s.swToggle(Date.now());
      if (starting) useFeedback.getState().react("happy", t("tm.sw.sayGo"));
    },
    finish: () => {
      const s = store.getState();
      if (s.stopwatch.phase === "idle") return;
      const now = Date.now();
      const done = s.swFinish(now);
      playSound("click");
      pushToast(
        done
          ? t("tm.sw.recorded", { time: workedLabel(done.minutes * MS_MIN) })
          : t("tm.sw.tooShort"),
      );
    },
    skip: () => {
      playSound("click");
      store.getState().swSkipBreak(Date.now());
    },
    postpone: () => {
      playSound("click");
      store.getState().swPostpone(Date.now());
    },
  };
}
