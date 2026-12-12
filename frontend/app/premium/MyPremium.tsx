"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { apiUrl } from "@/lib/api";
import { authFetch, getAuthSnapshot, subscribeToAuthChange } from "@/lib/auth";
import { isPremiumActive } from "@/lib/premium";
import { premiumOfferDetails, premiumPackageNames, type PremiumPeriod } from "@/lib/premiumCommerce";
import type { PremiumStatusProfile } from "@/components/PremiumStatusBars";

type Order = {
  id: string;
  package: "shooter" | "organizer";
  period: PremiumPeriod;
  duration_days: number | null;
  paid_at: string | null;
  service_starts_at: string | null;
  service_ends_at: string | null;
  refunded_at: string | null;
  refund_requested_at: string | null;
};

type Result = { snapshot: string; profile: PremiumStatusProfile | null; orders: Order[] | null };

function date(value?: string | null) {
  if (!value) return "brak daty";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? "brak daty" : new Intl.DateTimeFormat("pl-PL", {
    dateStyle: "long", timeStyle: "short", timeZone: "Europe/Warsaw",
  }).format(parsed);
}

export default function MyPremium() {
  const snapshot = useSyncExternalStore(subscribeToAuthChange, getAuthSnapshot, () => "");
  const [result, setResult] = useState<Result | null>(null);
  const signedIn = Boolean(snapshot.split("|")[0]);

  useEffect(() => {
    if (!signedIn) return;
    const controller = new AbortController();
    async function load() {
      const [profile, orders] = await Promise.all([
        authFetch(apiUrl("/me"), { cache: "no-store", signal: controller.signal }).then(r => r.ok ? r.json() : null).catch(() => null),
        authFetch(apiUrl("/premium/orders"), { cache: "no-store", signal: controller.signal }).then(r => r.ok ? r.json() : null).catch(() => null),
      ]);
      if (!controller.signal.aborted) setResult({ snapshot, profile, orders });
    }
    void load();
    return () => controller.abort();
  }, [snapshot, signedIn]);

  if (!signedIn) return null;
  const current = result?.snapshot === snapshot ? result : null;
  const profile = current?.profile;
  return <section id="moje-premium" className="mt-8 scroll-mt-4 rounded-2xl border border-emerald-300/40 bg-emerald-950/50 p-5" aria-labelledby="my-premium-title">
    <h2 id="my-premium-title" className="text-2xl font-black">Moje Premium</h2>
    {!current ? <p className="mt-3">Ładowanie statusu…</p> : !profile ? <p className="mt-3" role="alert">Nie udało się pobrać statusu Premium. Odśwież stronę.</p> : <>
      <p className="mt-3 text-green-100">Aktualne uprawnienia konta:</p>
      <ul className="mt-2 space-y-1">
        {([
          ["Premium Strzelca", profile.premium_until, profile.premium_coverage_until, profile.premium_disabled],
          ["Premium Organizatora", profile.premium_organizer_until, profile.premium_organizer_coverage_until, profile.premium_organizer_disabled],
        ] as const).map(([label, until, coverage, disabled]) => <li key={label}><strong>{label}:</strong> {disabled ? "wyłączone" : isPremiumActive(until) ? `aktywne do ${date(coverage || until)} (czas polski)` : "nieaktywne"}</li>)}
      </ul>
      <p className="mt-3 text-sm text-green-200">Dostęp może być przyznany także bez zakupu. Data obejmuje ciągłe opłacone przedłużenia.</p>
    </>}
    {current && <div className="mt-5"><h3 className="font-bold">Opłacone zakupy</h3>
      {current.orders === null ? <p role="alert">Nie udało się pobrać zakupów. Odśwież stronę.</p> : current.orders.length === 0 ? <p>Brak opłaconych zamówień Premium na tym koncie.</p> : <ul className="mt-2 space-y-3">{current.orders.map(order => <li key={order.id}>
        <Link className="font-semibold text-emerald-200 underline" href={`/premium/zakup?OrderID=${encodeURIComponent(order.id)}`}>
          {order.package === "organizer" && order.period === "monthly" ? "Dodatkowa publikacja" : premiumPackageNames[order.package]} — {premiumOfferDetails(order.package, order.period, order.duration_days).summary}
        </Link>
        <span className="block text-sm text-green-100">{order.refunded_at ? "Zwrócono" : order.refund_requested_at ? "Zwrot w toku" : `Opłacono: ${date(order.paid_at)}`}{order.service_starts_at && `; okres od ${date(order.service_starts_at)}`}{order.service_ends_at && ` do ${date(order.service_ends_at)}`}</span>
      </li>)}</ul>}
      {current.orders && current.orders.length === 50 && <p className="mt-2 text-sm">Wyświetlono 50 ostatnich opłaconych zamówień.</p>}
    </div>}
  </section>;
}
