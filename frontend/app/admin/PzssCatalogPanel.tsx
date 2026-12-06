"use client";

import { useCallback, useEffect, useState } from "react";
import { apiUrl } from "@/lib/api";
import { getAccessToken } from "@/lib/auth";
import PzssCatalogReview from "./PzssCatalogReview";

type Club = { id: number; short_name: string; full_name: string; license_number: string; voivodeship: string; address: string; wzss: string; phone: string; email: string; website: string; active: boolean; is_permanent: boolean };
type Catalog = { updated_at: string | null; overdue: boolean; clubs: Club[] };
type Preview = { preview_token: string; added: string[]; added_details: (Omit<Club, "id" | "active" | "is_permanent"> & { row: number })[]; updated: string[]; changed_details: { id: number; short_name: string; license_number: string; changes: { field: string; before: string; after: string }[] }[]; unchanged: string[]; missing: string[]; missing_details: { id: number; short_name: string; license_number: string; address: string }[]; without_email: string[]; invalid_email: string[]; without_license: string[]; skipped_without_license: boolean };

const fieldLabels: Record<string, string> = { short_name: "Nazwa skrócona", full_name: "Nazwa pełna", license_number: "Licencja", voivodeship: "Województwo", address: "Adres", wzss: "WZSS", phone: "Telefon", email: "E-mail", website: "WWW", active: "Status" };

export default function PzssCatalogPanel() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [fileInputKey, setFileInputKey] = useState(0);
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
    if (!files.length) return;
    const isPdf = files.every((file) => file.name.toLowerCase().endsWith(".pdf"));
    const isExcel = files.length === 1 && files[0].name.toLowerCase().endsWith(".xlsx");
    if (!isPdf && !isExcel) { setMessage("Wybierz komplet plików PDF albo jeden plik XLSX."); return; }
    if (!apply) setPreview(null);
    setBusy(true); setMessage("");
    try {
      const form = new FormData();
      if (isPdf) files.forEach((file) => form.append("files", file));
      else form.append("file", files[0]);
      form.append("apply", String(apply)); form.append("preview_token", apply ? preview?.preview_token || "" : "");
      const response = await fetch(apiUrl(isPdf ? "/admin/pzss-catalog/import-pdf" : "/admin/pzss-catalog/import"), { method: "POST", headers: { Authorization: `Bearer ${getAccessToken()}` }, body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Nie udało się odczytać pliku.");
      if (apply) { setPreview(null); setFiles([]); setFileInputKey((key) => key + 1); await load(); setMessage("Lista klubów została zaktualizowana."); }
      else setPreview(data);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Błąd importu."); }
    finally { setBusy(false); }
  }
  const overdue = catalog?.overdue ?? true;
  const shown = (catalog?.clubs || []).filter((club) => Object.values(club).some((value) => String(value).toLocaleLowerCase("pl").includes(search.toLocaleLowerCase("pl"))));
  return <div className="m-5 space-y-4 rounded-xl border border-zinc-700 p-5 text-gray-200">
    <h2 className="text-xl font-bold text-white">Katalog klubów PZSS</h2>
    <p className={overdue ? "text-yellow-300" : "text-gray-400"}>{catalog?.updated_at ? `Ostatnia aktualizacja: ${new Date(catalog.updated_at).toLocaleString("pl-PL")}.` : "Lista nie została jeszcze wgrana."} {overdue && "Zaktualizuj listę klubów (przypomnienie co 30 dni)."}</p>
    <p className="text-sm text-gray-300">Wybierz jednocześnie wszystkie pliki PDF ze stron listy PZSS albo jeden plik XLSX. Przed eksportem usuń filtry i zachowaj tę samą kolejność na wszystkich stronach. Przy imporcie PDF kluby bez licencji są pomijane.</p>
    <div className="flex flex-wrap gap-3"><input key={fileInputKey} type="file" accept=".pdf,.xlsx" multiple disabled={busy} onChange={(e) => { setFiles(Array.from(e.target.files || [])); setPreview(null); setMessage(""); }} /><button disabled={!files.length || busy} onClick={() => void upload(false)} className="rounded bg-blue-700 px-4 py-2 disabled:opacity-40">Sprawdź pliki</button></div>
    {files.length > 0 && <p className="text-sm text-gray-300">Wybrano plików: {files.length}</p>}
    {message && <p role="status">{message}</p>}
    {preview && <div className="space-y-2 rounded bg-zinc-800 p-4"><p>Dodane: {preview.added.length}, zmienione: {preview.updated.length}, bez zmian: {preview.unchanged.length}, wycofane z listy: {preview.missing.length}, {preview.skipped_without_license ? "pominięte bez licencji" : "bez licencji"}: {preview.without_license.length}, bez e-maila: {preview.without_email.length}, niepoprawny e-mail: {preview.invalid_email.length}.</p>
      {preview.added_details.length > 0 && <details><summary>Dodane ({preview.added_details.length})</summary><div className="mt-2 space-y-2">{preview.added_details.map((club) => <details key={club.row} className="rounded border border-zinc-600 p-2"><summary>{club.short_name} • {club.license_number || "brak licencji"} • {club.address || "brak adresu"}</summary><ul className="mt-2 space-y-1">{Object.entries(club).filter(([field]) => field !== "row").map(([field, value]) => <li key={field}><strong>{fieldLabels[field] || field}:</strong> {value || "—"}</li>)}</ul></details>)}</div></details>}
      {preview.changed_details.length > 0 && <details><summary>Zmienione ({preview.changed_details.length})</summary><div className="mt-2 space-y-2">{preview.changed_details.map((club) => <details key={club.id} className="rounded border border-zinc-600 p-2"><summary>{club.short_name} • {club.license_number || "brak licencji"}</summary><ul className="mt-2 space-y-2">{club.changes.map((change) => <li key={change.field}><strong>{fieldLabels[change.field] || change.field}:</strong> {change.before || "—"} → {change.after || "—"}</li>)}</ul></details>)}</div></details>}
      {preview.missing_details.length > 0 && <details><summary>Wycofane ({preview.missing_details.length})</summary><ul className="mt-2 space-y-1">{preview.missing_details.map((club) => <li key={club.id}>{club.short_name} • {club.license_number || "brak licencji"} • {club.address || "brak adresu"}</li>)}</ul></details>}
      {([ [preview.skipped_without_license ? "Pominięte bez licencji" : "Bez licencji", preview.without_license], ["Bez e-maila", preview.without_email], ["Niepoprawny e-mail", preview.invalid_email] ] as [string, string[]][]).map(([label, names]) => names.length > 0 && <details key={label}><summary>{label} ({names.length})</summary><p className="whitespace-pre-wrap">{names.join("\n")}</p></details>)}
      <p>Wycofane kluby zachowają dotychczasowe powiązania, ale nie będą dostępne do nowego wyboru.</p><button disabled={busy} onClick={() => void upload(true)} className="rounded bg-green-700 px-4 py-2 disabled:opacity-40">Zatwierdź aktualizację listy</button></div>}
    <PzssCatalogReview clubs={catalog?.clubs || []} />
    <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Szukaj w katalogu" className="rounded border border-zinc-600 bg-zinc-800 px-3 py-2" />
    <p>Kluby: {shown.length}</p><div className="max-h-[32rem] overflow-auto"><table className="w-full text-left text-sm"><thead><tr>{["Nazwa skrócona", "Nazwa pełna", "Licencja", "Telefon", "E-mail", "Status", "Województwo", "Adres", "WZSS", "WWW"].map((name) => <th className="p-2" key={name}>{name}</th>)}</tr></thead><tbody>{shown.map((club) => <tr key={club.id} className="border-t border-zinc-700">{[club.short_name, club.full_name, club.license_number, club.phone, club.email, club.is_permanent ? "aktywny • lokalny" : club.active ? "aktywny" : "wycofany", club.voivodeship, club.address, club.wzss, club.website].map((value, i) => <td key={i} className="p-2">{value || "—"}</td>)}</tr>)}</tbody></table></div>
  </div>;
}
