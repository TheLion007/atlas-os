// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildPairingUri } from "@/domain/phone-pairing";
import { I18nProvider } from "@/i18n/I18nProvider";
import { PhoneCard } from "./PhoneCard";

/** Settings › Phone against a stand-in server held in memory. */

const pc = { id: "0f8a6c1e-2b3d-4e5f-8a9b-0c1d2e3f4a5b", name: "PC" };
const uri = (hosts: string[]) =>
  buildPairingUri({
    pcId: pc.id,
    pcName: pc.name,
    hosts,
    port: 47613,
    device: "aB3_dE5-fG7hI9jK1lM3",
    key: "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8",
    exp: 1,
  });

function server(opts: { hosts?: string[]; ttlMs?: number } = {}) {
  const state = {
    phones: [] as { id: string; name: string; pairedAt: string; lastSeenAt: string | null }[],
    offer: null as null | { device: string; uri: string; expiresAt: string; code: string },
  };
  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (path === "/api/phone/offer" && method === "POST") {
      state.offer = {
        device: "aB3_dE5-fG7hI9jK1lM3",
        code: "7K4M-9QX2",
        uri: uri(opts.hosts ?? ["192.168.1.20"]),
        expiresAt: new Date(Date.now() + (opts.ttlMs ?? 300_000)).toISOString(),
      };
      return Response.json(state.offer, { status: 201 });
    }
    if (path === "/api/phone/offer" && method === "DELETE") {
      state.offer = null;
      return new Response(null, { status: 204 });
    }
    if (path.startsWith("/api/phone/phones/") && method === "DELETE") {
      state.phones = state.phones.filter((p) => !path.endsWith(p.id));
      return new Response(null, { status: 204 });
    }
    return Response.json({
      pc,
      phones: state.phones,
      offer: state.offer,
      addresses: opts.hosts ?? ["192.168.1.20"],
      port: 47613,
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return state;
}

const mount = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <I18nProvider initial="fr">
        <PhoneCard />
      </I18nProvider>
    </QueryClientProvider>,
  );

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Settings › Phone", () => {
  it("shows this PC's address to type by hand, and nothing when it has none", async () => {
    server({ hosts: ["192.168.1.20", "10.0.0.5"] });
    const first = mount();
    expect((await screen.findByTestId("phone-address")).textContent).toBe(
      "192.168.1.20:47613 · 10.0.0.5:47613",
    );
    expect(screen.getByText("Adresse de ce PC")).toBeTruthy();
    first.unmount();
    vi.unstubAllGlobals();
    server({ hosts: [] });
    mount();
    await screen.findByText("Aucun téléphone appairé pour l’instant.");
    expect(screen.queryByTestId("phone-address")).toBeNull();
  });

  it("shows the QR code on demand with its countdown, and hides it on Cancel", async () => {
    const user = userEvent.setup();
    server();
    mount();
    expect(await screen.findByText("Aucun téléphone appairé pour l’instant.")).toBeTruthy();
    expect(screen.queryByRole("img", { name: "QR code d’appairage" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Appairer un téléphone" }));
    expect(await screen.findByRole("img", { name: "QR code d’appairage" })).toBeTruthy();
    expect(screen.getByRole("timer").textContent).toMatch(/Valable encore [45]:\d\d/);
    expect(screen.getByText(/clé secrète/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Annuler" }));
    await waitFor(() =>
      expect(screen.queryByRole("img", { name: "QR code d’appairage" })).toBeNull(),
    );
  });

  it("shows the backup code next to the QR code, with a button for a new one", async () => {
    const user = userEvent.setup();
    const state = server();
    mount();
    await user.click(await screen.findByRole("button", { name: "Appairer un téléphone" }));
    expect((await screen.findByTestId("phone-code")).textContent).toBe("7K4M-9QX2");
    expect(screen.getByText("Code de secours")).toBeTruthy();
    state.offer = null;
    await user.click(screen.getByRole("button", { name: "Nouveau code" }));
    await waitFor(() => expect(state.offer).not.toBeNull());
    expect((await screen.findByTestId("phone-code")).textContent).toBe("7K4M-9QX2");
  });

  it("warns when the PC is on no local network", async () => {
    const user = userEvent.setup();
    server({ hosts: [] });
    mount();
    await user.click(await screen.findByRole("button", { name: "Appairer un téléphone" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/aucun réseau local/);
  });

  it("offers a new code once it has expired", async () => {
    const user = userEvent.setup();
    server({ ttlMs: 1_500 });
    mount();
    await user.click(await screen.findByRole("button", { name: "Appairer un téléphone" }));
    expect(await screen.findByRole("img", { name: "QR code d’appairage" })).toBeTruthy();
    expect(
      await screen.findByRole("button", { name: "Afficher un nouveau code" }, { timeout: 4_000 }),
    ).toBeTruthy();
    expect(screen.getByText("Le code a expiré avant qu’un téléphone le scanne.")).toBeTruthy();
  });

  it("announces a newly paired phone, lists it, and removes it after confirmation", async () => {
    const user = userEvent.setup();
    const state = server();
    mount();
    await user.click(await screen.findByRole("button", { name: "Appairer un téléphone" }));
    await screen.findByRole("img", { name: "QR code d’appairage" });
    // The phone scans: the next status check (every 2 s while the code is shown) finds it.
    act(() => {
      state.offer = null;
      state.phones = [
        {
          id: "aB3_dE5-fG7hI9jK1lM3",
          name: "Pixel 8",
          pairedAt: new Date().toISOString(),
          lastSeenAt: null,
        },
      ];
    });
    expect(await screen.findByText("Pixel 8", {}, { timeout: 4_000 })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Retirer « Pixel 8 »" }));
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Retirer" }));
    await waitFor(() => expect(screen.queryByText("Pixel 8")).toBeNull());
  });
});

describe("Settings › Phone, in the desktop app", () => {
  it("turns off staying available when the window is closed", async () => {
    server();
    let on = true;
    const setStandby = vi.fn(async (next: boolean) => (on = next));
    window.atlasDesktop = { phone: { standby: async () => on, setStandby } } as never;
    try {
      mount();
      const toggle = await screen.findByRole("switch", {
        name: "Rester disponible quand la fenêtre est fermée",
      });
      expect(toggle.getAttribute("aria-checked")).toBe("true");
      await userEvent.click(toggle);
      expect(setStandby).toHaveBeenCalledWith(false);
      await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("false"));
    } finally {
      delete window.atlasDesktop;
    }
  });
});
