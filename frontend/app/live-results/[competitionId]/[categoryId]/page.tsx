"use client";

import PremiumAccessMessage from "@/components/PremiumAccessMessage";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import ResultsLeaderboardTable from "@/app/components/ResultsLeaderboardTable";
import { CompetitionParticipationProvider, DisciplineParticipationCard } from "@/app/components/CompetitionParticipation";
import { apiUrl } from "@/lib/api";
import { getAccessToken } from "@/lib/auth";
import { authHeaderFromToken, PREMIUM_LOGIN_REQUIRED_MESSAGE } from "@/lib/premium";
import TestEventName from "@/components/TestEventName";

type LiveCompetition = {
  id: number;
  name: string;
  date: string;
  location: string;
  organizer_full_name: string;
  status: string;
  completed_at: string;
  expires_at?: string;
};

type LiveCategory = {
  id: string;
  name: string;
  type: "discipline" | "aggregate";
  discipline_ids: number[];
  disciplines_count: number;
};

type LiveShooter = {
  participant_id: number;
  display_name: string;
  profile_photo_url?: string;
  first_name: string;
  last_name: string;
  license_number?: string;
  club: string;
  points: string;
  disciplines_count: number;
  place: number;
};

type LiveLeaderboard = {
  competition: LiveCompetition;
  category: LiveCategory;
  shooters: LiveShooter[];
  updated_at: string;
};

function formatUpdatedAt(value: string) {
  if (!value) {
    return "";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  return date.toLocaleTimeString(
    "pl-PL",
    {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }
  );
}

function LiveLeaderboardContent() {
  const params = useParams<{
    competitionId: string;
    categoryId: string;
  }>();
  const competitionId = Number(params.competitionId);
  const categoryId = params.categoryId;
  const isTest = useSearchParams().get("test") === "1";

  const [leaderboard, setLeaderboard] = useState<LiveLeaderboard | null>(null);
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

    async function loadLeaderboard() {
      try {
        const response = await fetch(
          apiUrl(`/live-results/${isTest ? "test-competitions" : "competitions"}/${competitionId}/categories/${categoryId}`),
          {
            headers: authHeaderFromToken(token),
            cache: "no-store",
          }
        );
        const data = await response.json();

        if (!response.ok) {
          setMessage(data.detail || "Nie udało się pobrać wyników.");
          return;
        }

        if (active) {
          setLeaderboard(data);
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

    loadLeaderboard();
    const intervalId = window.setInterval(loadLeaderboard, 5000);

    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [categoryId, competitionId, isTest]);

  const updatedAt = formatUpdatedAt(leaderboard?.updated_at || "");

  return (
    <CompetitionParticipationProvider competitionId={competitionId} isTest={isTest}>
    <main className="min-h-screen px-6 py-10">
      <div className="w-full">
        <Link
          href={`/live-results/${competitionId}${isTest ? "?test=1" : ""}`}
          className="ui-button mb-6 inline-flex rounded-xl bg-red-700 px-5 py-3 font-bold text-white transition hover:bg-red-600"
        >
          Wróć do kategorii
        </Link>

        {message && (
          <PremiumAccessMessage message={message} className="mb-6 rounded-xl border border-red-900 bg-red-950/50 p-4 text-red-100" />
        )}

        {loading ? (
          <p className="text-zinc-600 dark:text-gray-400">
            Ładowanie wyników...
          </p>
        ) : !leaderboard ? (
          <p className="rounded-xl border border-zinc-200 bg-white p-6 text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-gray-300">
            Ta klasyfikacja nie jest aktualnie dostępna.
          </p>
        ) : (
          <>
            <div className="mb-8">
              <div className="mb-3 flex flex-wrap items-center gap-3">
                <span className="rounded-full border border-green-700 bg-green-950/70 px-4 py-2 text-sm font-bold text-green-200">
                  {leaderboard.competition.status === "completed"
                    ? "Zakończone - widoczne 24 h"
                    : "Auto-odświeżanie co 5 s"}
                </span>

                {updatedAt && (
                  <span className="text-sm font-semibold text-zinc-600 dark:text-gray-400">
                    Ostatnia aktualizacja: {updatedAt}
                  </span>
                )}
              </div>

              <DisciplineParticipationCard disciplineIds={leaderboard.category.type === "discipline" ? leaderboard.category.discipline_ids : []}>
              <h1 className="mb-3 text-4xl font-bold text-zinc-950 dark:text-white sm:text-5xl">
                {leaderboard.category.name}
              </h1>
              </DisciplineParticipationCard>

              <p className="text-zinc-600 dark:text-gray-400">
                {isTest ? <TestEventName name={leaderboard.competition.name} expiresAt={leaderboard.competition.expires_at} /> : leaderboard.competition.name} • {leaderboard.competition.location} • {leaderboard.competition.date}
              </p>
            </div>

            <ResultsLeaderboardTable
              shooters={leaderboard.shooters}
              description="Lista sortuje się automatycznie od najwyższego wyniku."
              emptyMessage="Brak zawodników w tej klasyfikacji."
              linkProfiles={!isTest}
            />
          </>
        )}
      </div>
    </main>
    </CompetitionParticipationProvider>
  );
}

export default function LiveLeaderboardPage() {
  return <Suspense fallback={null}><LiveLeaderboardContent /></Suspense>;
}
