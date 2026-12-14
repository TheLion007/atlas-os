"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ApiObject } from "@/domain/api-types";
import { diffDays } from "@/domain/dates";
import { formatFocus } from "@/domain/focus";
import { blockEnd, type Plan } from "@/domain/planner";
import { projectColor } from "@/design/palette";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/cn";
import { playSound } from "@/lib/feedback/sound";
import { hrefKeepingState } from "../shell/nav";
import { Padlock } from "./Padlock";
import { UnfinishedButton } from "./Unfinished";

const SHOWN_DAYS = 14;

/**
 * The planned calendar: for each of the next days, the blocks of work the planner placed, in
 * order, with why each one is there (overdue, deadline, priority) and how full the day is. A
 * padlock marks what is planned here but never exported.
 */
export function PlanView({
  plan,
  byId,
  hidden,
}: {
  plan: Plan;
  byId: ReadonlyMap<string, ApiObject>;
  /** Ids a padlock keeps on this computer. */
  hidden: ReadonlySet<string>;
}) {
  const { t, locale } = useI18n();
  const params = useSearchParams();
  const fmt = (d: string, opts: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...opts }).format(
      new Date(`${d}T12:00:00Z`),
    );
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const colorOf = (id: string | null) => {
    const p = id ? byId.get(id) : undefined;
    return p ? projectColor(p.color, p.id) : "var(--color-fg-subtle)";
  };
  const blocks = plan.days.flatMap((d) => d.blocks);
  const days = plan.days.slice(0, SHOWN_DAYS);
  const reasonLabel = {
    overdue: t("plan.reason.overdue"),
    due: t("plan.reason.due"),
    deadline: t("plan.reason.deadline"),
    priority: t("plan.reason.priority"),
  } as const;

  return (
    <div className="flex flex-col gap-3 p-4" data-testid="plan-view">
      <p role="status" className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-fg-muted">
        <span>{t("plan.summary", { count: blocks.length, days: plan.days.length })}</span>
        {plan.late.length > 0 && (
          <span className="font-semibold text-accent-ink">
            {t("plan.lateCount", { count: plan.late.length })}
          </span>
        )}
        {plan.unscheduled.length > 0 && (
          <span>{t("plan.unscheduledCount", { count: plan.unscheduled.length })}</span>
        )}
      </p>

      {blocks.length === 0 && plan.unscheduled.length === 0 && (
        <p className="rounded-[14px] border border-dashed border-border px-4 py-6 text-center text-[13px] text-fg-muted">
          {t("plan.empty")}
        </p>
      )}

      <ol className="flex flex-col gap-2">
        {days.map((d) => {
          const n = diffDays(plan.today, d.day);
          const rel = n === 0 ? t("cal.relToday") : n === 1 ? t("cal.relTomorrow") : null;
          if (d.capacity === 0 && d.blocks.length === 0)
            return (
              <li
                key={d.day}
                className="flex items-center gap-3 px-2 py-1 text-[11.5px] text-fg-subtle"
              >
                <span className="num w-[150px]">
                  {cap(fmt(d.day, { weekday: "long", day: "numeric", month: "short" }))}
                </span>
                {t("plan.dayOff")}
              </li>
            );
          const fill = d.capacity ? Math.min(1, d.minutes / d.capacity) : 0;
          return (
            <li
              key={d.day}
              className={cn(
                "rounded-[14px] border border-border px-3 py-[10px]",
                n === 0 && "border-accent/50 bg-accent-soft/40",
              )}
            >
              <div className="flex items-center gap-3">
                <h3 className="text-[13.5px] font-semibold">
                  {cap(fmt(d.day, { weekday: "long", day: "numeric", month: "long" }))}
                  {rel && (
                    <span className="ml-2 text-[11px] font-normal text-accent-ink">{rel}</span>
                  )}
                </h3>
                <span className="flex-1" />
                <span className="num text-[11px] text-fg-subtle">
                  {t("plan.load", {
                    used: formatFocus(d.minutes),
                    capacity: formatFocus(d.capacity),
                  })}
                </span>
                <span
                  className="h-[6px] w-[64px] overflow-hidden rounded-full bg-sunk"
                  aria-hidden="true"
                >
                  <span
                    className="block h-full rounded-full bg-accent"
                    style={{ width: `${Math.round(fill * 100)}%` }}
                  />
                </span>
              </div>
              {d.blocks.length === 0 ? (
                <p className="mt-1 text-[12px] text-fg-subtle">{t("plan.free")}</p>
              ) : (
                <ul className="mt-2 flex flex-col divide-y divide-border">
                  {d.blocks.map((b) => {
                    const project = b.projectId ? byId.get(b.projectId) : undefined;
                    const locked = hidden.has(b.taskId);
                    return (
                      <li
                        key={`${b.taskId}-${b.part}`}
                        className="group flex items-center gap-3 py-[7px] text-[12.5px]"
                      >
                        <span className="num w-[86px] flex-none text-[11px] text-fg-subtle">
                          {b.start}–{blockEnd(b)}
                        </span>
                        <i
                          className="size-2 flex-none rounded-full"
                          style={{ background: colorOf(b.projectId) }}
                          aria-hidden="true"
                        />
                        <span className="flex min-w-0 flex-1 flex-col">
                          <Link
                            href={hrefKeepingState(`/objects/${b.taskId}`, params)}
                            onClick={() => playSound("click")}
                            className="truncate font-semibold hover:underline"
                          >
                            {b.title}
                            {b.part > 1 && (
                              <span className="ml-1 font-normal text-fg-subtle">
                                {t("plan.part", { part: b.part })}
                              </span>
                            )}
                          </Link>
                          <span className="truncate text-[11px] text-fg-subtle">
                            {project?.title ?? t("plan.inbox")}
                            {b.due
                              ? ` · ${t("plan.dueOn", { date: fmt(b.due, { day: "numeric", month: "short" }) })}`
                              : ""}
                            {b.intensity !== "medium" && ` · ${t(`plan.intensity.${b.intensity}`)}`}
                          </span>
                          {b.beyondLimit && (
                            <span className="text-[11px] text-accent-ink">
                              {t(
                                b.reason === "overdue"
                                  ? "plan.extraHeavy.overdue"
                                  : "plan.extraHeavy.deadline",
                              )}
                            </span>
                          )}
                          {b.note && (
                            <span className="line-clamp-2 text-[11.5px] break-words text-fg-muted">
                              {t("plan.resume")} : {b.note}
                            </span>
                          )}
                        </span>
                        {locked && (
                          <span title={t("plan.lockedHint")} className="text-fg-subtle">
                            <Padlock locked size={13} />
                            <span className="sr-only">{t("plan.lockedHint")}</span>
                          </span>
                        )}
                        {byId.has(b.taskId) && (
                          <UnfinishedButton
                            task={byId.get(b.taskId) as ApiObject}
                            // Always there on today's blocks; on later days it shows on the row
                            // under the pointer or the keyboard, to keep the plan quiet.
                            className={cn(
                              "flex-none rounded-full border border-border px-2 py-[2px] text-[10.5px] text-fg-muted transition-opacity hover:bg-sunk hover:text-fg",
                              n !== 0 &&
                                "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
                            )}
                          />
                        )}
                        {/* The pill says "Resuming" unless something more urgent holds it. */}
                        {b.resume && (b.late || b.reason !== "priority") && (
                          <span className="flex-none text-[10.5px] text-fg-muted">
                            {t("plan.resume")}
                          </span>
                        )}
                        <span
                          className={cn(
                            "flex-none rounded-full px-2 py-[2px] text-[10.5px]",
                            b.late
                              ? "bg-accent text-on-accent"
                              : b.reason === "priority" && !b.resume
                                ? "bg-sunk text-fg-muted"
                                : "bg-accent-soft text-accent-ink",
                          )}
                        >
                          {b.late
                            ? t("plan.late")
                            : b.resume && b.reason === "priority"
                              ? t("plan.resume")
                              : reasonLabel[b.reason]}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ol>

      {plan.unscheduled.length > 0 && (
        <section className="rounded-[14px] border border-dashed border-border px-3 py-[10px]">
          <h3 className="text-[13px] font-semibold">{t("plan.unscheduled")}</h3>
          <p className="mt-1 text-[11.5px] text-fg-subtle">{t("plan.unscheduledHint")}</p>
          <ul className="mt-2 flex flex-col gap-1 text-[12.5px]">
            {plan.unscheduled.map(({ task, minutesLeft }) => (
              <li key={task.id} className="flex items-center gap-2">
                <i
                  className="size-2 flex-none rounded-full"
                  style={{ background: colorOf(task.projectId) }}
                  aria-hidden="true"
                />
                <Link
                  href={hrefKeepingState(`/objects/${task.id}`, params)}
                  className="min-w-0 flex-1 truncate hover:underline"
                >
                  {task.title}
                </Link>
                <span className="num text-[11px] text-fg-subtle">{formatFocus(minutesLeft)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
