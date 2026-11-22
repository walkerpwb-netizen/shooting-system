"use client";

import { useEffect, useState } from "react";
import { apiUrl } from "@/lib/api";
import { authFetch } from "@/lib/auth";

type Report = {
  requests: number;
  pages: { path: string; requests: number; sources: { domain: string; requests: number }[] }[];
  earliest_log_at: string | null;
  last_scan_at: string | null;
  stale: boolean;
  error: string | null;
};

const inputClass = "min-h-11 rounded-xl border border-zinc-600 bg-zinc-950 px-3 py-2 text-white";
const buttonClass = "min-h-11 rounded-xl bg-green-700 px-5 py-2 font-bold text-white hover:bg-green-600 disabled:opacity-50";

function warsawToday() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Warsaw", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)?.value || "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function initialRange() {
  const to = warsawToday();
  const from = new Date(`${to}T12:00:00Z`);
  from.setUTCDate(from.getUTCDate() - 29);
  return { from: from.toISOString().slice(0, 10), to };
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("pl-PL", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Warsaw" }).format(new Date(value));
}

export default function ExternalVisitsPanel() {
  const [range, setRange] = useState(initialRange);
  const [applied, setApplied] = useState(initialRange);
  const [revision, setRevision] = useState(0);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true); setError("");
      try {
        const query = new URLSearchParams({ date_from: applied.from, date_to: applied.to });
        const response = await authFetch(apiUrl(`/admin/external-visits?${query}`), { cache: "no-store", signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Nie udało się pobrać statystyk.");
        setReport(data);
      } catch (failure) {
        if (!controller.signal.aborted) { setReport(null); setError(failure instanceof Error ? failure.message : "Błąd połączenia."); }
      } finally { if (!controller.signal.aborted) setLoading(false); }
    }
    void load();
    return () => controller.abort();
  }, [applied, revision]);

  return <section aria-label="Ruch zewnętrzny" className="min-w-0 space-y-6 rounded-2xl bg-zinc-950 p-4 text-white sm:p-6">
    <header><h2 className="text-3xl font-black">Ruch zewnętrzny</h2>
      <p className="mt-2 max-w-3xl leading-7 text-zinc-300">Publiczne strony systemu, na które prowadziły odnośniki z innych witryn.</p></header>
    <form className="flex flex-wrap items-end gap-4 rounded-2xl border border-zinc-800 bg-zinc-900 p-5" onSubmit={(event) => { event.preventDefault(); setApplied({ ...range }); }}>
      <label className="space-y-2"><span className="block font-semibold">Od dnia</span><input type="date" required value={range.from} onChange={(event) => setRange({ ...range, from: event.target.value })} className={inputClass} /></label>
      <label className="space-y-2"><span className="block font-semibold">Do dnia</span><input type="date" required value={range.to} onChange={(event) => setRange({ ...range, to: event.target.value })} className={inputClass} /></label>
      <button type="submit" disabled={loading} className={buttonClass}>Pokaż statystyki</button>
      <button type="button" onClick={() => setRevision((value) => value + 1)} disabled={loading} className="min-h-11 rounded-xl border border-zinc-600 px-4 font-bold disabled:opacity-50">Odśwież</button>
    </form>
    <p className="rounded-xl border border-zinc-700 bg-zinc-900 p-4 text-sm leading-6 text-zinc-300">Liczby oznaczają żądania publicznych stron z rozpoznaną domeną odsyłającą, nie unikalne osoby ani potwierdzone kliknięcia konkretnego posta. Wejścia bez informacji o źródle oraz znane roboty i techniczne pobrania są pomijane w miarę możliwości. Zapisywane są tylko zbiorcze liczby, bez IP i parametrów adresów. Raport obejmuje wybrane publiczne strony systemu. Jeśli logi nie są przetwarzane przed ich usunięciem, mogą wystąpić luki.</p>
    {error && <p role="alert" className="rounded-xl border border-red-500 p-4 text-red-100">{error}</p>}
    {loading ? <p role="status" className="text-zinc-300">Ładowanie statystyk…</p> : report && <>
      {report.error && <p role="alert" className="rounded-xl border border-amber-600 p-4 text-amber-100">{report.error}</p>}
      {report.stale && <p role="alert" className="rounded-xl border border-amber-600 p-4 text-amber-100">Dane nie były przetwarzane od ponad 15 minut. Sprawdź stan serwera.</p>}
      <div className="flex flex-wrap gap-x-8 gap-y-3 rounded-xl border border-zinc-800 bg-zinc-900 p-5">
        <div><p className="text-sm text-zinc-400">Żądania w zakresie</p><p className="text-3xl font-black text-emerald-300">{report.requests}</p></div>
        <div><p className="text-sm text-zinc-400">Strony docelowe</p><p className="text-3xl font-black">{report.pages.length}</p></div>
        <div className="text-sm text-zinc-400"><p>Najstarsze dostępne dane logu: {report.earliest_log_at ? formatDate(report.earliest_log_at) : "brak danych"}</p><p>Ostatnie przetworzenie: {report.last_scan_at ? formatDate(report.last_scan_at) : "brak danych"}</p><p>Historia starsza niż zachowane logi może być niepełna.</p></div>
      </div>
      {report.pages.length === 0 ? <p className="text-zinc-300">Brak rozpoznanych wejść zewnętrznych w wybranym zakresie.</p> : <div className="space-y-3">
        {report.pages.map((page) => <article key={page.path} className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3"><a href={page.path} target="_blank" rel="noopener noreferrer" className="break-all font-bold text-emerald-300 underline">{page.path}</a><span className="font-black text-white">{page.requests} żądań</span></div>
          <ul className="mt-3 space-y-1 text-sm text-zinc-300">{page.sources.map((source) => <li key={source.domain} className="flex justify-between gap-4"><span className="break-all">{source.domain}</span><span className="font-bold">{source.requests}</span></li>)}</ul>
        </article>)}
      </div>}
    </>}
  </section>;
}
