"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { DEFAULT_PLANNER, sanitizeSettings, type PlannerSettings } from "@/domain/planner";

export const PLANNER_KEY = "atlas-planner";

/**
 * How the owner wants their days planned: the reasonable load of a day, the working days and when
 * the day starts. A preference of this PC, like the theme; the plan itself is never stored.
 */
interface PlannerStore {
  settings: PlannerSettings;
  set: (patch: Partial<PlannerSettings>) => void;
}

const storage = createJSONStorage(() => {
  try {
    return window.localStorage;
  } catch {
    return { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  }
});

export const usePlannerStore = create<PlannerStore>()(
  persist(
    (set) => ({
      settings: DEFAULT_PLANNER,
      set: (patch) => set((s) => ({ settings: sanitizeSettings({ ...s.settings, ...patch }) })),
    }),
    {
      name: PLANNER_KEY,
      version: 1,
      storage,
      partialize: (s) => ({ settings: s.settings }),
      merge: (persisted, current) => ({
        ...current,
        settings: sanitizeSettings(
          ((persisted as { settings?: Partial<PlannerSettings> } | undefined)?.settings ??
            {}) as Partial<PlannerSettings>,
        ),
      }),
    },
  ),
);
