"use client";

import { useCallback, useEffect, useState } from "react";
import { apiUrl } from "@/lib/api";
import { getAccessToken } from "@/lib/auth";

type Club = { id: number; short_name: string; full_name: string; address: string; license_number: string; email: string; active: boolean };
type ClubAccount = { id: number; name: string; email: string; license_number: string; status: string; candidate_ids: number[] };
type Group = { name: string; count: number; membership_count: number; ambiguous: boolean; suggested_ids: number[]; users: { id: number; name: string; email: string }[] };

export default function PzssCatalogReview({ clubs }: { clubs: Club[] }) {
  const [groups, setGroups] = useState<Group[]>([]);
  const [clubAccounts, setClubAccounts] = useState<ClubAccount[]>([]);
  const [selection, setSelection] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [selectedUsers, setSelectedUsers] = useState<Record<string, number[]>>({});
  const [searches, setSearches] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const load = useCallback(async () => {
    const response = await fetch(apiUrl("/admin/pzss-catalog/unresolved"), { headers: { Authorization: `Bearer ${getAccessToken()}` }, cache: "no-store" });
    if (!response.ok) throw new Error("Nie udało się pobrać nazw do weryfikacji.");
    const data = await response.json();
    setGroups(data.groups);
    setClubAccounts(data.club_accounts);
  }, []);
  useEffect(() => { void Promise.resolve().then(load).catch((error: Error) => setMessage(error.message)); }, [load]);
  async function resolve(group: Group) {
    const choice = selection[group.name];
    const noClub = choice === "no-club";
    const id = noClub ? null : Number(choice);
    const ids = selectedUsers[group.name] || [];
    if ((!noClub && !id) || !ids.length) return;
    setBusy(group.name); setMessage("");
    try {
      const response = await fetch(apiUrl("/admin/pzss-catalog/resolve"), { method: "POST", headers: { Authorization: `Bearer ${getAccessToken()}`, "Content-Type": "application/json" }, body: JSON.stringify({ source_name: group.name, catalog_club_id: id, no_club: noClub, expected_count: ids.length, user_ids: ids }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.detail || "Nie udało się powiązać kont.");
      setMessage(noClub ? `Ustawiono brak klubu dla kont: ${result.updated}.` : `Powiązano kont: ${result.updated}.`);
      setSelectedUsers((old) => ({ ...old, [group.name]: [] }));
      await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Błąd połączenia."); }
    finally { setBusy(""); }
  }
  const active = clubs.filter((club) => club.active);
  const total = groups.reduce((sum, group) => sum + group.count, 0);
  return <section className="space-y-3 rounded-xl border border-zinc-700 p-4">
    <h3 className="text-lg font-bold text-white">Nazwy kont do weryfikacji</h3>
    <p>Do sprawdzenia: {total} kont, {groups.length} grup nazw. Propozycje są podpowiedziami — wybierz klub po sprawdzeniu danych.</p>
    {message && <p role="status">{message}</p>}
    {clubAccounts.length > 0 && <details className="rounded border border-yellow-700 p-3"><summary>Konta klubowe do osobnego sprawdzenia: {clubAccounts.length}</summary><p className="mt-2 text-sm">Automatyczne powiązanie wymaga zgodnej nazwy, adresu e-mail i numeru licencji. Obecny status tych kont pozostaje bez zmian.</p>{clubAccounts.map((account) => <div key={account.id} className="mt-3 border-t border-zinc-700 pt-2"><p><strong>{account.name}</strong> • ID {account.id} • {account.email} • {account.license_number || "brak licencji"} • {account.status}</p>{account.candidate_ids.length ? account.candidate_ids.map((id) => { const club = clubs.find((item) => item.id === id); return club ? <p key={id} className="text-sm text-gray-400">Katalog: {club.short_name} — {club.full_name} • {club.address} • {club.license_number || "brak licencji"} • {club.email || "brak e-maila"}</p> : null; }) : <p className="text-sm text-gray-400">Brak dokładnej nazwy w katalogu.</p>}</div>)}</details>}
    {groups.map((group) => {
      const suggested = active.filter((club) => group.suggested_ids.includes(club.id));
      const query = (searches[group.name] || "").trim().toLocaleLowerCase("pl");
      const rest = query.length >= 2 ? active.filter((club) => !group.suggested_ids.includes(club.id) && `${club.short_name} ${club.full_name} ${club.address}`.toLocaleLowerCase("pl").includes(query)).slice(0, 30) : [];
      return <div key={group.name} className="space-y-2 border-t border-zinc-700 pt-3">
        <p><strong>{group.name}</strong> — kont: {group.count}{group.ambiguous ? " • nazwa występuje w katalogu kilka razy" : ""}{group.membership_count ? " • istniejące członkostwo wymaga sprawdzenia" : ""}</p>
        <div className="space-y-1">{group.users.map((user) => <label key={user.id} className="flex items-center gap-2"><input type="checkbox" checked={(selectedUsers[group.name] || []).includes(user.id)} onChange={(event) => setSelectedUsers((old) => ({ ...old, [group.name]: event.target.checked ? [...(old[group.name] || []), user.id] : (old[group.name] || []).filter((id) => id !== user.id) }))} />{user.name || "Bez imienia i nazwiska"} • {user.email} • ID {user.id}</label>)}</div>
        <div className="flex flex-wrap gap-2"><input value={searches[group.name] || ""} onChange={(event) => { setSearches((old) => ({ ...old, [group.name]: event.target.value })); setSelection((old) => ({ ...old, [group.name]: "" })); }} placeholder="Szukaj innego klubu" className="rounded border border-zinc-600 bg-zinc-800 px-3 py-2" /><select aria-label={`Klub dla ${group.name}`} value={selection[group.name] || ""} onChange={(event) => setSelection((old) => ({ ...old, [group.name]: event.target.value }))} className="max-w-full rounded border border-zinc-600 bg-zinc-800 px-3 py-2">
          <option value="">Wybierz właściwy klub</option>
          <option value="no-club">Brak klubu</option>
          {suggested.length > 0 && <optgroup label="Podpowiedzi">{suggested.map((club) => <option key={club.id} value={club.id}>{club.short_name} — {club.full_name} • {club.address} • {club.license_number || "brak licencji"}</option>)}</optgroup>}
          <optgroup label="Pozostałe kluby">{rest.map((club) => <option key={club.id} value={club.id}>{club.short_name} — {club.full_name} • {club.address} • {club.license_number || "brak licencji"}</option>)}</optgroup>
        </select><button type="button" disabled={!selection[group.name] || !(selectedUsers[group.name] || []).length || Boolean(busy)} onClick={() => void resolve(group)} className="rounded bg-green-700 px-3 py-2 disabled:opacity-40">{selection[group.name] === "no-club" ? "Ustaw brak klubu" : "Powiąż zaznaczone"} ({(selectedUsers[group.name] || []).length})</button></div>
      </div>;
    })}
  </section>;
}
