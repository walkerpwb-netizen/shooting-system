"use client";

import PremiumAccessMessage from "@/components/PremiumAccessMessage";
import { useEffect, useState } from "react";

import ResultCompetitionList from "@/app/components/ResultCompetitionList";
import { apiUrl } from "@/lib/api";
import { getAccessToken } from "@/lib/auth";
import { authHeaderFromToken, PREMIUM_LOGIN_REQUIRED_MESSAGE } from "@/lib/premium";

type LiveCompetition = {
  id: number;
  name: string;
  date: string;
  location: string;
  organizer_full_name: string;
  organizer_logo: string;
  sponsor_logo: string;
  shooters_count: number;
  status: string;
  completed_at: string;
  is_test?: boolean;
  expires_at?: string;
};

export default function LiveResultsPage() {
  const [competitions, setCompetitions] = useState<LiveCompetition[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    const token = getAccessToken();

    if (!token) {
      const timeoutId = window.setTimeout(() => {
        if (active) {
          setMessage(PREMIUM_LOGIN_REQUIRED_MESSAGE);
          setLoading(false);
        }
      }, 0);

      return () => {
        active = false;
        window.clearTimeout(timeoutId);
      };
    }

    async function loadCompetitions() {
      try {
        const options: RequestInit = { headers: authHeaderFromToken(token), cache: "no-store" };
        const [response, testResponse] = await Promise.all([
          fetch(apiUrl("/live-results/competitions"), options),
          fetch(apiUrl("/live-results/test-competitions"), options).catch(() => null),
        ]);
        const data = await response.json();

        if (!response.ok) {
          setMessage(data.detail || "Nie udało się pobrać zawodów.");
          return;
        }

        if (active) {
          setCompetitions([...data, ...(testResponse?.ok ? await testResponse.json() : [])]);
          setMessage(testResponse?.ok ? "" : "Nie udało się pobrać zawodów testowych.");
        }
      } catch (error) {
        console.error(error);

        if (active) {
          setMessage("Błąd połączenia z serwerem.");
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadCompetitions();
    const intervalId = window.setInterval(loadCompetitions, 10000);

    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, []);

  return (
    <main className="min-h-screen px-6 py-10">
      <div className="w-full">
        <div className="mb-8">
          <p className="mb-3 inline-flex rounded-full border border-green-700 bg-green-950/70 px-4 py-2 text-sm font-bold text-green-200">
            Na żywo
          </p>

          <h1 className="mb-2 text-4xl font-bold text-zinc-950 dark:text-white sm:text-5xl">
            Wyniki na Żywo
          </h1>

          <p className="max-w-2xl text-zinc-600 dark:text-gray-400">
            Aktualnie trwające zawody oraz wyniki dostępne jeszcze przez 24 godziny po zakończeniu.
          </p>
        </div>

        {message && (
          <PremiumAccessMessage message={message} className="mb-6 rounded-xl border border-red-900 bg-red-950/50 p-4 text-red-100" />
        )}

        {loading ? (
          <p className="text-zinc-600 dark:text-gray-400">
            Ładowanie zawodów...
          </p>
        ) : (
          <ResultCompetitionList
            competitions={competitions}
            emptyTitle="Brak trwających zawodów"
            emptyText="Lista pojawi się automatycznie, gdy organizator rozpocznie zawody albo zakończy je w ciągu ostatnich 24 godzin."
            hrefPrefix="/live-results"
            dateSortDirection="desc"
            live
          />
        )}
      </div>
    </main>
  );
}
