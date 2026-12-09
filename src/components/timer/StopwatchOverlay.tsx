"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useState } from "react";
import { workedMs, type Review } from "@/domain/stopwatch";
import { useI18n } from "@/i18n/I18nProvider";
import { useTimer } from "@/lib/timer-store";

/** `datetime-local` wants local time as "YYYY-MM-DDTHH:MM". */
const toLocalInput = (ms: number): string => {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
};
const fromLocalInput = (v: string): number => new Date(v).getTime();

const hm = (ms: number, locale: string) =>
  new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(new Date(ms));

const clockMs = (ms: number) => {
  const s = Math.ceil(Math.max(0, ms) / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

const button =
  "h-10 rounded-full px-5 text-[13px] font-semibold transition-transform duration-300 ease-(--ease-spring) active:scale-95";

/**
 * What the stopwatch needs to say wherever you are in the app: the break and its countdown, and
 * the question when the time may be wrong (the app was closed, the PC asleep, or 8 hours passed).
 */
export function StopwatchOverlay() {
  return (
    <>
      <RestBanner />
      <ReviewDialog />
    </>
  );
}

function RestBanner() {
  const { t } = useI18n();
  const resting = useTimer((s) => s.stopwatch.phase === "resting");
  const endsAt = useTimer((s) => s.stopwatch.restEndsAt);
  const skip = useTimer((s) => s.swSkipBreak);
  const postpone = useTimer((s) => s.swPostpone);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!resting) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [resting]);
  if (!resting || endsAt === null) return null;
  return (
    <div
      role="status"
      className="fixed bottom-5 left-1/2 z-50 flex max-w-[92vw] -translate-x-1/2 flex-wrap items-center gap-3 rounded-[20px] border border-border-strong bg-surface px-5 py-3 shadow-card"
    >
      <span className="flex flex-col">
        <span className="text-[12px] text-fg-muted">{t("tm.sw.sayRest")}</span>
        <span className="num text-[22px] font-semibold text-positive">
          {t("tm.sw.restLeft", { time: clockMs(endsAt - now) })}
        </span>
      </span>
      <button
        type="button"
        onClick={() => skip(Date.now())}
        className={`${button} bg-accent text-on-accent`}
      >
        {t("tm.sw.skip")}
      </button>
      <button
        type="button"
        onClick={() => postpone(Date.now())}
        className={`${button} border border-border-strong bg-surface`}
      >
        {t("tm.sw.postpone")}
      </button>
    </div>
  );
}

function ReviewDialog() {
  const review = useTimer((s) => s.stopwatch.review);
  if (!review) return null;
  // Keyed, so each question starts with its own suggested time.
  return <ReviewForm key={`${review.reason}${review.lastSeenAt}`} review={review} />;
}

function ReviewForm({ review }: { review: Review }) {
  const { t, locale } = useI18n();
  const keep = useTimer((s) => s.swKeepGoing);
  const finishAt = useTimer((s) => s.swFinishAt);
  const [value, setValue] = useState(() =>
    toLocalInput(review.reason === "long" ? Date.now() : review.lastSeenAt),
  );
  const [hours] = useState(() =>
    Math.floor(workedMs(useTimer.getState().stopwatch, Date.now()) / 3_600_000),
  );
  return (
    <Dialog.Root open>
      <Dialog.Portal>
        <Dialog.Overlay className="fade-in fixed inset-0 z-[60] bg-bg/80" />
        <Dialog.Content
          // The question has to be answered: Escape or a click outside must not pick for the person.
          onEscapeKeyDown={(e) => e.preventDefault()}
          onInteractOutside={(e) => e.preventDefault()}
          className="rise-in fixed top-1/2 left-1/2 z-[70] flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col gap-4 rounded-card border border-border bg-surface p-6 focus:outline-none"
        >
          <Dialog.Title className="text-lg font-medium">{t("tm.rv.title")}</Dialog.Title>
          <Dialog.Description className="text-fg-muted">
            {review.reason === "away"
              ? t("tm.rv.away", { time: hm(review.lastSeenAt, locale) })
              : t("tm.rv.long", { hours })}
          </Dialog.Description>
          <label className="flex flex-col gap-1 text-[12px] text-fg-muted">
            {t("tm.rv.time")}
            <input
              type="datetime-local"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              className="h-10 rounded-control border border-border-strong bg-surface px-3 text-[13px]"
            />
          </label>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              autoFocus
              onClick={() => keep(Date.now())}
              className="inline-flex h-10 items-center rounded-control border border-border px-4 transition-colors duration-(--duration-hover) hover:bg-hover"
            >
              {t("tm.rv.keep")}
            </button>
            <button
              type="button"
              disabled={!value}
              onClick={() => finishAt(fromLocalInput(value), Date.now())}
              className="inline-flex h-10 items-center rounded-control border border-fg px-4 transition-colors duration-(--duration-hover) hover:bg-hover disabled:opacity-60"
            >
              {t("tm.rv.stopAt")}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
