"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { describeWriteError } from "@/client/hooks";
import { cancelOffer, newOffer, phoneStatus, revokePhone, type PairedPhone } from "@/client/phone";
import { parsePairingUri } from "@/domain/phone-pairing";
import { desktopBridge } from "@/lib/desktop";
import { Row, Toggle } from "../lenses/settings-parts";
import { useI18n } from "@/i18n/I18nProvider";
import { playSound } from "@/lib/feedback/sound";
import { ConfirmDialog } from "../create/ConfirmDialog";
import { plainButton } from "../lenses/settings-parts";
import { useUi } from "../shell/ui-store";
import { QrCode } from "./QrCode";

const KEY = ["phone-status"];

/**
 * Settings › Phone (step P2): pair a phone by showing a QR code, see the paired phones, revoke
 * one. The code holds a secret key: it is shown on demand, for 5 minutes, and works for one phone.
 * While it is on screen the status is checked every 2 seconds, so a scan shows up at once.
 */
export function PhoneCard() {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const pushToast = useUi((s) => s.pushToast);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [revoking, setRevoking] = useState<PairedPhone | null>(null);
  // The standby switch exists in the desktop app only.
  const desktop = desktopBridge()?.phone;
  const standby = useQuery({
    queryKey: ["phone-standby"],
    queryFn: () => desktop!.standby(),
    enabled: !!desktop,
  });
  const status = useQuery({
    queryKey: KEY,
    queryFn: phoneStatus,
    refetchInterval: (q) => (q.state.data?.offer ? 2000 : false),
  });
  const offer = status.data?.offer ?? null;
  const left = offer ? Math.max(0, Date.parse(offer.expiresAt) - now) : 0;
  const expired = offer !== null && left === 0;

  // The countdown.
  useEffect(() => {
    if (!offer) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [offer]);

  // A phone that just appeared in the list is announced once.
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    const phones = status.data?.phones;
    if (!phones) return;
    if (known.current)
      for (const p of phones)
        if (!known.current.has(p.id)) {
          playSound("done");
          pushToast(t("phone.paired", { name: p.name }));
        }
    known.current = new Set(phones.map((p) => p.id));
  }, [status.data?.phones, pushToast, t]);

  const act = async (what: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await what();
      await qc.invalidateQueries({ queryKey: KEY });
      setNow(Date.now());
    } catch (e) {
      playSound("error");
      pushToast(describeWriteError(e, t));
    } finally {
      setBusy(false);
    }
  };

  const when = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(
      new Date(iso),
    );
  const mmss = `${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, "0")}`;
  const parsed = offer ? parsePairingUri(offer.uri) : null;

  return (
    <div className="flex flex-col gap-3" data-testid="phone-card">
      {offer && !expired ? (
        <div className="flex flex-wrap items-center gap-5 rounded-[12px] bg-sunk p-4">
          <QrCode text={offer.uri} label={t("phone.qrLabel")} />
          <div className="flex min-w-[200px] flex-1 flex-col gap-2 text-[13px]">
            <p className="font-semibold">{t("phone.scan")}</p>
            <p className="text-fg-muted">{t("phone.scanHint")}</p>
            <p role="timer" aria-live="off" className="num text-[12px] text-fg-subtle">
              {t("phone.left", { time: mmss })}
            </p>
            {parsed && parsed.hosts.length === 0 && (
              <p role="alert" className="text-[12px] font-semibold text-accent-ink">
                {t("phone.noNetwork")}
              </p>
            )}
            <div className="flex flex-col gap-[2px]" data-testid="phone-code-block">
              <span className="text-[12px] text-fg-subtle">{t("phone.codeLabel")}</span>
              <span
                data-testid="phone-code"
                className="num text-[24px] font-semibold tracking-[0.18em] select-all"
              >
                {offer.code}
              </span>
              <span className="text-[12px] text-fg-subtle">{t("phone.codeHint")}</span>
            </div>
            <p className="text-[12px] text-fg-subtle">{t("phone.secret")}</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={plainButton}
                disabled={busy}
                onClick={() => {
                  playSound("click");
                  void act(newOffer);
                }}
              >
                {t("phone.regenerate")}
              </button>
              <button
                type="button"
                className={plainButton}
                disabled={busy}
                onClick={() => {
                  playSound("click");
                  void act(cancelOffer);
                }}
              >
                {t("phone.cancel")}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] bg-sunk px-4 py-3 text-[13px]">
          <span className="text-fg-muted">{expired ? t("phone.expired") : t("phone.how")}</span>
          <button
            type="button"
            disabled={busy || status.isPending}
            onClick={() => {
              playSound("click");
              void act(newOffer);
            }}
            className="h-10 rounded-[12px] bg-fg px-4 text-[13px] font-semibold text-bg transition-transform duration-300 ease-(--ease-spring) hover:-translate-y-px active:scale-[0.96] disabled:opacity-60"
          >
            {expired ? t("phone.newCode") : t("phone.pair")}
          </button>
        </div>
      )}

      {status.data && status.data.addresses.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] bg-sunk px-4 py-3 text-[13px]">
          <span className="flex min-w-0 flex-col gap-[2px]">
            <span className="text-fg-muted">{t("phone.address")}</span>
            <span className="text-[12px] text-fg-subtle">{t("phone.addressHint")}</span>
          </span>
          <span className="num text-right select-all" data-testid="phone-address">
            {status.data.addresses.map((a) => `${a}:${status.data.port}`).join(" · ")}
          </span>
        </div>
      )}

      <div>
        <p className="mb-1 text-[13.5px] font-semibold">{t("phone.list")}</p>
        {status.data && status.data.phones.length === 0 && (
          <p className="text-[12.5px] text-fg-subtle">{t("phone.none")}</p>
        )}
        <ul className="flex flex-col">
          {status.data?.phones.map((p) => (
            <li
              key={p.id}
              className="flex items-center justify-between gap-3 border-t border-border py-3 first:border-t-0"
            >
              <span className="min-w-0">
                <span className="block truncate text-[13.5px] font-semibold">{p.name}</span>
                <span className="block text-[12px] text-fg-subtle">
                  {t("phone.pairedOn", { when: when(p.pairedAt) })}
                  {p.lastSeenAt ? ` · ${t("phone.seen", { when: when(p.lastSeenAt) })}` : ""}
                </span>
              </span>
              <button
                type="button"
                className={plainButton}
                aria-label={t("phone.revokeOne", { name: p.name })}
                onClick={() => {
                  playSound("click");
                  setRevoking(p);
                }}
              >
                {t("phone.revoke")}
              </button>
            </li>
          ))}
        </ul>
      </div>

      {desktop && standby.data !== undefined && (
        <Row title={t("phone.standby")} sub={t("phone.standbySub")}>
          <Toggle
            label={t("phone.standby")}
            on={standby.data}
            onChange={(on) =>
              void desktop
                .setStandby(on)
                .then(() => qc.invalidateQueries({ queryKey: ["phone-standby"] }))
            }
          />
        </Row>
      )}

      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(o) => !o && setRevoking(null)}
        title={t("phone.revokeTitle", { name: revoking?.name ?? "" })}
        body={t("phone.revokeBody")}
        confirmLabel={t("phone.revoke")}
        busy={busy}
        onConfirm={() => {
          const p = revoking;
          if (!p) return;
          void act(async () => {
            await revokePhone(p.id);
            pushToast(t("phone.revoked", { name: p.name }));
            setRevoking(null);
          });
        }}
      />
    </div>
  );
}
