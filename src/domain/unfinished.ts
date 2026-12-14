import type { FocusSession } from "./timer";

/**
 * "Not finished": how much work is left on a task, as first proposed to the owner (who can change
 * it): the first estimate minus what the timer and the stopwatch measured on it, and never more
 * than what was already declared left.
 */

/**
 * The minutes timed on a task. Sessions know a task by its title and project, not by its id, so
 * those older than the task itself are not counted.
 */
export function measuredMinutes(
  sessions: readonly Pick<FocusSession, "day" | "task" | "projectId" | "minutes">[],
  task: { title: string; projectId: string | null; createdDay: string },
): number {
  return sessions
    .filter(
      (s) => s.task === task.title && s.projectId === task.projectId && s.day >= task.createdDay,
    )
    .reduce((n, s) => n + s.minutes, 0);
}

/** In minutes, never under a quarter of an hour: an unfinished task still has something to do. */
export function proposedRemaining(input: {
  /** The first estimate, in hours. */
  effort: number | null;
  /** The hours already declared left, if the task was left unfinished before. */
  declared: number | null;
  measured: number;
  defaultTaskMinutes: number;
}): number {
  const estimate = input.effort === null ? input.defaultTaskMinutes : input.effort * 60;
  const declared = input.declared === null ? Infinity : input.declared * 60;
  return Math.max(15, Math.round(Math.min(declared, estimate - input.measured)));
}
