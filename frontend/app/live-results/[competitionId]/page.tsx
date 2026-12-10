"use client";

import PremiumAccessMessage from "@/components/PremiumAccessMessage";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import ResultCategoryList from "@/app/components/ResultCategoryList";
import { CompetitionParticipationProvider } from "@/app/components/CompetitionParticipation";
import { apiUrl } from "@/lib/api";
import { getAccessToken } from "@/lib/auth";
import { authHeaderFromToken, PREMIUM_LOGIN_REQUIRED_MESSAGE } from "@/lib/premium";
import TestEventName from "@/components/TestEventName";

type LiveCategory = {
  id: string;
  name: string;
  type: "discipline" | "aggregate";
  discipline_ids: number[];
  disciplines_count: number;
};

type LiveCompetitionDetails = {
  id: number;
  name: string;
  date: string;
  location: string;
  organizer_full_name: string;
  status: string;
  completed_at: string;
  categories: LiveCategory[];
  expires_at?: string;
};

function LiveCompetitionContent() {
  const params = useParams<{ competitionId: string }>();
  const competitionId = Number(params.competitionId);
  const isTest = useSearchParams().get("test") === "1";

  const [competition, setCompetition] = useState<LiveCompetitionDetails | null>(null);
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

    async function loadCompetition() {
      try {
        const response = await fetch(
          apiUrl(`/live-results/${isTest ? "test-competitions" : "competitions"}/${competitionId}`),
          {
            headers: authHeaderFromToken(token),
            cache: "no-store",
          }
        );
        const data = await response.json();

        if (!response.ok) {
          setMessage(data.detail || "Nie udało się pobrać zawodów.");
          return;
        }

        if (active) {
          setCompetition(data);
          setMessage("");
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

    loadCompetition();
    const intervalId = window.setInterval(loadCompetition, 10000);

    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [competitionId, isTest]);

  const disciplineCategories = competition?.categories.filter(
    (category) => category.type === "discipline"
  ) || [];
  const aggregateCategories = competition?.categories.filter(
    (category) => category.type === "aggregate"
  ) || [];

  return (
    <CompetitionParticipationProvider competitionId={competitionId} isTest={isTest}>
    <main className="min-h-screen px-6 py-10">
      <div className="w-full">
        <Link
          href="/live-results"
          className="ui-button mb-6 inline-flex rounded-xl bg-red-700 px-5 py-3 font-bold text-white transition hover:bg-red-600"
        >
          Wróć do zawodów
        </Link>

        {message && (
          <PremiumAccessMessage message={message} className="mb-6 rounded-xl border border-red-900 bg-red-950/50 p-4 text-red-100" />
        )}

        {loading ? (
          <p className="text-zinc-600 dark:text-gray-400">
            Ładowanie kategorii...
          </p>
        ) : !competition ? (
          <p className="rounded-xl border border-zinc-200 bg-white p-6 text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-gray-300">
            Te zawody nie są aktualnie dostępne w wynikach na żywo.
          </p>
        ) : (
          <>
            <div className="mb-8">
              <p className="mb-3 inline-flex rounded-full border border-green-700 bg-green-950/70 px-4 py-2 text-sm font-bold text-green-200">
                {competition.status === "completed"
                  ? "Zakończone - widoczne 24 h"
                  : "Wyniki na żywo"}
              </p>

              <h1 className="mb-3 text-4xl font-bold text-zinc-950 dark:text-white sm:text-5xl">
                {isTest ? <TestEventName name={competition.name} expiresAt={competition.expires_at} /> : competition.name}
              </h1>

              <div className="flex flex-wrap gap-x-5 gap-y-2 text-zinc-600 dark:text-gray-400">
                <span>{competition.location}</span>
                <span>{competition.date}</span>
                <span>{competition.organizer_full_name}</span>
              </div>
            </div>

            <section className="mb-8">
              <h2 className="mb-4 text-2xl font-bold text-zinc-950 dark:text-white">
                Dostępne konkurencje
              </h2>

              {disciplineCategories.length === 0 ? (
                <ResultCategoryList
                  categories={disciplineCategories}
                  emptyMessage="Brak konkurencji w tych zawodach."
                  hrefPrefix={`/live-results/${competition.id}`}
                  isTest={isTest}
                />
              ) : (
                <ResultCategoryList
                  categories={disciplineCategories}
                  emptyMessage="Brak konkurencji w tych zawodach."
                  hrefPrefix={`/live-results/${competition.id}`}
                  isTest={isTest}
                />
              )}
            </section>

            <section>
              <h2 className="mb-4 text-2xl font-bold text-zinc-950 dark:text-white">
                Klasyfikacje zbiorcze
              </h2>

              <ResultCategoryList
                categories={aggregateCategories}
                hrefPrefix={`/live-results/${competition.id}`}
                isTest={isTest}
              />
            </section>
          </>
        )}
      </div>
    </main>
    </CompetitionParticipationProvider>
  );
}

export default function LiveCompetitionPage() {
  return <Suspense fallback={null}><LiveCompetitionContent /></Suspense>;
}
