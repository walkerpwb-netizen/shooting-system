"use client";

import { useState, type FormEvent } from "react";

export type PzssOfficials = { technical_delegate: string; rts_chair: string };

export default function PzssOfficialsDialog({ competitionName, error, busy, onClose, onSubmit }: {
  competitionName: string;
  error: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (officials: PzssOfficials) => void;
}) {
  const [delegate, setDelegate] = useState("");
  const [chair, setChair] = useState("");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (delegate.trim() && chair.trim()) {
      onSubmit({ technical_delegate: delegate.trim(), rts_chair: chair.trim() });
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 px-4 py-6" role="dialog" aria-modal="true" aria-labelledby="pzss-officials-title">
      <form onSubmit={submit} className="w-full max-w-xl rounded-2xl border border-sky-500/70 bg-zinc-950 p-6 text-white shadow-2xl">
        <h2 id="pzss-officials-title" className="text-2xl font-bold text-sky-200">Komunikaty dla PZSS</h2>
        <p className="mt-3 text-gray-200">Uzupełnij dane osób funkcyjnych dla zawodów: {competitionName}. Sędzia główny zostanie pobrany z danych zawodów.</p>
        <label className="mt-5 block font-semibold" htmlFor="pzss-delegate">Delegat techniczny PZSS</label>
        <input id="pzss-delegate" autoFocus required maxLength={80} value={delegate} onChange={(event) => setDelegate(event.target.value)} className="mt-2 w-full rounded-lg border border-zinc-600 bg-zinc-900 px-3 py-2 text-white" />
        <label className="mt-4 block font-semibold" htmlFor="pzss-chair">Przewodniczący Komisji RTS</label>
        <input id="pzss-chair" required maxLength={80} value={chair} onChange={(event) => setChair(event.target.value)} className="mt-2 w-full rounded-lg border border-zinc-600 bg-zinc-900 px-3 py-2 text-white" />
        {error && <p role="alert" className="mt-4 text-red-300">{error}</p>}
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} disabled={busy} className="rounded-xl bg-zinc-700 px-5 py-3 font-bold disabled:opacity-50">Anuluj</button>
          <button type="submit" disabled={busy || !delegate.trim() || !chair.trim()} className="rounded-xl bg-sky-700 px-5 py-3 font-bold hover:bg-sky-600 disabled:opacity-50">{busy ? "Generuję..." : "Generuj PDF"}</button>
        </div>
      </form>
    </div>
  );
}
