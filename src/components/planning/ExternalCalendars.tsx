"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { describeWriteError } from "@/client/hooks";
import {
  startSync,
  stopSync,
  syncNow,
  syncStatus,
  type PlanContext,
  type SyncProvider,
} from "@/client/planning";
import { useI18n } from "@/i18n/I18nProvider";
import { playSound } from "@/lib/feedback/sound";
import { useUi } from "../shell/ui-store";

const PROVIDERS: readonly SyncProvider[] = ["google", "microsoft"];
const btn =
  "h-8 rounded-[10px] border border-border-strong bg-surface px-3 text-[12px] font-semibold transition-[background-color,transform] hover:bg-sunk active:scale-[0.97] disabled:opacity-60";

/**
 * The optional external calendars, off unless the owner turns one on. Turning one on goes through
 * a warning that says plainly what leaves the computer and where it goes; nothing is sent before
 * the owner ticks it and signs in with the provider. Locked projects are never sent.
 */
export function ExternalCalendars({ context }: { context: PlanContext }) {
  const { t, locale } = useI18n();
  const pushToast = useUi((s) => s.pushToast);
  const qc = useQueryClient();
  const [asking, setAsking] = useState<SyncProvider | null>(null);
  const [busy, setBusy] = useState<SyncProvider | null>(null);
  const status = useQuery({
    queryKey: ["calendar-sync"],
    queryFn: syncStatus,
    // While a sign-in is open in the browser, look again every few seconds.
    refetchInterval: (q) => (q.state.data?.some((s) => s.pending && !s.connected) ? 3000 : false),
    refetchOnWindowFocus: true,
  });
  const name = (p: SyncProvider) => t(p === "google" ? "plan.sync.google" : "plan.sync.microsoft");
  const when = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(
      new Date(iso),
    );

  const run = async (p: SyncProvider, what: () => Promise<string>) => {
    setBusy(p);
    try {
      pushToast(await what());
    } catch (e) {
      playSound("error");
      pushToast(describeWriteError(e, t));
    } finally {
      setBusy(null);
      await qc.invalidateQueries({ queryKey: ["calendar-sync"] });
    }
  };

  return (
    <section
      className="flex flex-col gap-2 rounded-[20px] border border-border bg-surface p-[18px] shadow-card"
      aria-labelledby="plan-external"
    >
      <h2 id="plan-external" className="font-display text-[17px] font-bold">
        {t("plan.sync.title")}
      </h2>
      <p className="text-[11.5px] text-fg-subtle">{t("plan.sync.intro")}</p>
      {PROVIDERS.map((p) => {
        const s = status.data?.find((x) => x.provider === p);
        return (
          <div key={p} className="flex flex-col gap-2 rounded-[12px] bg-sunk px-3 py-2">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 text-[13px] font-semibold">{name(p)}</span>
              <span className="text-[11px] text-fg-subtle">
                {s?.connected
                  ? t("plan.sync.on")
                  : s?.pending
                    ? t("plan.sync.waiting")
                    : t("plan.sync.off")}
              </span>
            </div>
            {s?.connected ? (
              <>
                <p className="text-[11px] text-fg-subtle">
                  {s.lastSyncAt
                    ? t("plan.sync.last", { when: when(s.lastSyncAt) })
                    : t("plan.sync.never")}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={btn}
                    disabled={busy !== null}
                    onClick={() =>
                      void run(p, async () => {
                        const r = await syncNow(p, context);
                        playSound("check");
                        return t("plan.sync.done", { count: r.written, where: name(p) });
                      })
                    }
                  >
                    {busy === p ? t("plan.sync.syncing") : t("plan.sync.now")}
                  </button>
                  <button
                    type="button"
                    className={btn}
                    disabled={busy !== null}
                    onClick={() =>
                      void run(p, async () => {
                        await stopSync(p);
                        return t("plan.sync.stopped", { where: name(p) });
                      })
                    }
                  >
                    {t("plan.sync.disconnect")}
                  </button>
                </div>
              </>
            ) : (
              <button
                type="button"
                className={`${btn} self-start`}
                onClick={() => {
                  playSound("click");
                  setAsking(p);
                }}
              >
                {s?.pending ? t("plan.sync.retry") : t("plan.sync.enable")}
              </button>
            )}
          </div>
        );
      })}
      {asking && (
        <ConsentDialog
          provider={asking}
          providerName={name(asking)}
          initialClientId={status.data?.find((x) => x.provider === asking)?.clientId ?? ""}
          onClose={() => setAsking(null)}
          onStarted={() => void qc.invalidateQueries({ queryKey: ["calendar-sync"] })}
        />
      )}
    </section>
  );
}

function ConsentDialog({
  provider,
  providerName,
  initialClientId,
  onClose,
  onStarted,
}: {
  provider: SyncProvider;
  providerName: string;
  initialClientId: string;
  onClose: () => void;
  onStarted: () => void;
}) {
  const { t } = useI18n();
  const pushToast = useUi((s) => s.pushToast);
  const [agreed, setAgreed] = useState(false);
  const [clientId, setClientId] = useState(initialClientId);
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const field =
    "h-9 w-full rounded-[10px] border border-border-strong bg-surface px-3 text-[12.5px] outline-none! focus-visible:border-accent";

  const connect = async () => {
    setBusy(true);
    try {
      const { authUrl } = await startSync(provider, clientId.trim(), secret.trim());
      // The desktop app opens this in the system browser; the browser then comes back here.
      window.open(authUrl, "_blank", "noopener");
      pushToast(t("plan.sync.opened", { where: providerName }));
      onStarted();
      onClose();
    } catch (e) {
      playSound("error");
      pushToast(describeWriteError(e, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fade-in fixed inset-0 z-[60] bg-bg/80" />
        <Dialog.Content
          role="alertdialog"
          className="rise-in fixed top-1/2 left-1/2 z-[70] flex max-h-[90vh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-card border border-border bg-surface p-6 focus:outline-none"
        >
          <Dialog.Title className="text-lg font-medium">
            {t("plan.sync.warnTitle", { where: providerName })}
          </Dialog.Title>
          <Dialog.Description asChild>
            <div className="flex flex-col gap-3 text-[13px] leading-[1.55]">
              <p className="rounded-[12px] border border-accent/60 bg-accent-soft px-3 py-2 font-semibold text-accent-ink">
                {t("plan.sync.warnLeave", { where: providerName })}
              </p>
              <ul className="list-disc pl-5 text-fg-muted">
                <li>{t("plan.sync.warnWhat")}</li>
                <li>{t("plan.sync.warnLocked")}</li>
                <li>{t("plan.sync.warnOneWay")}</li>
                <li>{t("plan.sync.warnStop")}</li>
              </ul>
              <p className="text-fg-muted">{t(`plan.sync.setup.${provider}`)}</p>
            </div>
          </Dialog.Description>
          <label className="flex flex-col gap-1 text-[12.5px]">
            {t("plan.sync.clientId")}
            <input
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              className={field}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          {provider === "google" && (
            <label className="flex flex-col gap-1 text-[12.5px]">
              {t("plan.sync.clientSecret")}
              <input
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                className={field}
                autoComplete="off"
                spellCheck={false}
              />
            </label>
          )}
          <label className="flex items-start gap-2 text-[12.5px]">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              className="mt-[3px]"
            />
            {t("plan.sync.agree", { where: providerName })}
          </label>
          <div className="flex items-center justify-end gap-2">
            <Dialog.Close className="inline-flex h-10 items-center rounded-control border border-border px-4 transition-colors hover:bg-hover">
              {t("common.cancel")}
            </Dialog.Close>
            <button
              type="button"
              disabled={!agreed || clientId.trim() === "" || busy}
              onClick={() => void connect()}
              className="inline-flex h-10 items-center rounded-control bg-accent px-4 font-semibold text-on-accent transition-transform active:scale-[0.98] disabled:opacity-50"
            >
              {t("plan.sync.connect", { where: providerName })}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
