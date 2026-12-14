"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useState } from "react";
import { describeWriteError, useGraph, useUpdateObject } from "@/client/hooks";
import type { ApiObject } from "@/domain/api-types";
import { formatFocus } from "@/domain/focus";
import { planTasks } from "@/domain/planner";
import { MIN, workedMs } from "@/domain/stopwatch";
import { remainingMs, totalMs } from "@/domain/timer";
import { measuredMinutes, proposedRemaining } from "@/domain/unfinished";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/cn";
import { playSound } from "@/lib/feedback/sound";
import { usePlannerStore } from "@/lib/planner-store";
import { useTimer } from "@/lib/timer-store";
import { localIsoDate } from "@/lib/today";
import { control } from "../create/ObjectForm";
import { parseNumber } from "../create/form-spec";
import { useUi } from "../shell/ui-store";

const button =
  "inline-flex h-10 items-center justify-center rounded-[12px] border px-4 text-[14px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60";

/** What the timer and the stopwatch know about this task, the session in progress included. */
function measuredNow(task: ApiObject, projectId: string | null): number {
  const s = useTimer.getState();
  const createdDay = localIsoDate(new Date(task.createdAt));
  let minutes = measuredMinutes(s.sessions, { title: task.title, projectId, createdDay });
  if (s.task === task.title && s.projectId === projectId) {
    if (s.stopwatch.phase !== "idle")
      minutes += Math.round(workedMs(s.stopwatch, Date.now()) / MIN);
    if (s.timer.running && s.timer.mode === "focus")
      minutes += Math.round((totalMs(s.timer) - remainingMs(s.timer, Date.now())) / MIN);
  }
  return minutes;
}

/** The hours as typed: "1,5" in French, "1.5" in English. */
const hoursText = (minutes: number, locale: string) =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: 2, useGrouping: false }).format(
    minutes / 60,
  );

function Form({ task, onClose }: { task: ApiObject; onClose: () => void }) {
  const { t, locale } = useI18n();
  const graph = useGraph();
  const update = useUpdateObject();
  const pushToast = useUi((s) => s.pushToast);
  const defaultTaskMinutes = usePlannerStore((s) => s.settings.defaultTaskMinutes);
  const d = task.details ?? {};
  const effort = typeof d.effort === "number" ? d.effort : null;
  const already = typeof d.resumeAfter === "string";

  // Read once, when the form opens: the numbers must not move under the person's eyes.
  const [start] = useState(() => {
    const projectId =
      planTasks(graph.data?.nodes ?? [], graph.data?.edges ?? []).find((x) => x.id === task.id)
        ?.projectId ?? null;
    const measured = measuredNow(task, projectId);
    const declared = typeof d.remainingEffort === "number" ? d.remainingEffort : null;
    return {
      measured,
      remaining: proposedRemaining({ effort, declared, measured, defaultTaskMinutes }),
    };
  });
  const [note, setNote] = useState(typeof d.resumeNote === "string" ? d.resumeNote : "");
  const [hours, setHours] = useState(() => hoursText(start.remaining, locale));
  const [error, setError] = useState<string | null>(null);

  const write = async (details: Record<string, unknown>, done: string) => {
    try {
      await update.mutateAsync({
        id: task.id,
        patch: { details: { ...task.details, ...details } },
      });
      pushToast(done);
      onClose();
    } catch (e) {
      playSound("error");
      setError(describeWriteError(e, t));
    }
  };

  const save = () => {
    const n = parseNumber(hours);
    if (n === null || Number.isNaN(n) || n <= 0 || n > 999) {
      setError(t("unfinished.badTime"));
      return;
    }
    playSound("click");
    void write(
      { resumeNote: note.trim(), remainingEffort: n, resumeAfter: localIsoDate() },
      t("unfinished.saved", { title: task.title }),
    );
  };

  return (
    <form
      noValidate
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <label className="flex flex-col gap-1 text-xs text-fg-muted">
        {t("unfinished.note")}
        <textarea
          rows={3}
          maxLength={6000}
          autoFocus
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t("unfinished.notePlaceholder")}
          className={cn(control, "h-auto min-h-20 py-2 text-fg")}
        />
      </label>
      <label className="flex flex-col gap-1 text-xs text-fg-muted">
        {t("unfinished.left")}
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={hours}
          onChange={(e) => setHours(e.target.value)}
          className={cn(control, "num text-fg")}
        />
        <span>
          {t("unfinished.leftHint", {
            effort: formatFocus(effort === null ? defaultTaskMinutes : Math.round(effort * 60)),
            measured: formatFocus(start.measured),
          })}
        </span>
      </label>
      {error && (
        <p role="alert" className="text-[13px] text-fg">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {already && (
          <button
            type="button"
            disabled={update.isPending}
            onClick={() =>
              void write(
                { resumeNote: "", remainingEffort: null, resumeAfter: null },
                t("unfinished.cleared"),
              )
            }
            className={cn(button, "mr-auto border-border-strong hover:bg-sunk")}
          >
            {t("unfinished.clear")}
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          className={cn(button, "border-border-strong hover:bg-sunk")}
        >
          {t("common.cancel")}
        </button>
        <button
          type="submit"
          disabled={update.isPending}
          className={cn(button, "border-fg bg-fg text-bg hover:bg-fg-muted")}
        >
          {t("unfinished.save")}
        </button>
      </div>
    </form>
  );
}

/** The "Not finished" button and its short form, for a task's sheet and for the plan. */
export function UnfinishedButton({ task, className }: { task: ApiObject; className?: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button
          type="button"
          className={className}
          aria-label={t("unfinished.buttonFor", { title: task.title })}
        >
          {t("unfinished.button")}
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay
          className="fade-in fixed inset-0 z-[60] backdrop-blur-[6px]"
          style={{ background: "rgb(20 16 12 / 0.34)" }}
        />
        <Dialog.Content className="pop-in fixed top-1/2 left-1/2 z-[60] flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col gap-3 overflow-y-auto rounded-[22px] border border-border-strong bg-surface p-6 shadow-pop focus:outline-none">
          <Dialog.Title className="text-[19px] font-semibold tracking-[-0.01em]">
            {t("unfinished.title", { title: task.title })}
          </Dialog.Title>
          <Dialog.Description className="text-[13px] text-fg-muted">
            {t("unfinished.intro")}
          </Dialog.Description>
          <Form task={task} onClose={() => setOpen(false)} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
