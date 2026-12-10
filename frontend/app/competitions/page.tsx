import TestEventName from "@/components/TestEventName";
import Link from "next/link";
import { createPageMetadata } from "@/lib/page-metadata";
import type { Metadata } from "next";

import CompetitionList from "../components/CompetitionList";
import CompetitionParticipationFilterButton from "../components/CompetitionParticipationFilterButton";

import { apiUrl } from "@/lib/api";

export const metadata: Metadata = createPageMetadata({
  path: "/competitions",
  title: "Zawody strzeleckie | System Strzelecki",
  description: "Przeglądaj opublikowane zawody strzeleckie: nadchodzące, trwające i zakończone wydarzenia z datą, lokalizacją oraz szczegółami organizatora.",
});

type CompetitionStatusTab = "upcoming" | "live" | "finished" | "joined";

type Competition = {
  is_test?: boolean;
  expires_at?: string;
  id: number;
  name: string;
  date: string;
  location: string;
  latitude: number | null;
  longitude: number | null;
  organizer_full_name: string;
  organizer_logo: string;
  sponsors: string;
  sponsor_logo: string;
  participant_limit: number | null;
  pzss_license_calendar: boolean;
  shooters_count: number;
  status: string;
  disciplines_count: number;
};

type CompetitionsPageProps = {
  searchParams: Promise<{
    status?: string;
  }>;
};

const tabs: {
  key: Exclude<CompetitionStatusTab, "joined">;
  label: string;
  title: string;
  empty: string;
  statuses: string[];
}[] = [
  {
    key: "live",
    label: "Aktualnie trwające zawody",
    title: "Aktualnie Trwające Zawody",
    empty: "Brak aktualnie trwających zawodów.",
    statuses: ["started"],
  },
  {
    key: "upcoming",
    label: "Opublikowane zawody",
    title: "Opublikowane zawody",
    empty: "Brak opublikowanych zawodów.",
    statuses: ["published"],
  },
  {
    key: "finished",
    label: "Zakończone zawody",
    title: "Zakończone Zawody",
    empty: "Brak zakończonych zawodów.",
    statuses: ["completed"],
  },
];

async function getCompetitions() {
  const response = await fetch(
    apiUrl("/competitions"),
    {
      cache: "no-store",
    }
  );

  if (!response.ok) {
    throw new Error("Nie udało się pobrać listy wydarzeń");
  }

  const production = await response.json();
  try {
    const testResponse = await fetch(apiUrl("/public/test-events?event_type=competition"), { cache: "no-store", signal: AbortSignal.timeout(5000) });
    return testResponse.ok ? [...production, ...await testResponse.json()] : production;
  } catch {
    return production;
  }
}

function parseCompetitionTime(dateValue: string) {
  const normalizedDate = dateValue.includes(".")
    ? dateValue.split(".").reverse().join("-")
    : dateValue;
  const time = new Date(`${normalizedDate}T00:00:00`).getTime();

  return Number.isNaN(time)
    ? 0
    : time;
}

export default async function CompetitionsPage({
  searchParams,
}: CompetitionsPageProps) {
  const { status } = await searchParams;
  const competitions: Competition[] = await getCompetitions();
  const defaultTabKey: CompetitionStatusTab = competitions.some(
    (competition) => competition.status === "started"
  )
    ? "live"
    : "upcoming";
  const joinedTab = {
    key: "joined" as const,
    title: "Zawody, w których bierzesz udział",
    empty: "Nie bierzesz udziału w nadchodzących ani trwających zawodach.",
    statuses: ["published", "started"],
  };
  const activeTab = status === "joined"
    ? joinedTab
    : tabs.find((tab) => tab.key === status)
    || tabs.find((tab) => tab.key === defaultTabKey)
    || tabs[0];
  const visibleCompetitions = competitions
    .filter((competition) => activeTab.statuses.includes(competition.status))
    .sort((firstCompetition, secondCompetition) => {
      const firstTime = parseCompetitionTime(firstCompetition.date);
      const secondTime = parseCompetitionTime(secondCompetition.date);

      return activeTab.key === "finished"
        ? secondTime - firstTime
        : firstTime - secondTime;
    });

  return (
    <main className="min-h-screen px-6 py-10">
      <div className="w-full">
        <div className="mb-10">
          <h1 className="text-5xl font-bold text-zinc-950 dark:text-white mb-2">
            {activeTab.title}
          </h1>

          <p className="text-zinc-600 dark:text-gray-400">
            Przeglądaj zawody według statusu, daty i miejsca. Na stronie zawodów znajdziesz konkurencje, opłaty i dostępne zasady udziału.
          </p>
        </div>

        <p className="mb-6 text-zinc-600 dark:text-gray-400">
          Aby się zapisać, wybierz „Zapisz się” przy wydarzeniu i zaloguj się. Dostępność zapisów, limit miejsc i termin określa dane wydarzenie.
          {" "}<Link href="/jak-sie-zapisac" className="font-semibold text-green-700 underline dark:text-green-300">Instrukcja zapisów</Link>.
        </p>

        <div className="flex flex-wrap gap-3 mb-8">
          {tabs.map((tab) => (
            <a
              key={tab.key}
              href={`/competitions?status=${tab.key}`}
              className={`ui-button px-5 py-3 rounded-xl font-bold transition ${
                activeTab.key === tab.key
                  ? "bg-green-700 text-white"
                  : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-gray-300 dark:hover:bg-zinc-700"
              }`}
            >
              {tab.label}
            </a>
          ))}

          <CompetitionParticipationFilterButton
            competitions={competitions}
            isActive={activeTab.key === "joined"}
          />
        </div>

        {activeTab.key !== "finished" && activeTab.key !== "joined" && visibleCompetitions.length === 0 && (
          <div className="mb-6 space-y-2 text-zinc-600 dark:text-gray-400">
            {competitions.some((event) => event.status === "completed") ? (
              <>
              <p>Możesz też przejrzeć <Link className="font-semibold text-green-700 underline dark:text-green-400" href="/competitions?status=finished">zakończone zawody</Link> i ich szczegóły.</p>
              <ul className="list-inside list-disc">
                {competitions.filter((event) => event.status === "completed").sort((a, b) => parseCompetitionTime(b.date) - parseCompetitionTime(a.date)).slice(0, 3).map((event) => (
                  <li key={`${event.is_test ? "test" : "real"}-${event.id}`}><Link className="underline" href={`/competitions/${event.id}${event.is_test ? "?test=1" : ""}`}>{event.is_test ? <TestEventName name={event.name} expiresAt={event.expires_at} /> : event.name} — {event.date}</Link></li>
                ))}
              </ul>
              </>
            ) : (
              <p>Nie ma obecnie opublikowanych zakończonych zawodów. Sprawdź ponownie później.</p>
            )}
          </div>
        )}

        <CompetitionList
          competitions={visibleCompetitions}
          showJoinButton={activeTab.key === "upcoming"}
          emptyMessage={activeTab.empty}
          dateSortDirection={activeTab.key === "finished" ? "desc" : "asc"}
          mapHref={`/competitions/map?status=${activeTab.key === "joined" ? "upcoming" : activeTab.key}`}
          onlyMyEntries={activeTab.key === "joined"}
        />
      </div>
    </main>
  );
}
