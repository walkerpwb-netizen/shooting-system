"use client";

import { useCallback, useEffect, useState } from "react";
import { apiUrl } from "@/lib/api";
import { getAccessToken } from "@/lib/auth";
import PzssCatalogReview from "./PzssCatalogReview";

type Club = { id: number; short_name: string; full_name: string; license_number: string; voivodeship: string; address: string; wzss: string; phone: string; email: string; website: string; active: boolean };
type Catalog = { updated_at: string | null; overdue: boolean; clubs: Club[] };
type Preview = { preview_token: string; added: string[]; updated: string[]; unchanged: string[]; missing: string[]; without_email: string[]; invalid_email: string[]; without_license: string[] };

export default function PzssCatalogPanel() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const load = useCallback(async () => {
    const response = await fetch(apiUrl("/admin/pzss-catalog"), { headers: { Authorization: `Bearer ${getAccessToken()}` }, cache: "no-store" });
    if (!response.ok) throw new Error("Nie udało się pobrać katalogu klubów.");
    setCatalog(await response.json());
  }, []);
  useEffect(() => { void Promise.resolve().then(load).catch((error: Error) => setMessage(error.message)); }, [load]);
  async function upload(apply: boolean) {
    if (!file) return;
    setBusy(true); setMessage("");
    try {
      const form = new FormData(); form.append("file", file); form.append("apply", String(apply)); form.append("preview_token", apply ? preview?.preview_token || "" : "");
      const response = await fetch(apiUrl("/admin/pzss-catalog/import"), { method: "POST", headers: { Authorization: `Bearer ${getAccessToken()}` }, body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Nie udało się odczytać pliku.");
      if (apply) { setPreview(null); setFile(null); await load(); setMessage("Lista klubów została zaktualizowana."); }
      else setPreview(data);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Błąd importu."); }
    finally { setBusy(false); }
  }
  const overdue = catalog?.overdue ?? true;
  const shown = (catalog?.clubs || []).filter((club) => Object.values(club).some((value) => String(value).toLocaleLowerCase("pl").includes(search.toLocaleLowerCase("pl"))));
  return <div className="m-5 space-y-4 rounded-xl border border-zinc-700 p-5 text-gray-200">
    <h2 className="text-xl font-bold text-white">Katalog klubów PZSS</h2>
    <p className={overdue ? "text-yellow-300" : "text-gray-400"}>{catalog?.updated_at ? `Ostatnia aktualizacja: ${new Date(catalog.updated_at).toLocaleString("pl-PL")}.` : "Lista nie została jeszcze wgrana."} {overdue && "Zaktualizuj listę klubów (przypomnienie co 30 dni)."}</p>
    <div className="flex flex-wrap gap-3"><input type="file" accept=".xlsx" onChange={(e) => { setFile(e.target.files?.[0] || null); setPreview(null); }} /><button disabled={!file || busy} onClick={() => void upload(false)} className="rounded bg-blue-700 px-4 py-2 disabled:opacity-40">Sprawdź plik</button></div>
    {message && <p role="status">{message}</p>}
    {preview && <div className="space-y-2 rounded bg-zinc-800 p-4"><p>Dodane: {preview.added.length}, zmienione: {preview.updated.length}, bez zmian: {preview.unchanged.length}, wycofane z listy: {preview.missing.length}, bez licencji: {preview.without_license.length}, bez e-maila: {preview.without_email.length}, niepoprawny e-mail: {preview.invalid_email.length}.</p>
      {([ ["Dodane", preview.added], ["Zmienione", preview.updated], ["Wycofane", preview.missing], ["Bez licencji", preview.without_license], ["Bez e-maila", preview.without_email], ["Niepoprawny e-mail", preview.invalid_email] ] as [string, string[]][]).map(([label, names]) => names.length > 0 && <details key={label}><summary>{label} ({names.length})</summary><p className="whitespace-pre-wrap">{names.join("\n")}</p></details>)}
      <p>Wycofane kluby zachowają dotychczasowe powiązania, ale nie będą dostępne do nowego wyboru.</p><button disabled={busy} onClick={() => void upload(true)} className="rounded bg-green-700 px-4 py-2 disabled:opacity-40">Zatwierdź aktualizację listy</button></div>}
    <PzssCatalogReview clubs={catalog?.clubs || []} />
    <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Szukaj w katalogu" className="rounded border border-zinc-600 bg-zinc-800 px-3 py-2" />
    <p>Kluby: {shown.length}</p><div className="max-h-[32rem] overflow-auto"><table className="w-full text-left text-sm"><thead><tr>{["Nazwa skrócona", "Nazwa pełna", "Licencja", "Telefon", "E-mail", "Status", "Województwo", "Adres", "WZSS", "WWW"].map((name) => <th className="p-2" key={name}>{name}</th>)}</tr></thead><tbody>{shown.map((club) => <tr key={club.id} className="border-t border-zinc-700">{[club.short_name, club.full_name, club.license_number, club.phone, club.email, club.active ? "aktywny" : "wycofany", club.voivodeship, club.address, club.wzss, club.website].map((value, i) => <td key={i} className="p-2">{value || "—"}</td>)}</tr>)}</tbody></table></div>
  </div>;
}
