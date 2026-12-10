// @vitest-environment jsdom
import { QueryClient } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createFixtureSource } from "@/client/fixture-source";
import { AtlasProvider } from "@/client/provider";
import { weekOf } from "@/domain/calendar";
import { exportablePlan } from "@/domain/plan-export";
import { blockEnd, DEFAULT_PLANNER, planFromGraph } from "@/domain/planner";
import { buildFixtureData, type FixtureData } from "@/seed/fixtures";
import { neutralSeed } from "@/seed/neutral-fr";
import { CalendarLens } from "./CalendarLens";

vi.mock("next/navigation", () => ({
  usePathname: () => "/calendar",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

afterEach(cleanup);

const offset = () => -new Date().getTimezoneOffset();
// A Monday, so the week shown has work days ahead of "today" (the seed's own day may be a weekend).
const fresh = (): FixtureData => ({ ...buildFixtureData(neutralSeed()), today: "2026-11-02" });
/** What the .ics file and the phone would get from this data. */
const exported = (d: FixtureData) =>
  exportablePlan(d.nodes, d.edges, d.today, DEFAULT_PLANNER, offset()).blocks;

function mount(data: FixtureData) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <AtlasProvider mode="demo" source={createFixtureSource(data)} queryClient={queryClient}>
      <CalendarLens />
    </AtlasProvider>,
  );
}

const shown = () =>
  [...document.querySelectorAll('[data-kind="planned"]')]
    .map((e) => e.getAttribute("title") as string)
    .sort();
const labels = (blocks: ReturnType<typeof exported>) =>
  blocks
    .map(
      (b) =>
        `Planned ${b.start}–${blockEnd(b)} · ${b.title}${b.part > 1 ? ` (part ${b.part})` : ""}`,
    )
    .sort();
const choose = (name: "Week" | "Day" | "Month") =>
  fireEvent.click(screen.getByRole("radio", { name }));

describe("the month, week and day show the plan of the Planning view", () => {
  it("week and day carry exactly the blocks of the export, with their hours", async () => {
    const data = fresh();
    mount(data);
    await screen.findByRole("radio", { name: "Week" });
    const days = new Set(weekOf(data.today));
    const week = exported(data).filter((b) => days.has(b.day));
    expect(week.length).toBeGreaterThan(0);

    choose("Week");
    expect(shown()).toEqual(labels(week));

    choose("Day");
    expect(shown()).toEqual(labels(exported(data).filter((b) => b.day === data.today)));
  });

  it("the month shows planned work next to the deadlines, and says so in the legend", async () => {
    mount(fresh());
    await screen.findByRole("radio", { name: "Month" });
    expect(shown().length).toBeGreaterThan(0);
    expect(screen.getByText("Planned")).toBeTruthy();
  });

  it("never shows the work of a locked project, and leaves the other hours as they were", async () => {
    const data = fresh();
    const days = new Set(weekOf(data.today));
    const first = exported(data).find((b) => days.has(b.day) && b.projectId !== null);
    const project = data.nodes.find((n) => n.id === first?.projectId);
    if (!project) throw new Error("the seed plans no project work this week");
    project.details = { ...project.details, locked: true };

    mount(data);
    await screen.findByRole("radio", { name: "Week" });
    choose("Week");
    expect(shown()).toEqual(labels(exported(data).filter((b) => days.has(b.day))));

    const secret = planFromGraph(data.nodes, data.edges, data.today)
      .days.filter((d) => days.has(d.day))
      .flatMap((d) => d.blocks)
      .filter((b) => b.projectId === project.id);
    expect(secret.length).toBeGreaterThan(0);
    for (const b of secret) expect(shown().join("\n")).not.toContain(`· ${b.title}`);
  });

  it("a project switched off in “Projects shown” hides its planned work too", async () => {
    const data = fresh();
    mount(data);
    await screen.findByRole("radio", { name: "Week" });
    choose("Week");
    const before = shown().length;
    const days = new Set(weekOf(data.today));
    const block = exported(data).find((b) => days.has(b.day) && b.projectId !== null);
    const title = data.nodes.find((n) => n.id === block?.projectId)?.title as string;
    fireEvent.click(screen.getByRole("button", { name: title }));
    expect(shown().length).toBeLessThan(before);
  });
});
