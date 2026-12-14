"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { phoneUnfinished, type PhoneNote } from "@/client/phone";
import { useI18n } from "@/i18n/I18nProvider";
import { useUi } from "../shell/ui-store";

/** Up to when the person has been told. */
export const SEEN_KEY = "atlas-phone-notes-seen";

const seen = () => {
  try {
    return Number(window.localStorage.getItem(SEEN_KEY)) || 0;
  } catch {
    return 0;
  }
};

/**
 * A "Not finished" sent by a phone changes a task behind the window's back: look for one at
 * opening, then every 15 seconds, say so, and read the data again.
 */
export function usePhoneNotes(): void {
  const { t } = useI18n();
  const queries = useQueryClient();
  const pushToast = useUi((s) => s.pushToast);
  useEffect(() => {
    const look = () =>
      void phoneUnfinished()
        .then(({ entries }) => {
          const since = seen();
          const fresh = entries.filter((e: PhoneNote) => e.receivedAt > since);
          if (fresh.length === 0) return;
          try {
            window.localStorage.setItem(SEEN_KEY, String(fresh.at(-1)!.receivedAt));
          } catch {
            /* told again next time */
          }
          for (const e of fresh.slice(-3))
            pushToast(t(`phoneNote.${e.outcome}`, { title: e.title, note: e.note }));
          void queries.invalidateQueries();
        })
        .catch(() => {});
    look();
    const id = window.setInterval(look, 15_000);
    return () => window.clearInterval(id);
  }, [t, pushToast, queries]);
}
