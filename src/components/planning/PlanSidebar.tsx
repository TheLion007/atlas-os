"use client";

import { useState } from "react";
import { describeWriteError, useUpdateObject } from "@/client/hooks";
import { downloadIcs, type PlanContext } from "@/client/planning";
import type { ApiObject } from "@/domain/api-types";
import { formatFocus } from "@/domain/focus";
import { MAX_HEAVY_PER_DAY, moveInOrder } from "@/domain/planner";
import { projectColor } from "@/design/palette";
import { useI18n } from "@/i18n/I18nProvider";
import { cn } from "@/lib/cn";
import { useFeedback } from "@/lib/feedback/celebrate";
import { playSound } from "@/lib/feedback/sound";
import { usePlannerStore } from "@/lib/planner-store";
import { useUi } from "../shell/ui-store";
import { ExternalCalendars } from "./ExternalCalendars";
import { Padlock } from "./Padlock";

const card =
  "flex flex-col gap-2 rounded-[20px] border border-border bg-surface p-[18px] shadow-card";
const smallBtn =
  "grid size-7 place-items-center rounded-[8px] border border-border-strong bg-surface text-[12px] transition-[background-color,transform] hover:bg-sunk active:scale-90 disabled:opacity-30";
const LOADS = [60, 90, 120, 180, 240, 300, 360, 420, 480];

/**
 * What steers the plan: the order of the projects (main, secondary…), the padlock of each one,
 * how much work a day may hold and on which days, and the ways out (an .ics file, and the
 * optional external calendars).
 */
export function PlanSidebar({
  order,
  context,
}: {
  /** The projects, in planning order. */
  order: readonly ApiObject[];
  context: PlanContext;
}) {
  const { t, locale } = useI18n();
  const update = useUpdateObject();
  const pushToast = useUi((s) => s.pushToast);
  const react = useFeedback((s) => s.react);
  const settings = usePlannerStore((s) => s.settings);
  const setSettings = usePlannerStore((s) => s.set);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);

  const rankName = (k: number) =>
    k === 0
      ? t("plan.rank.main")
      : k === 1
        ? t("plan.rank.secondary")
        : t("plan.rank.nth", { n: k + 1 });

  const move = async (id: string, dir: -1 | 1) => {
    if (busy) return;
    setBusy(true);
    playSound("click");
    try {
      const next = moveInOrder(
        order.map((p) => p.id),
        id,
        dir,
      );
      for (const { id: pid, rank } of next) {
        const p = order.find((x) => x.id === pid);
        if (!p || p.details?.planRank === rank) continue;
        await update.mutateAsync({ id: pid, patch: { details: { ...p.details, planRank: rank } } });
      }
      react("happy", null);
      pushToast(t("plan.replanned"));
    } catch (e) {
      playSound("error");
      pushToast(describeWriteError(e, t));
    } finally {
      setBusy(false);
    }
  };

  const toggleLock = (p: ApiObject) => {
    const locked = p.details?.locked === true;
    playSound("click");
    update.mutate(
      { id: p.id, patch: { details: { ...p.details, locked: !locked } } },
      {
        onSuccess: () =>
          pushToast(t(locked ? "plan.unlockedToast" : "plan.lockedToast", { title: p.title })),
        onError: (e) => {
          playSound("error");
          pushToast(describeWriteError(e, t));
        },
      },
    );
  };

  const exportIcs = async () => {
    setExporting(true);
    playSound("click");
    try {
      await downloadIcs(context);
      pushToast(t("plan.exported"));
    } catch (e) {
      playSound("error");
      pushToast(describeWriteError(e, t));
    } finally {
      setExporting(false);
    }
  };

  const dayNames = Array.from({ length: 7 }, (_, i) =>
    new Intl.DateTimeFormat(locale, { weekday: "narrow", timeZone: "UTC" }).format(
      new Date(Date.UTC(2026, 11, 7 + i)), // 7 Dec 2026 is a Monday
    ),
  );

  return (
    <>
      <section className={card} aria-labelledby="plan-order">
        <h2 id="plan-order" className="font-display text-[17px] font-bold">
          {t("plan.order")}
        </h2>
        <p className="text-[11.5px] text-fg-subtle">{t("plan.orderHint")}</p>
        {order.length === 0 && (
          <p className="text-[12.5px] text-fg-subtle">{t("plan.noProject")}</p>
        )}
        <ol className="flex flex-col gap-1">
          {order.map((p, k) => {
            const locked = p.details?.locked === true;
            return (
              <li key={p.id} className="flex items-center gap-2 py-[3px]">
                <i
                  className="size-3 flex-none rounded-[4px]"
                  style={{ background: projectColor(p.color, p.id) }}
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[13px] font-medium">{p.title}</span>
                  <span className="text-[10.5px] text-fg-subtle">{rankName(k)}</span>
                </span>
                <button
                  type="button"
                  className={smallBtn}
                  disabled={busy || k === 0}
                  aria-label={t("plan.up", { title: p.title })}
                  onClick={() => void move(p.id, -1)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className={smallBtn}
                  disabled={busy || k === order.length - 1}
                  aria-label={t("plan.down", { title: p.title })}
                  onClick={() => void move(p.id, 1)}
                >
                  ↓
                </button>
                <button
                  type="button"
                  aria-pressed={locked}
                  aria-label={t(locked ? "plan.unlock" : "plan.lock", { title: p.title })}
                  title={t(locked ? "plan.lockedHint" : "plan.lockHint")}
                  onClick={() => toggleLock(p)}
                  className={cn(smallBtn, locked && "border-accent bg-accent-soft text-accent-ink")}
                >
                  <Padlock locked={locked} size={13} />
                </button>
              </li>
            );
          })}
        </ol>
      </section>

      <section className={card} aria-labelledby="plan-load">
        <h2 id="plan-load" className="font-display text-[17px] font-bold">
          {t("plan.settings")}
        </h2>
        <label className="flex items-center justify-between gap-2 text-[12.5px]">
          {t("plan.dailyLoad")}
          <select
            value={settings.dailyMinutes}
            onChange={(e) => setSettings({ dailyMinutes: Number(e.target.value) })}
            className="h-8 rounded-[9px] border border-border-strong bg-surface px-2 text-[12.5px]"
          >
            {[...new Set([...LOADS, settings.dailyMinutes])]
              .sort((a, b) => a - b)
              .map((m) => (
                <option key={m} value={m}>
                  {formatFocus(m)}
                </option>
              ))}
          </select>
        </label>
        <label className="flex items-center justify-between gap-2 text-[12.5px]">
          {t("plan.heavyPerDay")}
          <select
            value={settings.heavyPerDay}
            onChange={(e) => setSettings({ heavyPerDay: Number(e.target.value) })}
            className="h-8 rounded-[9px] border border-border-strong bg-surface px-2 text-[12.5px]"
          >
            {Array.from({ length: MAX_HEAVY_PER_DAY }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
            <option value={0}>{t("plan.heavyNoLimit")}</option>
          </select>
        </label>
        <label className="flex items-center justify-between gap-2 text-[12.5px]">
          {t("plan.dayStart")}
          <input
            type="time"
            value={settings.dayStart}
            onChange={(e) => setSettings({ dayStart: e.target.value })}
            className="h-8 rounded-[9px] border border-border-strong bg-surface px-2 text-[12.5px]"
          />
        </label>
        <fieldset className="flex flex-col gap-1">
          <legend className="text-[12.5px]">{t("plan.workDays")}</legend>
          <div className="mt-1 flex gap-1">
            {dayNames.map((name, i) => {
              const on = settings.workDays.includes(i);
              return (
                <button
                  key={i}
                  type="button"
                  aria-pressed={on}
                  aria-label={new Intl.DateTimeFormat(locale, {
                    weekday: "long",
                    timeZone: "UTC",
                  }).format(new Date(Date.UTC(2026, 11, 7 + i)))}
                  onClick={() =>
                    setSettings({
                      workDays: on
                        ? settings.workDays.filter((d) => d !== i)
                        : [...settings.workDays, i],
                    })
                  }
                  className={cn(
                    "grid size-8 place-items-center rounded-full border text-[11.5px] font-semibold transition-colors",
                    on
                      ? "border-accent bg-accent text-on-accent"
                      : "border-border-strong text-fg-subtle hover:bg-sunk",
                  )}
                >
                  {name}
                </button>
              );
            })}
          </div>
        </fieldset>
      </section>

      <section className={card} aria-labelledby="plan-export">
        <h2 id="plan-export" className="font-display text-[17px] font-bold">
          {t("plan.export")}
        </h2>
        <p className="text-[11.5px] text-fg-subtle">{t("plan.exportHint")}</p>
        <button
          type="button"
          onClick={() => void exportIcs()}
          disabled={exporting}
          className="h-9 rounded-[11px] bg-fg text-[12.5px] font-semibold text-bg transition-transform active:scale-[0.98] disabled:opacity-60"
        >
          {t("plan.exportIcs")}
        </button>
      </section>

      <ExternalCalendars context={context} />
    </>
  );
}
