import { describe, expect, it } from "vitest";
import { chosenStop, fromLocalInput, toLocalInput } from "./local-time";

describe("stop time field", () => {
  const seen = new Date(2026, 11, 9, 13, 21, 47, 530).getTime();

  it("shows seconds, in local time", () => {
    expect(toLocalInput(seen)).toBe("2026-12-09T13:21:47");
    expect(Math.abs(fromLocalInput(toLocalInput(seen)) - seen)).toBeLessThan(1000);
  });

  it("keeps the suggested moment exactly when it is accepted as it is", () => {
    expect(chosenStop(toLocalInput(seen), seen)).toBe(seen);
  });

  it("uses what the person typed when they changed it", () => {
    expect(chosenStop("2026-12-09T13:10:00", seen)).toBe(
      new Date(2026, 11, 9, 13, 10, 0).getTime(),
    );
  });
});
