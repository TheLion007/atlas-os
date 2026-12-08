// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render } from "@testing-library/react";
import jsQR from "jsqr";
import { describe, expect, it } from "vitest";
import { QrCode } from "./QrCode";

/**
 * What the camera sees: the SVG the QrCode component really draws is turned into pixels and read
 * back by a QR decoder (jsQR). It must give exactly the pairing link, for every link the phone app
 * is tested against (docs/phone-bundle/pairing-links-v1.json).
 */

const SCALE = 6;

/** Rasterises the component's SVG (one "M x y h1v1h-1z" square per dark module). */
function pixels(svg: SVGSVGElement) {
  const size = Number(svg.getAttribute("viewBox")!.split(" ")[2]);
  const d = svg.querySelector("path")!.getAttribute("d")!;
  const dark = new Set<string>();
  for (const m of d.matchAll(/M(\d+) (\d+)h1v1h-1z/g)) dark.add(`${m[1]},${m[2]}`);
  const w = size * SCALE;
  const data = new Uint8ClampedArray(w * w * 4);
  for (let y = 0; y < w; y++)
    for (let x = 0; x < w; x++) {
      const on = dark.has(`${Math.floor(x / SCALE)},${Math.floor(y / SCALE)}`);
      const i = (y * w + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = on ? 0 : 255;
      data[i + 3] = 255;
    }
  return { data, w };
}

describe("the pairing QR code, as a camera reads it", () => {
  const { accepted } = JSON.parse(
    readFileSync(join(process.cwd(), "docs", "phone-bundle", "pairing-links-v1.json"), "utf8"),
  ) as { accepted: { why: string; link: string }[] };

  for (const c of accepted)
    it(`decodes to the exact link: ${c.why}`, () => {
      const { container, unmount } = render(<QrCode text={c.link} label="QR" />);
      const { data, w } = pixels(container.querySelector("svg")!);
      const read = jsQR(data, w, w);
      expect(read?.data).toBe(c.link);
      unmount();
    });
});
