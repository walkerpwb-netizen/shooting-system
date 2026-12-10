"use client";

import { useEffect, useState } from "react";

export default function TestEventName({ name, expiresAt }: { name: string; expiresAt?: string | null }) {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const update = () => setNow(Date.now());
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const remaining = expiresAt && now !== null ? Math.max(0, Math.floor((Date.parse(expiresAt) - now) / 1000)) : null;
  const countdown = remaining !== null && Number.isFinite(remaining)
    ? `${Math.floor(remaining / 3600)}:${String(Math.floor(remaining / 60) % 60).padStart(2, "0")}:${String(remaining % 60).padStart(2, "0")}`
    : "--:--:--";
  const description = `Wydarzenie testowe zostanie usunięte za ${countdown}.`;
  return <span style={{ color: "#39ff14", textShadow: "0 0 2px #004000" }} title={description} aria-label={`${name}. ${description}`} tabIndex={0}>{name} <span className="whitespace-nowrap text-sm">({countdown})</span></span>;
}
