"use client";

import QRCode from "qrcode";
import { useMemo } from "react";
import { QR_COLORS } from "@/design/palette";

/**
 * A QR code drawn as SVG by React itself (no injected markup). Dark modules on a white square
 * with a quiet zone, whatever the theme: phone cameras read dark-on-light best.
 */
export function QrCode({
  text,
  label,
  size = 220,
}: {
  text: string;
  label: string;
  size?: number;
}) {
  const { count, path } = useMemo(() => {
    const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
    const n = qr.modules.size;
    let d = "";
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) if (qr.modules.get(x, y)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
    return { count: n + 8, path: d };
  }, [text]);
  return (
    <svg
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox={`0 0 ${count} ${count}`}
      shapeRendering="crispEdges"
      className="rounded-[14px]"
    >
      <rect width={count} height={count} fill={QR_COLORS.light} />
      <path d={path} fill={QR_COLORS.dark} />
    </svg>
  );
}
