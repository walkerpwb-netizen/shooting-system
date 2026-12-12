"use client";

import Image from "next/image";
import dynamic from "next/dynamic";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter, useSearchParams } from "next/navigation";

import SocialMediaIcons from "@/components/SocialMediaIcons";
import TestEventName from "@/components/TestEventName";
import { apiUrl } from "@/lib/api";
import PzssOfficialsDialog, { type PzssOfficials } from "@/components/PzssOfficialsDialog";
import { getShootingRanges, type ShootingRange } from "@/lib/shooting-ranges";
import { authFetch, getAuthSnapshot, isOrganizer, subscribeToAuthChange } from "@/lib/auth";
import { disciplineSnapshot, hasUnsavedOrganizerChanges } from "@/lib/organizer-unsaved";
import {
  HUNTING_TRAP_SHOTS_COUNT,
  HUNTING_TRAP_TARGETS_COUNT,
  HUNTING_TRAP_VARIANT,
  POWER_FACTOR_OPTIONS,
  getDynamicDisciplineDivisions,
  isHuntingTrapDiscipline,
  isClayDisciplineType,
  isPracticalShotgunDisciplineType,
  isDynamicStageDisciplineType,
} from "@/lib/disciplines";

type Competition = {
  is_test?: boolean;
  expires_at?: string;
  has_pzss_communique: boolean;
  id: number;
  name: string;
  event_type?: EventType;
  description?: string;
  date: string;
  location: string;
  shooting_range_id?: number | null;
  latitude: number | null;
  longitude: number | null;
  entry_fee: string;
  organizer_full_name: string;
  organizer_logo: string;
  sponsors: string;
  sponsor_logo: string;
  participant_limit: number | null;
  registration_deadline: string | null;
  min_participants: number | null;
  pzss_license_calendar: boolean;
  requires_licensed_judge: boolean;
  club_discount_enabled: boolean;
  club_discount_scope: "competition" | "discipline";
  club_discount_amount: string;
  club_discount_clubs: string;
  club_discount_catalog_ids?: number[];
  status: string;
  disciplines_count: number;
  shooters_count: number;
  judges_count: number;
  missing_judge_disciplines?: string[];
  disciplines?: {
    id: number;
    name: string;
    description: string;
    discipline_type: string;
    scoring_type: string;
    discipline_type_label?: string;
    shots_count: number;
    trap_variant: string;
    trap_series_count: number;
    clay_variant?: string;
    clay_series_count?: number;
    ammo_type: string;
    ammo_price: string;
    clay_price: string;
    entry_fee: string;
    fixed_power_factor: string;
    fixed_division: string;
    one_hand_bonus_enabled?: boolean;
    display_order?: number;
    stages?: DynamicStage[];
  }[];
  participants?: {
    id: number;
    display_name: string;
  }[];
  judges?: {
    id: number;
    user_email: string;
    display_name: string;
    is_head_judge: boolean;
  }[];
  judge_assignments?: {
    id: number;
    judge_email: string;
    discipline_id: number | null;
    discipline_name: string;
    display_name: string;
    is_head_judge: boolean;
  }[];
};

type EventType = "competition" | "training";
type Discipline = {
  id?: number;
  name: string;
  description: string;
  discipline_type: string;
  scoring_type: string;
  shots_count: number;
  trap_variant: string;
  trap_series_count: number;
  ammo_type: string;
  ammo_price: string;
  clay_price: string;
  entry_fee: string;
  fixed_power_factor: string;
  fixed_division: string;
  one_hand_bonus_enabled: boolean;
  display_order?: number;
  stages: DynamicStage[];
};

type CustomPenalty = {
  name: string;
  value: string;
};

type DynamicStage = {
  id?: number;
  stage_number: number;
  name: string;
  stage_type: string;
  briefing: string;
  notes: string;
  min_rounds: number;
  paper_targets: number;
  mini_paper_targets: number;
  classic_targets: number;
  paper_no_shoots: number;
  moving_targets: number;
  swingers: number;
  drop_turners: number;
  poppers: number;
  mini_poppers: number;
  plates: number;
  mini_plates: number;
  steel_no_shoots: number;
  popper_points: number;
  mini_popper_points: number;
  plate_points: number;
  mini_plate_points: number;
  paper_required_hits: number;
  penalty_miss: string;
  penalty_no_shoot: string;
  penalty_procedural: string;
  penalty_ftsa: string;
  penalty_extra_shot: string;
  penalty_extra_hit: string;
  custom_penalties: CustomPenalty[];
};

type OrganizerTab = "current" | "history";

const LeafletLocationPicker = dynamic(
  () => import("../components/LeafletLocationPicker"),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full items-center justify-center bg-zinc-800 text-sm font-semibold text-gray-300">
        Ładowanie mapy...
      </div>
    ),
  }
);

const disciplineTypeGroups = [
  {
    label: "Konkurencje pistoletowe i rewolwerowe",
    options: [
      { value: "pistol-air-10m", label: "Pistolet pneumatyczny 10 m (Ppn)" },
      { value: "pistol-sport-25m", label: "Pistolet sportowy 25 m (Psp)" },
      { value: "pistol-rapid-fire-25m", label: "Pistolet szybkostrzelny 25 m (Psz)" },
      { value: "pistol-free-50m", label: "Pistolet dowolny 50 m (Pdw)" },
      { value: "pistol-center-fire-25m", label: "Pistolet centralnego zapłonu 25 m (Pcz)" },
      { value: "pistol-rimfire-25m", label: "Pistolet bocznego zapłonu 25 m" },
      { value: "pistol-rimfire-10m", label: "Pistolet bocznego zapłonu 10 m" },
      { value: "pistol-standard-25m", label: "Pistolet standardowy 25 m (Pst)" },
      { value: "ipsc-pistol", label: "IPSC Pistolet" },
      { value: "idpa", label: "IDPA" },
      { value: "action-air", label: "Action Air" },
    ],
  },
  {
    label: "Konkurencje karabinowe",
    options: [
      { value: "rifle-air-10m", label: "Karabin pneumatyczny 10 m (Kpn)" },
      { value: "rifle-sport-50m-60-prone", label: "Karabin sportowy 50 m - 60 leżąc (Ksp 60)" },
      { value: "rifle-3-positions-50m", label: "Karabin 3 postawy 50 m (Ksp 3×20 / Kdw 3×40)" },
      { value: "rifle-free-300m-prone", label: "Karabin dowolny 300 m - leżąc" },
      { value: "rifle-free-300m-3-positions", label: "Karabin dowolny 300 m - 3 postawy" },
      { value: "rifle-standard-300m", label: "Karabin standardowy 300 m (Kst)" },
      { value: "moving-target", label: "Ruchoma tarcza (RT)" },
      { value: "long-range", label: "Strzelanie długodystansowe (Long Range)" },
      { value: "centerfire-rifle", label: "Karabin centralnego zapłonu (KCZ)" },
      { value: "ipsc-rifle", label: "IPSC Rifle" },
      { value: "practical-rifle", label: "Karabin praktyczny (KPr)" },
      { value: "pcc", label: "PCC (Pistol Caliber Carbine)" },
      { value: "2gun", label: "2GUN" },
      { value: "3gun", label: "3-Gun (Multi-Gun)" },
    ],
  },
  {
    label: "Konkurencje strzelbowe",
    options: [
      { value: "trap", label: "Trap" },
      { value: "skeet", label: "Skeet" },
      { value: "double-trap", label: "Double Trap" },
      { value: "trap-mix", label: "Trap MIX" },
      { value: "skeet-mix", label: "Skeet MIX" },
      { value: "practical-shotgun", label: "Strzelba praktyczna (SPr)" },
      { value: "ipsc-shotgun", label: "IPSC Shotgun" },
    ],
  },
  {
    label: "Dyscypliny niszowe i historyczne",
    options: [
      { value: "black-powder", label: "Strzelectwo czarnoprochowe" },
      { value: "cowboy-action-shooting", label: "Strzelectwo westernowe (Cowboy Action Shooting - CAS)" },
      { value: "sporting-clays", label: "Strzelectwo parkurowe (Sporting Clays / Parcours de Chasse)" },
      { value: "historical-shooting", label: "Strzelectwo historyczne" },
      { value: "kurkowe-shooting", label: "Strzelectwo kurkowe" },
    ],
  },
];

const temporarilyUnsupportedDisciplineTypes = new Set([
  "double-trap",
  "trap-mix",
  "skeet-mix",
  "sporting-clays",
  "cowboy-action-shooting",
]);

function hasText(value: string) {
  return Boolean(value.trim());
}

function normalizeRangeSearch(value: string) {
  return value.trim().toLocaleLowerCase("pl-PL").normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/ł/g, "l");
}

function datetimeLocalValue(value: string | null | undefined) {
  if (!value) {
    return "";
  }

  const match = value.match(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);

  if (match) {
    return match[0];
  }

  const parsed = new Date(value);

  if (Number.isNaN(parsed.getTime())) {
    return "";
  }

  const timezoneOffsetMs = parsed.getTimezoneOffset() * 60 * 1000;

  return new Date(parsed.getTime() - timezoneOffsetMs).toISOString().slice(0, 16);
}

function isFutureDateTimeLocal(value: string) {
  if (!value) {
    return false;
  }

  const timestamp = new Date(value).getTime();

  return Number.isFinite(timestamp) && timestamp > Date.now();
}

function isPositiveNumber(value: string | number) {
  return hasText(String(value)) && Number(value) > 0;
}

function isNonNegativeNumber(value: string) {
  return hasText(value) && Number(value) >= 0;
}

function isNonNegativeWholeNumber(value: string | number) {
  const normalizedValue = String(value);
  return hasText(normalizedValue)
    && Number(normalizedValue) >= 0
    && Number.isInteger(Number(normalizedValue));
}

function requiredFieldClass(isValid: boolean) {
  return `w-full border bg-zinc-800 p-4 rounded-xl text-white outline-none transition focus:ring-2 ${
    isValid
      ? "border-emerald-500 focus:border-emerald-400 focus:ring-emerald-500/30"
      : "border-red-500 focus:border-red-400 focus:ring-red-500/30"
  }`;
}

function displayDateInput(value: string) {
  if (!value) return "Wybierz datę";
  const [datePart, timePart] = value.split("T");
  const [year, month, day] = datePart.split("-");
  return `${day}.${month}.${year}${timePart ? `, ${timePart}` : ""}`;
}

function optionalNumberFieldClass(value: string) {
  if (!hasText(value)) {
    return "w-full border border-zinc-700 bg-zinc-800 p-4 rounded-xl text-white outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-500/20";
  }

  return requiredFieldClass(isNonNegativeNumber(value));
}

function requiredContainerClass(isValid: boolean) {
  return `border p-4 rounded-xl text-white transition ${
    isValid
      ? "border-emerald-500 bg-emerald-950/20"
      : "border-red-500 bg-red-950/20"
  }`;
}

const ammoTypes = [
  ".22 LR (5,6 mm)",
  "9×19 mm Parabellum",
  ".38 Special",
  ".357 Magnum",
  ".40 S&W",
  ".45 ACP",
  ".223 Rem / 5.56 NATO",
  ".308 Winchester",
  "6.5 Creedmoor",
  "6 mm BR Norma",
  "12/70 (12 Gauge)",
  "12/76 Magnum",
  "20 Gauge",
  ".17 HMR",
  "7.62×39",
  "7.62×54R",
  ".300 Winchester Magnum",
  ".338 Lapua Magnum",
  ".44 Magnum",
  ".32 S&W Long",
  "9×18 Makarov",
  "7.65 Browning",
  ".380 ACP",
];

const trapTargetsPerSeries = 25;
const trapShotsPerTarget = 2;
const trapVariantOptions = [
  { value: HUNTING_TRAP_VARIANT, label: "Trap Myśliwski 20", seriesCount: 1 },
  { value: "trap-25", label: "Trap 25", seriesCount: 1 },
  { value: "trap-50", label: "Trap 50", seriesCount: 2 },
  { value: "trap-75", label: "Trap 75", seriesCount: 3 },
  { value: "trap-125", label: "Trap 125", seriesCount: 5 },
  { value: "manual", label: "ustaw liczbę serii ręcznie", seriesCount: null },
];
const skeetVariantOptions = [
  { value: "skeet-25", label: "Skeet 25", seriesCount: 1 },
  { value: "skeet-50", label: "Skeet 50", seriesCount: 2 },
  { value: "skeet-75", label: "Skeet 75", seriesCount: 3 },
  { value: "skeet-125", label: "Skeet 125", seriesCount: 5 },
  { value: "manual", label: "ustaw liczbę serii ręcznie", seriesCount: null },
];

function isClayDiscipline(discipline: Discipline) {
  return isClayDisciplineType(discipline.discipline_type);
}

function isPracticalShotgunDiscipline(discipline: Discipline) {
  return isPracticalShotgunDisciplineType(discipline.discipline_type);
}

function isDynamicStageDiscipline(discipline: Discipline) {
  return isDynamicStageDisciplineType(discipline.discipline_type);
}

function createBlankStage(stageNumber: number, source?: DynamicStage): DynamicStage {
  const stage = {
    id: undefined,
    stage_number: stageNumber,
    name: source?.name || `Stage ${stageNumber}`,
    stage_type: source?.stage_type || "short",
    briefing: source?.briefing || "",
    notes: source?.notes || "",
    min_rounds: source?.min_rounds || 0,
    paper_targets: source?.paper_targets || 0,
    mini_paper_targets: source?.mini_paper_targets || 0,
    classic_targets: source?.classic_targets || 0,
    paper_no_shoots: source?.paper_no_shoots || 0,
    moving_targets: source?.moving_targets || 0,
    swingers: source?.swingers || 0,
    drop_turners: source?.drop_turners || 0,
    poppers: source?.poppers || 0,
    mini_poppers: source?.mini_poppers || 0,
    plates: source?.plates || 0,
    mini_plates: source?.mini_plates || 0,
    steel_no_shoots: source?.steel_no_shoots || 0,
    popper_points: source?.popper_points ?? 5,
    mini_popper_points: source?.mini_popper_points ?? 5,
    plate_points: source?.plate_points ?? 5,
    mini_plate_points: source?.mini_plate_points ?? 5,
    paper_required_hits: 0,
    penalty_miss: source?.penalty_miss || "-10",
    penalty_no_shoot: source?.penalty_no_shoot || "-10",
    penalty_procedural: source?.penalty_procedural || "-10",
    penalty_ftsa: source?.penalty_ftsa || "-10",
    penalty_extra_shot: source?.penalty_extra_shot || "-10",
    penalty_extra_hit: source?.penalty_extra_hit || "-10",
    custom_penalties: source?.custom_penalties?.length
      ? source.custom_penalties.map((penalty) => ({ ...penalty }))
      : [{ name: "", value: "0" }],
  };

  return {
    ...stage,
    paper_required_hits: source?.paper_required_hits ?? stageDefaultPaperHits(stage),
  };
}

function stagePaperTargets(stage: DynamicStage) {
  return (
    Number(stage.paper_targets || 0)
    + Number(stage.mini_paper_targets || 0)
    + Number(stage.classic_targets || 0)
    + Number(stage.moving_targets || 0)
    + Number(stage.swingers || 0)
    + Number(stage.drop_turners || 0)
  );
}

function stageDefaultPaperHits(stage: DynamicStage) {
  return stagePaperTargets(stage) * 2;
}

export default function OrganizerPage() {
  return (
    <Suspense fallback={null}>
      <OrganizerContent />
    </Suspense>
  );
}

function stageSteelTargets(stage: DynamicStage) {
  return (
    Number(stage.poppers || 0)
    + Number(stage.mini_poppers || 0)
    + Number(stage.plates || 0)
    + Number(stage.mini_plates || 0)
  );
}

const paperTargetFieldOptions: Array<[keyof DynamicStage, string]> = [
  ["paper_targets", "Pełne tarcze IPSC"],
  ["mini_paper_targets", "Mini tarcze IPSC"],
  ["classic_targets", "Tarcze klasyczne / inne"],
  ["paper_no_shoots", "No Shoot papierowe"],
  ["moving_targets", "Cele ruchome"],
  ["swingers", "Swingery"],
  ["drop_turners", "Drop turnery"],
];

const scoredPaperTargetStageFields = new Set<keyof DynamicStage>([
  "paper_targets",
  "mini_paper_targets",
  "classic_targets",
  "moving_targets",
  "swingers",
  "drop_turners",
]);

function stageRequiredPaperHits(stage: DynamicStage) {
  const configuredHits = Number(stage.paper_required_hits);

  if (Number.isFinite(configuredHits) && configuredHits > 0) {
    return Math.floor(configuredHits);
  }

  return stageDefaultPaperHits(stage);
}

function stagePaperShotsPerTarget(stage: DynamicStage) {
  const paperTargets = stagePaperTargets(stage);

  if (paperTargets <= 0) {
    return 0;
  }

  return Math.max(Math.floor(stageRequiredPaperHits(stage) / paperTargets), 1);
}

function firstActiveScoredPaperTargetField(stage: DynamicStage) {
  return paperTargetFieldOptions.find(([field]) =>
    scoredPaperTargetStageFields.has(field) && Number(stage[field] || 0) > 0
  )?.[0] || "";
}

function stageComputedMinRounds(stage: DynamicStage) {
  return stageRequiredPaperHits(stage) + stageSteelTargets(stage);
}

function stageMaxPoints(stage: DynamicStage) {
  return (
    stageRequiredPaperHits(stage) * 5
    + Number(stage.poppers || 0) * Number(stage.popper_points ?? 5)
    + Number(stage.mini_poppers || 0) * Number(stage.mini_popper_points ?? 5)
    + Number(stage.plates || 0) * Number(stage.plate_points ?? 5)
    + Number(stage.mini_plates || 0) * Number(stage.mini_plate_points ?? 5)
  );
}

function stageTargetsCount(stage: DynamicStage) {
  return stagePaperTargets(stage) + stageSteelTargets(stage);
}

function stageHasScoredTarget(stage: DynamicStage) {
  return stageTargetsCount(stage) > 0;
}

const stageTypeOptions = [
  { value: "short", label: "Short Course", title: "Krótki tor, zwykle niższa liczba strzałów i prostszy plan." },
  { value: "medium", label: "Medium Course", title: "Średni tor z większą liczbą celów i wariantów rozwiązania." },
  { value: "long", label: "Long Course", title: "Długi tor, zwykle najbardziej rozbudowany przebieg Stage." },
  { value: "classifier", label: "Classifier", title: "Tor klasyfikacyjny używany do porównywania umiejętności." },
  { value: "other", label: "Inny", title: "Niestandardowy tor opisany przez organizatora." },
];

function getClayVariantOptions(discipline: Discipline) {
  return discipline.discipline_type === "skeet" ? skeetVariantOptions : trapVariantOptions;
}

function getTrapPresetSeriesCount(discipline: Discipline, trapVariant: string) {
  return getClayVariantOptions(discipline).find((option) => option.value === trapVariant)?.seriesCount ?? null;
}

function getTrapSeriesCount(discipline: Discipline) {
  const presetSeriesCount = getTrapPresetSeriesCount(discipline, discipline.trap_variant);

  if (presetSeriesCount !== null) {
    return presetSeriesCount;
  }

  return Math.max(Number(discipline.trap_series_count || 0), 0);
}

function getTrapTargetsCount(discipline: Discipline) {
  if (isHuntingTrapDiscipline(discipline)) {
    return HUNTING_TRAP_TARGETS_COUNT;
  }

  return getTrapSeriesCount(discipline) * trapTargetsPerSeries;
}

function getTrapShotsCount(discipline: Discipline) {
  if (isHuntingTrapDiscipline(discipline)) {
    return HUNTING_TRAP_SHOTS_COUNT;
  }

  const shotsPerTarget = discipline.discipline_type === "skeet" ? 1 : trapShotsPerTarget;
  return getTrapTargetsCount(discipline) * shotsPerTarget;
}

const competitionStatusLabels: Record<string, string> = {
  draft: "Szkic",
  published: "Opublikowane",
  started: "Trwające",
  completed: "Zakończone",
  cancelled: "Odwołane",
};

function getCompetitionStatusLabel(status: string) {
  return competitionStatusLabels[status] || status;
}

function canViewCompetitionResults(status: string) {
  return status === "started" || status === "completed";
}

function parseCompetitionTime(dateValue: string) {
  const normalizedDate = dateValue.includes(".")
    ? dateValue.split(".").reverse().join("-")
    : dateValue;
  const time = new Date(`${normalizedDate}T00:00:00`).getTime();

  return Number.isNaN(time)
    ? Number.MAX_SAFE_INTEGER
    : time;
}

function hasShooterEntries(competition: Competition) {
  return (competition.shooters_count || competition.participants?.length || 0) > 0;
}

function isCompetitionDateReached(dateValue: string) {
  const normalizedDate = dateValue.includes(".")
    ? dateValue.split(".").reverse().join("-")
    : dateValue;
  const competitionDate = new Date(`${normalizedDate}T00:00:00`);

  if (Number.isNaN(competitionDate.getTime())) {
    return false;
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return competitionDate <= today;
}

function positiveIntegerParam(value: string | null) {
  const parsedValue = Number(value);

  return Number.isInteger(parsedValue) && parsedValue > 0
    ? parsedValue
    : null;
}

const ORGANIZER_TEST_MODE_KEY = "shooting-system:organizer-test-mode";
const ORGANIZER_TEST_MODE_CHANGE = "shooting-system:organizer-test-mode-change";

function subscribeOrganizerTestMode(onChange: () => void) {
  window.addEventListener(ORGANIZER_TEST_MODE_CHANGE, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(ORGANIZER_TEST_MODE_CHANGE, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function getOrganizerTestModeSnapshot() {
  return localStorage.getItem(ORGANIZER_TEST_MODE_KEY) === "1" ? "1" : "0";
}

function OrganizerContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const adminClubId = searchParams.get("admin_club_id") || "";
  const adminEditCompetitionId = positiveIntegerParam(
    searchParams.get("admin_edit_competition_id")
  );
  const adminClubQuery = adminClubId
    ? `?admin_club_id=${encodeURIComponent(adminClubId)}`
    : "";

  const modeSnapshot = useSyncExternalStore(subscribeOrganizerTestMode, getOrganizerTestModeSnapshot, () => null);
  const modeReady = modeSnapshot !== null;
  const testMode = modeSnapshot === "1";
  const [testClock, setTestClock] = useState(() => Date.now());
  const modeRef = useRef(testMode);
  useEffect(() => { modeRef.current = testMode; }, [testMode]);
  const [competitions, setCompetitions] = useState<Competition[]>([]);
  const [activeTab, setActiveTab] = useState<OrganizerTab>("current");
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [eventType, setEventType] = useState<EventType>("competition");
  const [eventDescription, setEventDescription] = useState("");
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [location, setLocation] = useState("");
  const [shootingRangeId, setShootingRangeId] = useState<number | null>(null);
  const [ranges, setRanges] = useState<ShootingRange[]>([]);
  const [rangeSearch, setRangeSearch] = useState("");
  const [rangeSuggestionsOpen, setRangeSuggestionsOpen] = useState(false);
  const [activeRangeIndex, setActiveRangeIndex] = useState(0);
  const [rangesError, setRangesError] = useState("");
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [locatingMapPosition, setLocatingMapPosition] = useState(false);
  const [mapLocationMessage, setMapLocationMessage] = useState("");
  const [entryFee, setEntryFee] = useState("");
  const [organizerLogo, setOrganizerLogo] = useState("");
  const [sponsors, setSponsors] = useState("");
  const [sponsorLogo, setSponsorLogo] = useState("");
  const [useParticipantLimit, setUseParticipantLimit] = useState(false);
  const [participantLimit, setParticipantLimit] = useState("");
  const [useRegistrationDeadline, setUseRegistrationDeadline] = useState(false);
  const [registrationDeadline, setRegistrationDeadline] = useState("");
  const [useMinParticipants, setUseMinParticipants] = useState(false);
  const [minParticipants, setMinParticipants] = useState("");
  const [pzssLicenseCalendar, setPzssLicenseCalendar] = useState(false);
  const [requiresLicensedJudge, setRequiresLicensedJudge] = useState<boolean | null>(null);
  const [clubDiscountEnabled, setClubDiscountEnabled] = useState(false);
  const [clubDiscountScope, setClubDiscountScope] = useState<"competition" | "discipline">("competition");
  const [clubDiscountAmount, setClubDiscountAmount] = useState("");
  const [clubDiscountClubs, setClubDiscountClubs] = useState("");
  const [catalogClubs, setCatalogClubs] = useState<{id: number; short_name: string; full_name: string; address: string; license_number: string}[]>([]);
  const [clubDiscountIds, setClubDiscountIds] = useState<number[]>([]);
  const [clubDiscountSearch, setClubDiscountSearch] = useState("");
  const [message, setMessage] = useState("");
  const [premiumPublicationDialog, setPremiumPublicationDialog] = useState("");
  const [disciplines, setDisciplines] = useState<Discipline[]>([]);
  const [eventDetailsOpen, setEventDetailsOpen] = useState(true);
  const [disciplineOpen, setDisciplineOpen] = useState<boolean[]>([]);
  const [sectionSaveStatus, setSectionSaveStatus] = useState<{ scope: "event" | number; text: string } | null>(null);
  const savedForm = useRef<{ event: string; disciplines: Map<number, string> } | null>(null);
  const [loading, setLoading] = useState(false);
  const [resultsPdfDownloadingId, setResultsPdfDownloadingId] = useState<number | null>(null);
  const [resultsExcelDownloadingId, setResultsExcelDownloadingId] = useState<number | null>(null);
  const [pzssDialogCompetition, setPzssDialogCompetition] = useState<Competition | null>(null);
  const [pzssPdfDownloadingId, setPzssPdfDownloadingId] = useState<number | null>(null);
  const [copyDialogCompetition, setCopyDialogCompetition] = useState<Competition | null>(null);
  const [copyingCompetitionId, setCopyingCompetitionId] = useState<number | null>(null);
  const [cancelDialogCompetition, setCancelDialogCompetition] = useState<Competition | null>(null);
  const [notifyCancelledParticipants, setNotifyCancelledParticipants] = useState(false);
  const [cancellationReason, setCancellationReason] = useState("");
  const [cancellingCompetitionId, setCancellingCompetitionId] = useState<number | null>(null);
  const [editingCompetitionId, setEditingCompetitionId] = useState<number | null>(null);
  const [editingCompetitionStatus, setEditingCompetitionStatus] = useState("");
  const [deletingDisciplineId, setDeletingDisciplineId] = useState<number | null>(null);
  const [competitionNameFilter, setCompetitionNameFilter] = useState("");
  const [showDisciplineContact, setShowDisciplineContact] = useState(false);
  const canManageDisciplines = !editingCompetitionId || editingCompetitionStatus === "draft";
  const isTrainingForm = eventType === "training";
  const eventSnapshot = JSON.stringify({ eventType, eventDescription, name, date, location, shootingRangeId, rangeSearch, latitude, longitude, entryFee, organizerLogo, sponsors, sponsorLogo, useParticipantLimit, participantLimit, useRegistrationDeadline, registrationDeadline, useMinParticipants, minParticipants, pzssLicenseCalendar, requiresLicensedJudge, clubDiscountEnabled, clubDiscountScope, clubDiscountAmount, clubDiscountClubs, clubDiscountIds });
  useEffect(() => {
    if (showCreateForm && !savedForm.current) {
      savedForm.current = {
        event: eventSnapshot,
        disciplines: new Map(disciplines.flatMap((discipline, index) => discipline.id ? [[discipline.id, disciplineSnapshot(discipline, index)] as const] : [])),
      };
    }
  }, [showCreateForm, eventSnapshot, disciplines]);
  const normalizedRangeSearch = normalizeRangeSearch(rangeSearch);
  const matchingRanges = normalizedRangeSearch.length >= 2
    ? ranges.filter((range) => normalizeRangeSearch(`${range.name} ${range.address || ""}`).includes(normalizedRangeSearch)).slice(0, 10)
    : [];
  const selectedRange = ranges.find((range) => range.id === shootingRangeId);

  function selectRange(range: ShootingRange) {
    setShootingRangeId(range.id);
    setLocation(range.name);
    setRangeSearch(range.name);
    setLatitude(range.latitude);
    setLongitude(range.longitude);
    setRangeSuggestionsOpen(false);
    setActiveRangeIndex(0);
  }
  const eventLabels = {
    name: isTrainingForm ? "szkolenia" : "zawodów",
    titleCreate: isTrainingForm ? "Utwórz nowe szkolenie" : "Utwórz nowe zawody",
    titleEdit: isTrainingForm ? "Edytuj szkolenie" : "Edytuj zawody",
    submitCreate: isTrainingForm ? "Utwórz szkolenie" : "Utwórz zawody",
    namePlaceholder: isTrainingForm ? "Nazwa szkolenia *" : "Nazwa zawodów *",
    dateAria: isTrainingForm ? "Data szkolenia" : "Data zawodów",
    locationPlaceholder: isTrainingForm ? "Miejsce szkolenia *" : "Nazwa strzelnicy *",
    pricePlaceholder: isTrainingForm
      ? "Cena za szkolenie"
      : "Cena za całe zawody",
  };
  const authSnapshot = useSyncExternalStore(
    subscribeToAuthChange,
    getAuthSnapshot,
    () => ""
  );
  useEffect(() => {
    let cancelled = false;
    fetch(apiUrl("/pzss-clubs/catalog"), { cache: "no-store" })
      .then((response) => response.ok ? response.json() : [])
      .then((clubs) => { if (!cancelled) setCatalogClubs(clubs); })
      .catch(() => { if (!cancelled) setCatalogClubs([]); });
    return () => { cancelled = true; };
  }, []);
  const [, , rolesSnapshot, , accountType, pzssClubStatus] = authSnapshot.split("|");
  const isAdminUser = rolesSnapshot
    .split(",")
    .map((role) => role.trim())
    .includes("admin");
  const canMarkPzssLicenseCalendar = Boolean(adminClubId)
    || (isAdminUser && pzssLicenseCalendar)
    || (accountType === "pzss_club" && pzssClubStatus === "approved");
  const existingDisciplineCount = disciplines.filter((discipline) => discipline.id).length;
  const visibleCompetitions = useMemo(() => {
    const normalizedFilter = competitionNameFilter.trim().toLowerCase();

    return competitions
      .filter((competition) => Boolean(competition.is_test) === testMode)
      .filter((competition) =>
        activeTab === "history"
          ? competition.status === "completed"
          : competition.status !== "completed"
      )
      .filter((competition) =>
        competition.name.toLowerCase().includes(normalizedFilter)
      )
      .sort((firstCompetition, secondCompetition) => {
        const firstTime = parseCompetitionTime(firstCompetition.date);
        const secondTime = parseCompetitionTime(secondCompetition.date);
        const dateResult = firstTime - secondTime;

        if (dateResult !== 0) {
          return activeTab === "history" ? -dateResult : dateResult;
        }

        return firstCompetition.name.localeCompare(secondCompetition.name, "pl", {
          sensitivity: "base",
        });
      });
  }, [
    activeTab,
    competitionNameFilter,
    competitions,
    testMode,
  ]);

  function showPremiumPublicationLimitDialog(detail: string) {
    if (!detail.includes("Możesz mieć tylko jedne zawody opublikowane jednocześnie")) {
      return false;
    }

    setPremiumPublicationDialog(detail);
    return true;
  }

  const organizerApiUrl = useCallback((path: string) => {
    if (testMode) {
      if (path === "/my-competitions") path = "/test-events";
      else if (path === "/competitions" || path.startsWith("/competitions/")) path = path.replace("/competitions", "/test-events");
    }
    if (!adminClubId) {
      return apiUrl(path);
    }

    const url = new URL(apiUrl(path));
    url.searchParams.set("admin_club_id", adminClubId);

    return url.toString();
  }, [adminClubId, testMode]);

  useEffect(() => {
    if (!showCreateForm || isTrainingForm) return;
    let cancelled = false;
    getShootingRanges().then((items) => {
      if (!cancelled) {
        setRanges(items.sort((a, b) => a.name.localeCompare(b.name, "pl")));
        setRangesError("");
      }
    }).catch(() => {
      if (!cancelled) setRangesError("Nie udało się pobrać katalogu strzelnic. Zamknij i otwórz formularz, aby spróbować ponownie.");
    });
    return () => { cancelled = true; };
  }, [showCreateForm, isTrainingForm]);

  function resetForm() {
    savedForm.current = null;
    setEventType("competition");
    setEventDescription("");
    setName("");
    setDate("");
    setLocation("");
    setShootingRangeId(null);
    setRangeSearch("");
    setRangeSuggestionsOpen(false);
    setActiveRangeIndex(0);
    setLatitude(null);
    setLongitude(null);
    setLocatingMapPosition(false);
    setMapLocationMessage("");
    setEntryFee("");
    setOrganizerLogo("");
    setSponsors("");
    setSponsorLogo("");
    setUseParticipantLimit(false);
    setParticipantLimit("");
    setUseRegistrationDeadline(false);
    setRegistrationDeadline("");
    setUseMinParticipants(false);
    setMinParticipants("");
    setPzssLicenseCalendar(false);
    setRequiresLicensedJudge(null);
    setClubDiscountEnabled(false);
    setClubDiscountScope("competition");
    setClubDiscountAmount("");
    setClubDiscountClubs("");
    setClubDiscountIds([]);
    setDisciplines([]);
    setEventDetailsOpen(true);
    setDisciplineOpen([]);
    setSectionSaveStatus(null);
    setEditingCompetitionId(null);
    setEditingCompetitionStatus("");
    setDeletingDisciplineId(null);
    setShowDisciplineContact(false);
    setMessage("");
  }

  function handleLocateMapPosition() {
    if (!navigator.geolocation) {
      setMapLocationMessage("Lokalizacja nie jest dostępna w tej przeglądarce.");
      return;
    }

    setLocatingMapPosition(true);
    setMapLocationMessage("");

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLatitude(Number(position.coords.latitude.toFixed(6)));
        setLongitude(Number(position.coords.longitude.toFixed(6)));
        setMapLocationMessage("Ustawiono lokalizację z przeglądarki.");
        setLocatingMapPosition(false);
      },
      () => {
        setMapLocationMessage("Nie udało się pobrać lokalizacji.");
        setLocatingMapPosition(false);
      },
      {
        enableHighAccuracy: true,
        maximumAge: 60000,
        timeout: 10000,
      }
    );
  }

  function createBlankDiscipline(): Discipline {
    return {
      name: "",
      description: "",
      discipline_type: "",
      scoring_type: "points",
      shots_count: 0,
      trap_variant: "",
      trap_series_count: 0,
      ammo_type: "",
      ammo_price: "",
      clay_price: "",
      entry_fee: "",
      fixed_power_factor: "",
      fixed_division: "",
      one_hand_bonus_enabled: false,
      display_order: 0,
      stages: [],
    };
  }

  function handleAddDiscipline() {
    if (!canManageDisciplines) {
      setMessage("Dodawanie konkurencji jest dostępne tylko przed publikacją zawodów ❌");
      return;
    }

    setSectionSaveStatus(null);
    setDisciplines((currentDisciplines) => [
      ...currentDisciplines,
      createBlankDiscipline(),
    ]);
    setDisciplineOpen((current) => [...current, true]);
    focusInvalidField(`discipline-${disciplines.length}-name`);
  }

  function moveDiscipline(index: number, direction: -1 | 1) {
    if (!canManageDisciplines) {
      setMessage("Kolejność konkurencji można zmieniać tylko przed publikacją zawodów ❌");
      return;
    }

    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= disciplines.length) return;
    setSectionSaveStatus(null);
    setDisciplineOpen((current) => {
      const updated = [...current];
      [updated[index], updated[nextIndex]] = [updated[nextIndex], updated[index]];
      return updated;
    });
    setDisciplines((currentDisciplines) => {
      const nextIndex = index + direction;

      if (nextIndex < 0 || nextIndex >= currentDisciplines.length) {
        return currentDisciplines;
      }

      const updatedDisciplines = [...currentDisciplines];
      const [movedDiscipline] = updatedDisciplines.splice(index, 1);
      updatedDisciplines.splice(nextIndex, 0, movedDiscipline);

      return updatedDisciplines.map((discipline, displayIndex) => ({
        ...discipline,
        display_order: displayIndex,
      }));
    });
  }

  async function fetchOrganizerCompetitions() {
    try {
      const response = await authFetch(organizerApiUrl("/my-competitions"));

      const data = await response.json();

      if (!response.ok) {
        setMessage(data.detail || "Nie udało się pobrać zawodów ❌");
        return;
      }

      setCompetitions(data.filter((item: Competition) => Boolean(item.is_test) === testMode));
    } catch (error) {
      console.error(error);
    }
  }

  useEffect(() => {
    if (!modeReady) return;
    if (!isOrganizer()) {
      router.push("/");
      return;
    }

    let ignore = false;

    async function loadCompetitions() {
      try {
        const response = await authFetch(organizerApiUrl("/my-competitions"));
        const data = await response.json();

        if (ignore) {
          return;
        }

        if (!response.ok) {
          setMessage(data.detail || "Nie udało się pobrać zawodów ❌");
          return;
        }

        setCompetitions(data.filter((item: Competition) => Boolean(item.is_test) === testMode));
      } catch (error) {
        console.error(error);
      }
    }

    void loadCompetitions();

    return () => {
      ignore = true;
    };
  }, [modeReady, organizerApiUrl, router, testMode]);

  const fetchOrganizerCompetitionDetails = useCallback(async (competitionId: number) => {
    const response = await authFetch(apiUrl(testMode ? `/test-events/${competitionId}` : `/organizer/competitions/${competitionId}`));
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.detail || "Nie udało się pobrać szczegółów zawodów");
    }

    return data as Competition;
  }, [testMode]);

  function populateCompetitionEditForm(competitionDetails: Competition) {
    savedForm.current = null;
    const canEditDisciplines = competitionDetails.status === "draft";

    setEditingCompetitionId(competitionDetails.id);
    setEventType(competitionDetails.event_type === "training" ? "training" : "competition");
    setEventDescription(competitionDetails.description || "");
    setName(competitionDetails.name);
    setDate(competitionDetails.date);
    setLocation(competitionDetails.location);
    setShootingRangeId(competitionDetails.shooting_range_id ?? null);
    setRangeSearch(competitionDetails.location);
    setRangeSuggestionsOpen(false);
    setActiveRangeIndex(0);
    setLatitude(competitionDetails.latitude ?? null);
    setLongitude(competitionDetails.longitude ?? null);
    setEntryFee(competitionDetails.entry_fee || "");
    setOrganizerLogo(competitionDetails.organizer_logo || "");
    setSponsors(competitionDetails.sponsors || "");
    setSponsorLogo(competitionDetails.sponsor_logo || "");
    setUseParticipantLimit(Boolean(competitionDetails.participant_limit));
    setUseRegistrationDeadline(Boolean(competitionDetails.registration_deadline));
    setRegistrationDeadline(datetimeLocalValue(competitionDetails.registration_deadline));
    setUseMinParticipants(Boolean(
      competitionDetails.registration_deadline && competitionDetails.min_participants
    ));
    setMinParticipants(
      competitionDetails.registration_deadline && competitionDetails.min_participants
        ? String(competitionDetails.min_participants)
        : ""
    );
    setPzssLicenseCalendar(Boolean(competitionDetails.pzss_license_calendar));
    setRequiresLicensedJudge(Boolean(competitionDetails.requires_licensed_judge));
    setClubDiscountEnabled(Boolean(competitionDetails.club_discount_enabled));
    setClubDiscountScope(
      competitionDetails.club_discount_scope === "discipline"
        ? "discipline"
        : "competition"
    );
    setClubDiscountAmount(competitionDetails.club_discount_amount || "");
    setClubDiscountClubs(competitionDetails.club_discount_clubs || "");
    setClubDiscountIds(competitionDetails.club_discount_catalog_ids || []);
    setParticipantLimit(
      competitionDetails.participant_limit
        ? String(competitionDetails.participant_limit)
        : ""
    );
    setEditingCompetitionStatus(competitionDetails.status);
    setEventDetailsOpen(competitionDetails.event_type === "training");
    setDisciplineOpen((competitionDetails.disciplines || []).map(() => false));
    setDisciplines(
      canEditDisciplines
        ? (competitionDetails.disciplines || [])
          .slice()
          .sort((firstDiscipline, secondDiscipline) =>
            (firstDiscipline.display_order ?? firstDiscipline.id ?? 0)
            - (secondDiscipline.display_order ?? secondDiscipline.id ?? 0)
          )
          .map((discipline, disciplineIndex) => ({
            id: discipline.id,
            name: discipline.name,
            description: discipline.description || "",
            discipline_type: discipline.discipline_type || "",
            scoring_type: discipline.scoring_type || "points",
            shots_count: discipline.shots_count || 0,
            trap_variant: discipline.clay_variant || discipline.trap_variant || "",
            trap_series_count: discipline.clay_series_count || discipline.trap_series_count || 0,
            ammo_type: discipline.ammo_type || "",
            ammo_price: discipline.ammo_price || "",
            clay_price: discipline.clay_price || "",
            entry_fee: discipline.entry_fee || "",
            fixed_power_factor: discipline.fixed_power_factor || "",
            fixed_division: discipline.fixed_division || "",
            one_hand_bonus_enabled: Boolean(discipline.one_hand_bonus_enabled),
            display_order: discipline.display_order ?? disciplineIndex,
            stages: (discipline.stages || []).map((stage, stageIndex) => createBlankStage(stage.stage_number || stageIndex + 1, stage)),
          }))
        : []
    );
    setMessage("");
    setShowCreateForm(true);
  }

  async function handleDownloadResultsPdf(competition: Competition) {
    try {
      setMessage("");
      setResultsPdfDownloadingId(competition.id);

      const response = await authFetch(apiUrl(`${competition.is_test ? "/test-events" : "/organizer/competitions"}/${competition.id}/results.pdf`));

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setMessage(data?.detail || "Nie udało się wygenerować PDF wyników ❌");
        return;
      }

      const blob = await response.blob();
      const fileUrl = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      const safeName = competition.name
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || `zawody-${competition.id}`;

      link.href = fileUrl;
      link.download = `komunikat-wynikow-${competition.id}-${safeName}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(fileUrl);
      setMessage("PDF z wynikami wygenerowany ✅");
    } catch (error) {
      console.error(error);
      setMessage("Błąd połączenia z serwerem ❌");
    } finally {
      setResultsPdfDownloadingId(null);
    }
  }

  async function handleDownloadResultsExcel(competition: Competition) {
    try {
      setMessage("");
      setResultsExcelDownloadingId(competition.id);

      const response = await authFetch(apiUrl(`${competition.is_test ? "/test-events" : "/organizer/competitions"}/${competition.id}/results.xlsx`));

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setMessage(data?.detail || "Nie udało się wygenerować pliku Excel ❌");
        return;
      }

      const blob = await response.blob();
      const fileUrl = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      const safeName = competition.name
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || `zawody-${competition.id}`;

      link.href = fileUrl;
      link.download = `wyniki-${competition.id}-${safeName}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(fileUrl);
      setMessage("Plik Excel z wynikami wygenerowany ✅");
    } catch (error) {
      console.error(error);
      setMessage("Błąd połączenia z serwerem ❌");
    } finally {
      setResultsExcelDownloadingId(null);
    }
  }

  async function handleDownloadPzssCommuniquesPdf(competition: Competition, officials?: PzssOfficials) {
    try {
      setMessage("");
      setPzssPdfDownloadingId(competition.id);

      const response = await authFetch(apiUrl(`${competition.is_test ? "/test-events" : "/organizer/competitions"}/${competition.id}/pzss-communiques.pdf`), {
        method: officials ? "POST" : "GET",
        ...(officials ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(officials) } : {}),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        if (competition.is_test && !officials && response.status === 409) {
          setPzssDialogCompetition(competition);
        }
        setMessage(data?.detail || "Nie udało się wygenerować komunikatów dla PZSS ❌");
        return;
      }

      setCompetitions((current) => current.map((item) => item.id === competition.id && Boolean(item.is_test) === Boolean(competition.is_test) ? { ...item, has_pzss_communique: true } : item));
      const blob = await response.blob();
      const fileUrl = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      const safeName = competition.name
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || `zawody-${competition.id}`;

      link.href = fileUrl;
      link.download = `komunikaty-dla-pzss-${competition.id}-${safeName}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(fileUrl);
      setPzssDialogCompetition(null);
      setMessage(officials ? "Komunikaty dla PZSS wygenerowane ✅" : "Komunikaty dla PZSS pobrane ✅");
    } catch (error) {
      console.error(error);
      setMessage("Błąd połączenia z serwerem ❌");
    } finally {
      setPzssPdfDownloadingId(null);
    }
  }

  async function handleCopyCompetition() {
    if (!copyDialogCompetition) {
      return;
    }

    try {
      setMessage("");
      setCopyingCompetitionId(copyDialogCompetition.id);

      const response = await authFetch(
        organizerApiUrl(`/organizer/competitions/${copyDialogCompetition.id}/copy`),
        {
          method: "POST",
        }
      );
      const data = await response.json();

      if (!response.ok) {
        setMessage(data.detail || "Nie udało się skopiować zawodów ❌");
        return;
      }

      setCopyDialogCompetition(null);
      setActiveTab("current");
      setMessage("Zawody skopiowane jako szkic ✅");
      fetchOrganizerCompetitions();
    } catch (error) {
      console.error(error);
      setMessage("Błąd połączenia z serwerem ❌");
    } finally {
      setCopyingCompetitionId(null);
    }
  }

  async function handleDeleteCompetition(
    competitionId: number
  ) {
    const confirmed = window.confirm(
      "Czy na pewno chcesz usunąć zawody?"
    );

    if (!confirmed) {
      return;
    }

    try {
      const response = await authFetch(
        organizerApiUrl(`/competitions/${competitionId}`),
        {
          method: "DELETE",
        }
      );

      const data = await response.json();

      if (!response.ok) {
        setMessage(data.detail || "Nie udało się usunąć zawodów ❌");
        return;
      }

      setMessage("Zawody usunięte ✅");
      fetchOrganizerCompetitions();
    } catch (error) {
      console.error(error);
      setMessage("Błąd połączenia z serwerem ❌");
    }
  }

  async function handlePublishCompetition(competitionId: number) {
    try {
      const response = await authFetch(
        organizerApiUrl(`/competitions/${competitionId}/publish`),
        {
          method: "PUT",
        }
      );

      const data = await response.json();

      if (!response.ok) {
        const detail = data.detail || "Nie udało się opublikować zawodów ❌";

        if (showPremiumPublicationLimitDialog(detail)) {
          setMessage("");
          return;
        }

        setMessage(detail);
        return;
      }

      setMessage("Zawody opublikowane ✅");
      fetchOrganizerCompetitions();
    } catch (error) {
      console.error(error);
      setMessage("Błąd połączenia z serwerem ❌");
    }
  }

  async function handleUnpublishCompetition(competitionId: number) {
    const confirmed = window.confirm(
      "Czy na pewno chcesz cofnąć publikację zawodów?"
    );

    if (!confirmed) {
      return;
    }

    try {
      const response = await authFetch(
        organizerApiUrl(`/competitions/${competitionId}/unpublish`),
        {
          method: "PUT",
        }
      );

      const data = await response.json();

      if (!response.ok) {
        setMessage(data.detail || "Nie udało się cofnąć publikacji ❌");
        return;
      }

      setMessage("Publikacja cofnięta ✅");
      fetchOrganizerCompetitions();
    } catch (error) {
      console.error(error);
      setMessage("Błąd połączenia z serwerem ❌");
    }
  }

  async function handleStartCompetition(competition: Competition) {
    if ((competition.missing_judge_disciplines?.length || 0) > 0) {
      setMessage(
        `Nie można rozpocząć zawodów: brak przypisanego sędziego dla konkurencji: ${competition.missing_judge_disciplines?.join(", ")}. Przypisz sędziego w szczegółach zawodów. ❌`
      );
      return;
    }

    const confirmed = window.confirm(
      testMode ? "Czy na pewno chcesz rozpocząć zawody testowe?" : "Czy na pewno chcesz rozpocząć zawody? Po rozpoczęciu edycja i usunięcie będą zablokowane dla organizatora."
    );

    if (!confirmed) {
      return;
    }

    try {
      const response = await authFetch(
        organizerApiUrl(`/competitions/${competition.id}/start`),
        {
          method: "PUT",
        }
      );

      const data = await response.json();

      if (!response.ok) {
        setMessage(data.detail || "Nie udało się rozpocząć zawodów ❌");
        return;
      }

      setMessage("Zawody rozpoczęte ✅");
      fetchOrganizerCompetitions();
    } catch (error) {
      console.error(error);
      setMessage("Błąd połączenia z serwerem ❌");
    }
  }

  function openCancelCompetitionDialog(competition: Competition) {
    setCancelDialogCompetition(competition);
    setNotifyCancelledParticipants(false);
    setCancellationReason("");
    setMessage("");
  }

  async function handleCancelCompetition() {
    if (!cancelDialogCompetition) {
      return;
    }

    try {
      setCancellingCompetitionId(cancelDialogCompetition.id);

      const response = await authFetch(
        organizerApiUrl(`/competitions/${cancelDialogCompetition.id}/cancel`),
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            notify_participants: notifyCancelledParticipants,
            cancellation_reason: cancellationReason,
          }),
        }
      );
      const data = await response.json();

      if (!response.ok) {
        setMessage(data.detail || "Nie udało się odwołać zawodów ❌");
        return;
      }

      const eventName = cancelDialogCompetition.event_type === "training" ? "Szkolenie" : "Zawody";
      const emailInfo = notifyCancelledParticipants
        ? ` Wysłano e-maili: ${data.notified_participants_count || 0}.`
        : "";
      setMessage(`${eventName} odwołane ✅${emailInfo}`);
      setCancelDialogCompetition(null);
      setNotifyCancelledParticipants(false);
      setCancellationReason("");
      fetchOrganizerCompetitions();
    } catch (error) {
      console.error(error);
      setMessage("Błąd połączenia z serwerem ❌");
    } finally {
      setCancellingCompetitionId(null);
    }
  }

  async function handleFinishCompetition(competition: Competition) {
    try {
      const isTraining = competition.event_type === "training";
      let confirmation = "Czy na pewno chcesz zakończyć szkolenie?";
      if (!isTraining) {
        const checkResponse = await authFetch(organizerApiUrl(`/competitions/${competition.id}/finish-check`));
        const checkData = await checkResponse.json();
        if (!checkResponse.ok) {
          setMessage(checkData.detail || "Nie udało się sprawdzić ocen zawodników ❌");
          return;
        }
        const count = checkData.unjudged_count;
        confirmation = count === 0
          ? "Wszyscy zawodnicy zostali ocenieni. Czy na pewno chcesz zakończyć te zawody?"
          : `Liczba zawodników bez kompletu ocen: ${count}. Czy na pewno chcesz zakończyć te zawody?`;
      }
      if (!window.confirm(confirmation)) return;

      const response = await authFetch(
        organizerApiUrl(`/competitions/${competition.id}/finish`),
        { method: "PUT" }
      );
      const data = await response.json();
      if (!response.ok) {
        setMessage(data.detail || "Nie udało się zakończyć wydarzenia ❌");
        return;
      }

      setMessage(isTraining
        ? "Szkolenie zostało poprawnie zakończone i przeniesione do zakładki Historyczne ✅"
        : "Zawody zostały poprawnie zakończone i przeniesione do zakładki Historyczne ✅");
      fetchOrganizerCompetitions();
    } catch (error) {
      console.error(error);
      setMessage("Błąd połączenia z serwerem ❌");
    }
  }

  function handleTogglePublication(competition: Competition) {
    if (competition.status === "started" || competition.status === "completed") {
      setMessage("Rozpoczętych lub zakończonych zawodów nie można cofnąć do szkicu ❌");
      return;
    }

    if (competition.status === "published") {
      if (hasShooterEntries(competition)) {
        setMessage("Nie można cofnąć publikacji zawodów, do których zapisał się zawodnik ❌");
        return;
      }

      handleUnpublishCompetition(competition.id);
      return;
    }

    if (competition.event_type !== "training" && (competition.disciplines_count || 0) <= 0) {
      setMessage("Nie dodano żadnej konkurencji.");
      return;
    }

    handlePublishCompetition(competition.id);
  }

  async function handleEditCompetition(
    competition: Competition
  ) {
    if (competition.status !== "draft" && !isAdminUser) {
      setMessage("Opublikowanych, rozpoczętych lub zakończonych zawodów nie można edytować ❌");
      return;
    }

    try {
      setMessage("Ładuję szczegóły zawodów...");
      const competitionDetails = await fetchOrganizerCompetitionDetails(competition.id);
      if (modeRef.current !== testMode) return;

      if (competitionDetails.status !== "draft" && !isAdminUser) {
        setMessage("Opublikowanych, rozpoczętych lub zakończonych zawodów nie można edytować ❌");
        return;
      }

      populateCompetitionEditForm(competitionDetails);
    } catch (error) {
      console.error(error);
      setMessage(error instanceof Error ? `${error.message} ❌` : "Nie udało się pobrać szczegółów zawodów ❌");
    }
  }

  useEffect(() => {
    if (!modeReady || testMode || !adminEditCompetitionId || !isAdminUser || editingCompetitionId === adminEditCompetitionId) {
      return;
    }

    let ignore = false;

    async function openAdminCompetitionEdit() {
      try {
        setMessage("Ładuję szczegóły zawodów...");
        const competitionDetails = await fetchOrganizerCompetitionDetails(adminEditCompetitionId as number);

        if (ignore) {
          return;
        }

        populateCompetitionEditForm(competitionDetails);
      } catch (error) {
        console.error(error);

        if (!ignore) {
          setMessage(error instanceof Error ? `${error.message} ❌` : "Nie udało się pobrać szczegółów zawodów ❌");
        }
      }
    }

    void openAdminCompetitionEdit();

    return () => {
      ignore = true;
    };
  }, [adminEditCompetitionId, editingCompetitionId, fetchOrganizerCompetitionDetails, isAdminUser, modeReady, testMode]);

  function handleToggleForm(nextEventType: EventType = "competition") {
    if (showCreateForm) {
      if (hasUnsavedOrganizerChanges(savedForm.current, eventSnapshot, isTrainingForm ? [] : disciplines) && !window.confirm("Formularz zawiera niezapisane zmiany. Zostaną utracone po zamknięciu. Czy na pewno zamknąć formularz?")) return;
      resetForm();
      setShowCreateForm(false);
      return;
    }

    resetForm();
    setEventType(nextEventType);
    setShowCreateForm(true);
  }

  function handleLogoChange(
    file: File | undefined,
    setLogo: (value: string) => void
  ) {
    if (!file) {
      return;
    }

    if (!["image/jpeg", "image/png", "image/gif", "image/webp"].includes(file.type) || file.size > 6 * 1024 * 1024) {
      setMessage("Logo musi być obrazem JPEG, PNG, GIF lub WebP o rozmiarze do 6 MiB ❌");
      return;
    }

    const reader = new FileReader();

    reader.onload = () => {
      setLogo(String(reader.result || ""));
    };

    reader.readAsDataURL(file);
  }

  async function handleDeleteDiscipline(
    discipline: Discipline,
    index: number
  ) {
    setSectionSaveStatus(null);
    if (!canManageDisciplines) {
      setMessage("Konkurencje można usuwać tylko przed publikacją zawodów ❌");
      return;
    }

    if (!discipline.id) {
      shiftSavedDisciplinePositions(index);
      setDisciplineOpen((current) => current.filter((_item, itemIndex) => itemIndex !== index));
      setDisciplines((currentDisciplines) =>
        currentDisciplines.filter((_item, itemIndex) => itemIndex !== index)
      );
      return;
    }

    if (!editingCompetitionId) {
      return;
    }

    const confirmed = window.confirm(
      `Czy na pewno usunąć konkurencję "${discipline.name || `Konkurencja ${index + 1}`}"?`
    );

    if (!confirmed) {
      return;
    }

    try {
      setDeletingDisciplineId(discipline.id);
      setMessage("");

      const response = await authFetch(
        organizerApiUrl(`/competitions/${editingCompetitionId}/disciplines/${discipline.id}`),
        {
          method: "DELETE",
        }
      );
      const data = await response.json();

      if (!response.ok) {
        setMessage(data.detail || "Nie udało się usunąć konkurencji ❌");
        return;
      }

      savedForm.current?.disciplines.delete(discipline.id);
      shiftSavedDisciplinePositions(index);
      setDisciplines((currentDisciplines) =>
        currentDisciplines.filter((item) => item.id !== discipline.id)
      );
      setDisciplineOpen((current) => current.filter((_item, itemIndex) => itemIndex !== index));
      setMessage("Konkurencja usunięta ✅");
      fetchOrganizerCompetitions();
    } catch (error) {
      console.error(error);
      setMessage("Błąd połączenia z serwerem ❌");
    } finally {
      setDeletingDisciplineId(null);
    }
  }

  function shiftSavedDisciplinePositions(removedIndex: number) {
    savedForm.current?.disciplines.forEach((snapshot, id, saved) => {
      const fields = JSON.parse(snapshot) as { position: number };
      if (fields.position > removedIndex) {
        fields.position -= 1;
        saved.set(id, JSON.stringify(fields));
      }
    });
  }

  function updateStageField<Field extends keyof DynamicStage>(
    disciplineIndex: number,
    stageIndex: number,
    field: Field,
    value: DynamicStage[Field]
  ) {
    setDisciplines((currentDisciplines) =>
      currentDisciplines.map((discipline, currentDisciplineIndex) => {
        if (currentDisciplineIndex !== disciplineIndex) {
          return discipline;
        }

        return {
          ...discipline,
          stages: discipline.stages.map((stage, currentStageIndex) => {
            if (currentStageIndex !== stageIndex) {
              return stage;
            }

            const nextStage = { ...stage, [field]: value };

            if (scoredPaperTargetStageFields.has(field)) {
              const shotsPerTarget = stagePaperShotsPerTarget(stage) || 2;

              return {
                ...nextStage,
                paper_required_hits: stagePaperTargets(nextStage) * shotsPerTarget,
              };
            }

            return nextStage;
          }),
        };
      })
    );
  }

  function updateStageCount(disciplineIndex: number, value: string) {
    const nextCount = Math.max(Number(value || 0), 0);

    setDisciplines((currentDisciplines) =>
      currentDisciplines.map((discipline, currentDisciplineIndex) => {
        if (currentDisciplineIndex !== disciplineIndex) {
          return discipline;
        }

        if (nextCount < discipline.stages.length) {
          const confirmed = window.confirm(
            "Zmniejszenie liczby Stage usunie końcowe tory z formularza. Kontynuować?"
          );

          if (!confirmed) {
            return discipline;
          }
        }

        const stages = discipline.stages.slice(0, nextCount);

        while (stages.length < nextCount) {
          stages.push(createBlankStage(stages.length + 1, stages[stages.length - 1]));
        }

        return {
          ...discipline,
          stages: stages.map((stage, stageIndex) => ({
            ...stage,
            stage_number: stageIndex + 1,
            name: stage.name || `Stage ${stageIndex + 1}`,
          })),
        };
      })
    );
  }

  function copyPreviousStage(disciplineIndex: number, stageIndex: number) {
    if (stageIndex <= 0) {
      return;
    }

    setDisciplines((currentDisciplines) =>
      currentDisciplines.map((discipline, currentDisciplineIndex) => {
        if (currentDisciplineIndex !== disciplineIndex) {
          return discipline;
        }

        return {
          ...discipline,
          stages: discipline.stages.map((stage, currentStageIndex) =>
            currentStageIndex === stageIndex
              ? createBlankStage(stageIndex + 1, discipline.stages[stageIndex - 1])
              : stage
          ),
        };
      })
    );
  }

  function duplicateStage(disciplineIndex: number, stageIndex: number) {
    setDisciplines((currentDisciplines) =>
      currentDisciplines.map((discipline, currentDisciplineIndex) => {
        if (currentDisciplineIndex !== disciplineIndex) {
          return discipline;
        }

        const stages = [...discipline.stages];
        stages.splice(stageIndex + 1, 0, createBlankStage(stageIndex + 2, discipline.stages[stageIndex]));

        return {
          ...discipline,
          stages: stages.map((stage, currentStageIndex) => ({
            ...stage,
            id: currentStageIndex === stageIndex + 1 ? undefined : stage.id,
            stage_number: currentStageIndex + 1,
            name: currentStageIndex === stageIndex + 1
              ? `${stage.name} kopia`
              : stage.name,
          })),
        };
      })
    );
  }

  function removeStage(disciplineIndex: number, stageIndex: number) {
    const confirmed = window.confirm("Usunąć ten Stage z konfiguracji?");

    if (!confirmed) {
      return;
    }

    setDisciplines((currentDisciplines) =>
      currentDisciplines.map((discipline, currentDisciplineIndex) => {
        if (currentDisciplineIndex !== disciplineIndex) {
          return discipline;
        }

        return {
          ...discipline,
          stages: discipline.stages
            .filter((_stage, currentStageIndex) => currentStageIndex !== stageIndex)
            .map((stage, currentStageIndex) => ({
              ...stage,
              stage_number: currentStageIndex + 1,
            })),
        };
      })
    );
  }

  function getFirstInvalidFieldId(scope: "all" | "event" | number = "all") {
    if (scope === "all" || scope === "event") {
    if (!hasText(name)) {
      return "competition-name";
    }

    if (!hasText(date)) {
      return "competition-date";
    }

    if ((!isTrainingForm && !editingCompetitionId && !shootingRangeId) || !hasText(location)) {
      return "competition-location";
    }

    if (isTrainingForm && !hasText(eventDescription)) {
      return "competition-description";
    }

    if (!isTrainingForm && !canMarkPzssLicenseCalendar && requiresLicensedJudge === null) {
      return "competition-requires-licensed-judge-yes";
    }

    if (useParticipantLimit && !isPositiveNumber(participantLimit)) {
      return "competition-participant-limit";
    }

    if (!isTrainingForm && useRegistrationDeadline && !isFutureDateTimeLocal(registrationDeadline)) {
      return "competition-registration-deadline";
    }

    if (!isTrainingForm && useMinParticipants && !isPositiveNumber(minParticipants)) {
      return "competition-min-participants";
    }

    if (hasText(entryFee) && !isNonNegativeNumber(entryFee)) {
      return "competition-entry-fee";
    }

    if (!isTrainingForm && clubDiscountEnabled && !isPositiveNumber(clubDiscountAmount)) {
      return "competition-club-discount-amount";
    }

    if (!isTrainingForm && clubDiscountEnabled && (catalogClubs.length ? !clubDiscountIds.length : !hasText(clubDiscountClubs))) {
      return "competition-club-discount-clubs";
    }

    }
    if (isTrainingForm || scope === "event") {
      return "";
    }

    for (let index = 0; index < disciplines.length; index += 1) {
      if (typeof scope === "number" && scope !== index) continue;
      const discipline = disciplines[index];
      const clayDiscipline = isClayDiscipline(discipline);
      const dynamicStageDiscipline = isDynamicStageDiscipline(discipline);
      const practicalShotgunDiscipline = isPracticalShotgunDiscipline(discipline);

      if (!hasText(discipline.name)) {
        return `discipline-${index}-name`;
      }

      if (!hasText(discipline.discipline_type)) {
        return `discipline-${index}-type`;
      }

      if (clayDiscipline && !hasText(discipline.trap_variant)) {
        return `discipline-${index}-variant`;
      }

      if (
        clayDiscipline
        && discipline.trap_variant === "manual"
        && !isPositiveNumber(discipline.trap_series_count)
      ) {
        return `discipline-${index}-series`;
      }

      if (!hasText(discipline.ammo_type)) {
        return `discipline-${index}-ammo-type`;
      }

      if (!isNonNegativeNumber(discipline.ammo_price)) {
        return `discipline-${index}-ammo-price`;
      }

      if (clayDiscipline && !isNonNegativeNumber(discipline.clay_price)) {
        return `discipline-${index}-clay-price`;
      }

      if (dynamicStageDiscipline && discipline.stages.length <= 0) {
        return `discipline-${index}-stage-count`;
      }

      for (let stageIndex = 0; stageIndex < discipline.stages.length; stageIndex += 1) {
        const stage = discipline.stages[stageIndex];

        if (!hasText(stage.name)) {
          return `discipline-${index}-stage-${stageIndex}-name`;
        }

        if (!stageHasScoredTarget(stage)) {
          return `discipline-${index}-stage-${stageIndex}-paper-targets`;
        }

        if (stagePaperTargets(stage) > 0 && stageRequiredPaperHits(stage) <= 0) {
          return `discipline-${index}-stage-${stageIndex}-paper-required-hits`;
        }
      }

      if (!dynamicStageDiscipline && practicalShotgunDiscipline && !isPositiveNumber(discipline.shots_count)) {
        return `discipline-${index}-targets`;
      }

      if (
        !dynamicStageDiscipline
        && practicalShotgunDiscipline
        && !isNonNegativeWholeNumber(discipline.trap_series_count)
      ) {
        return `discipline-${index}-time-limit`;
      }

      if (!hasText(entryFee) && !isNonNegativeNumber(discipline.entry_fee)) {
        return `discipline-${index}-entry-fee`;
      }

      if (!clayDiscipline && !dynamicStageDiscipline && !practicalShotgunDiscipline && !isPositiveNumber(discipline.shots_count)) {
        return `discipline-${index}-shots`;
      }
    }

    return "";
  }

  function focusInvalidField(fieldId: string) {
    const disciplineIndex = /^discipline-(\d+)-/.exec(fieldId);
    if (disciplineIndex) {
      setDisciplineOpen((current) => current.map((open, index) => index === Number(disciplineIndex[1]) ? true : open));
    } else {
      setEventDetailsOpen(true);
    }
    window.requestAnimationFrame(() => {
      const field = document.getElementById(fieldId);

      if (!field) {
        return;
      }

      field.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });

      window.setTimeout(() => {
        field.focus({ preventScroll: true });
      }, 350);
    });
  }

  async function finishSection(scope: "event" | number) {
    if (!await handleSaveCompetition(scope, true)) return;
    if (scope === "event") setEventDetailsOpen(false);
    else setDisciplineOpen((current) => current.map((open, index) => index === scope ? false : open));
    window.alert(scope === "event" ? "Dane zawodów zostały zapisane." : "Konkurencja została zapisana w zawodach.");
  }

  async function handleSaveCompetition(scope: "all" | "event" | number = "all", announceFailure = false) {
    setMessage("");
    setSectionSaveStatus(null);

    const firstInvalidFieldId = getFirstInvalidFieldId("event") || (typeof scope === "number" ? getFirstInvalidFieldId(scope) : scope === "all" ? getFirstInvalidFieldId() : "");

    if (firstInvalidFieldId) {
      setMessage("Uzupełnij pole podświetlone na czerwono ❌");
      if (scope !== "all") setSectionSaveStatus({ scope, text: "Uzupełnij wymagane pola przed zapisem." });
      focusInvalidField(firstInvalidFieldId);
      if (announceFailure) window.alert("Nie zapisano sekcji. Uzupełnij wymagane pola i spróbuj ponownie.");
      return false;
    }

    try {
      setLoading(true);

      const endpoint = editingCompetitionId
        ? organizerApiUrl(`/competitions/${editingCompetitionId}`)
        : organizerApiUrl("/competitions");

      const method = editingCompetitionId
        ? "PUT"
        : "POST";

      const response = await authFetch(
        endpoint,
        {
          method,

          headers: {
            "Content-Type": "application/json",
          },

          body: JSON.stringify({
            name,
            event_type: eventType,
            description: isTrainingForm ? eventDescription : "",
            date,
            location,
            shooting_range_id: isTrainingForm ? null : shootingRangeId,
            latitude,
            longitude,
            entry_fee: entryFee,
            organizer_logo: isTrainingForm ? "" : organizerLogo,
            sponsors: isTrainingForm ? "" : sponsors,
            sponsor_logo: isTrainingForm ? "" : sponsorLogo,
            participant_limit: useParticipantLimit
              ? Number(participantLimit)
              : null,
            registration_deadline: !isTrainingForm && useRegistrationDeadline
              ? registrationDeadline
              : null,
            min_participants: !isTrainingForm && useMinParticipants
              ? Number(minParticipants)
              : null,
            pzss_license_calendar: !isTrainingForm && canMarkPzssLicenseCalendar && pzssLicenseCalendar,
            requires_licensed_judge: isTrainingForm
              ? false
              : canMarkPzssLicenseCalendar
              ? true
              : requiresLicensedJudge,
            club_discount_enabled: !isTrainingForm && clubDiscountEnabled,
            club_discount_scope: clubDiscountScope,
            club_discount_catalog_ids: !isTrainingForm && clubDiscountEnabled ? clubDiscountIds : [],
            club_discount_amount: !isTrainingForm && clubDiscountEnabled
              ? clubDiscountAmount
              : "",
            club_discount_clubs: !isTrainingForm && clubDiscountEnabled
              ? clubDiscountClubs
              : "",
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) {
        setMessage(data.detail || "Błąd ❌");
        if (scope !== "all") setSectionSaveStatus({ scope, text: data.detail || "Nie udało się zapisać danych." });
        if (announceFailure) window.alert(`Nie udało się zapisać danych zawodów: ${data.detail || "spróbuj ponownie."}`);
        return false;
      }

      const competitionId = data.competition_id ?? editingCompetitionId;
      if (!competitionId) throw new Error("Brak identyfikatora zapisanych zawodów");
      if (!editingCompetitionId) {
        setEditingCompetitionId(competitionId);
        setEditingCompetitionStatus("draft");
      }
      if (savedForm.current) savedForm.current.event = eventSnapshot;

      if (scope !== "event" && !isTrainingForm && canManageDisciplines && disciplines.length > 0) {
        for (const [disciplineIndex, discipline] of disciplines.entries()) {
          if (typeof scope === "number" && scope !== disciplineIndex) continue;
          const disciplineEndpoint = discipline.id
            ? organizerApiUrl(`/competitions/${competitionId}/disciplines/${discipline.id}`)
            : organizerApiUrl(`/competitions/${competitionId}/disciplines`);
          const disciplineMethod = discipline.id
            ? "PUT"
            : "POST";
          const trapDiscipline = isClayDiscipline(discipline);
          const dynamicStageDiscipline = isDynamicStageDiscipline(discipline);
          const practicalShotgunDiscipline = isPracticalShotgunDiscipline(discipline);
          const trapShotsCount = getTrapShotsCount(discipline);
          const dynamicShotsCount = dynamicStageDiscipline
            ? discipline.stages.reduce((sum, stage) => sum + (stage.min_rounds || stageComputedMinRounds(stage)), 0)
            : 0;

          const disciplineResponse = await authFetch(
            disciplineEndpoint,
            {
              method: disciplineMethod,

              headers: {
                "Content-Type": "application/json",
              },

              body: JSON.stringify({
                name: discipline.name,
                description: discipline.description,
                discipline_type: discipline.discipline_type,
                scoring_type: discipline.scoring_type,
                shots_count: trapDiscipline
                  ? trapShotsCount
                  : dynamicStageDiscipline
                  ? dynamicShotsCount
                  : discipline.shots_count,
                trap_variant: trapDiscipline
                  && discipline.discipline_type === "trap"
                  ? discipline.trap_variant
                  : "",
                trap_series_count: practicalShotgunDiscipline
                  && !dynamicStageDiscipline
                  ? Math.max(Number(discipline.trap_series_count || 0), 0)
                  : trapDiscipline
                  && discipline.discipline_type === "trap"
                  ? getTrapSeriesCount(discipline)
                  : 0,
                clay_variant: trapDiscipline ? discipline.trap_variant : "",
                clay_series_count: trapDiscipline ? getTrapSeriesCount(discipline) : 0,
                ammo_type: discipline.ammo_type,
                ammo_price: discipline.ammo_price,
                clay_price: trapDiscipline
                  ? discipline.clay_price
                  : "",
                entry_fee: entryFee
                  ? ""
                  : discipline.entry_fee,
                fixed_power_factor: dynamicStageDiscipline
                  ? discipline.fixed_power_factor
                  : "",
                fixed_division: dynamicStageDiscipline
                  ? discipline.fixed_division
                  : "",
                one_hand_bonus_enabled: (
                  !trapDiscipline
                  && !dynamicStageDiscipline
                  && !practicalShotgunDiscipline
                  && discipline.one_hand_bonus_enabled
                ),
                display_order: disciplineIndex,
                stages: dynamicStageDiscipline
                  ? discipline.stages.map((stage, stageIndex) => ({
                      ...stage,
                      stage_number: stageIndex + 1,
                      min_rounds: stage.min_rounds || stageComputedMinRounds(stage),
                      paper_required_hits: stageRequiredPaperHits(stage),
                      custom_penalties: stage.custom_penalties.filter((penalty) =>
                        hasText(penalty.name)
                      ),
                    }))
                  : [],
              }),
            }
          );

          if (!disciplineResponse.ok) {
            const disciplineData = await disciplineResponse.json().catch(() => null);
            if (scope !== "all") setSectionSaveStatus({ scope, text: disciplineData?.detail || "Nie udało się zapisać konkurencji." });
            setMessage(
              disciplineData?.detail
                ? `Zawody zapisane, ale nie udało się zapisać konkurencji: ${disciplineData.detail} ❌`
                : "Zawody zapisane, ale nie udało się zapisać konkurencji ❌"
            );
            if (announceFailure) window.alert(`Dane zawodów zapisano, ale nie udało się zapisać konkurencji: ${disciplineData?.detail || "spróbuj ponownie."}`);
            return false;
          }
          let savedDisciplineId = discipline.id;
          if (!discipline.id) {
            const disciplineData = await disciplineResponse.json();
            if (!disciplineData.discipline_id) throw new Error("Brak identyfikatora zapisanej konkurencji");
            savedDisciplineId = disciplineData.discipline_id;
            setDisciplines((current) => current.map((item, index) => index === disciplineIndex ? { ...item, id: disciplineData.discipline_id } : item));
          }
          if (savedDisciplineId) savedForm.current?.disciplines.set(savedDisciplineId, disciplineSnapshot(discipline, disciplineIndex));
        }
      }

      if (scope !== "all") {
        setSectionSaveStatus({ scope, text: "Zapisano ✓" });
        setMessage("");
        void fetchOrganizerCompetitions();
        return true;
      }
      setMessage(
        editingCompetitionId
          ? "Zawody zaktualizowane ✅"
          : "Zawody utworzone ✅"
      );

      resetForm();
      setShowCreateForm(false);
      fetchOrganizerCompetitions();
      return true;
    } catch (error) {
      console.error(error);

      setMessage("Błąd połączenia z serwerem ❌");
      if (scope !== "all") setSectionSaveStatus({ scope, text: "Błąd zapisu. Spróbuj ponownie." });
      if (announceFailure) window.alert("Nie udało się potwierdzić zapisu. Sprawdź połączenie i spróbuj ponownie.");
      return false;
    } finally {
      setLoading(false);
    }
  }

  if (!modeReady) return null;

  return (
    <main className={`min-h-screen px-4 py-8 md:p-10 ${testMode ? "organizer-test-mode" : ""}`}>

      <div className="w-full">

        <div className="flex flex-col gap-5 md:flex-row md:items-center md:justify-between mb-10">

          <div className="min-w-0">

            <h1 className="text-4xl md:text-5xl font-bold text-zinc-950 dark:text-white mb-2">
              Panel Organizatora
            </h1>

            <p className="text-zinc-600 dark:text-gray-400">
              Zarządzaj swoimi zawodami
            </p>

          </div>

          <div className="flex w-full flex-col gap-3 md:w-auto md:flex-row md:flex-wrap md:justify-end">
            {!adminClubId && (
              <button
                type="button"
                role="switch"
                aria-label="Tryb testowy"
                aria-checked={testMode}
                disabled={loading}
                onClick={() => { modeRef.current = !testMode; setShowCreateForm(false); resetForm(); setCompetitions([]); setMessage(""); setTestClock(Date.now()); localStorage.setItem(ORGANIZER_TEST_MODE_KEY, testMode ? "0" : "1"); window.dispatchEvent(new Event(ORGANIZER_TEST_MODE_CHANGE)); }}
                className="ui-button flex items-center justify-center gap-3 rounded-2xl border border-zinc-500 bg-zinc-900 px-5 py-3 text-white transition hover:border-fuchsia-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fuchsia-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span className="flex flex-col items-start text-left leading-tight">
                  <span className="text-xs font-semibold text-zinc-300">Tryb pracy</span>
                  <span className="font-bold">{testMode ? "Testowy" : "Normalny"}</span>
                </span>
                <span aria-hidden="true" className="relative h-8 w-14 shrink-0 rounded-full border-2 border-white/70 transition-colors" style={{ backgroundColor: testMode ? "#a21caf" : "#52525b" }}>
                  <span className={`absolute left-0.5 top-0.5 h-6 w-6 rounded-full shadow-md transition-transform ${testMode ? "translate-x-6" : "translate-x-0"}`} style={{ backgroundColor: "#ffffff" }} />
                </span>
              </button>
            )}
            {!adminClubId && <button type="button" onClick={() => router.push("/organizer/public-profile")} className="ui-button rounded-2xl bg-zinc-700 px-6 py-4 font-bold text-white hover:bg-zinc-600">Publiczna karta</button>}
            {adminClubId && (
              <button
                type="button"
                onClick={() => router.push("/admin?tab=pzss-clubs")}
                className="ui-button w-full md:w-auto bg-zinc-700 hover:bg-zinc-600 text-white px-6 py-4 rounded-2xl font-bold transition"
              >
                Wróć do klubów PZSS
              </button>
            )}

            <button
              type="button"
              onClick={() => handleToggleForm("competition")}
              disabled={loading}
              className="ui-button w-full md:w-auto bg-green-700 hover:bg-green-600 text-white px-6 py-4 rounded-2xl font-bold transition"
            >
              {showCreateForm
                ? "Zamknij"
                : "Nowe zawody"}
            </button>

            {showCreateForm && !isTrainingForm && canManageDisciplines && (
              <button
                type="button"
                onClick={handleAddDiscipline}
                disabled={loading}
                className="ui-button w-full md:w-auto bg-blue-700 hover:bg-blue-600 text-white px-6 py-4 rounded-2xl font-bold transition"
              >
                Dodaj Konkurencję
              </button>
            )}

            {showCreateForm && !isTrainingForm && (
              <button
                type="button"
                onClick={() => handleSaveCompetition()}
                disabled={loading}
                className="ui-button w-full md:w-auto bg-green-700 hover:bg-green-600 disabled:opacity-50 text-white px-6 py-4 rounded-2xl font-bold transition"
              >
                {loading ? "Zapisywanie..." : editingCompetitionId ? "Zapisz zmiany" : eventLabels.submitCreate}
              </button>
            )}

            {!showCreateForm && (
              <button
                type="button"
                onClick={() => handleToggleForm("training")}
                className="ui-button w-full md:w-auto bg-blue-700 hover:bg-blue-600 text-white px-6 py-4 rounded-2xl font-bold transition"
              >
                Nowe Szkolenie
              </button>
            )}
          </div>

        </div>

        {testMode && <p className="mb-6 rounded-xl border border-fuchsia-400 bg-fuchsia-950 p-5 text-white">Pracujesz w trybie testowym. Możesz tworzyć i publikować zawody oraz szkolenia, dodawać prawdziwych i generować wirtualnych zawodników oraz przypisywać sędziów. Sędziowie mogą ćwiczyć wprowadzanie wyników ze swojego profilu. Wydarzenia znikają po 48 godzinach; wyniki nie wpływają na punkty, statystyki ani rankingi.</p>}
        {!showCreateForm && (
          <div className="flex flex-wrap items-center gap-3 mb-8">
            <button
              type="button"
              onClick={() => setActiveTab("current")}
              className={`ui-button px-5 py-3 rounded-xl font-bold transition ${
                activeTab === "current"
                  ? "bg-green-700 text-white"
                  : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-gray-300 dark:hover:bg-zinc-700"
              }`}
            >
              Aktualne
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("history")}
              className={`ui-button px-5 py-3 rounded-xl font-bold transition ${
                activeTab === "history"
                  ? "bg-green-700 text-white"
                  : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-gray-300 dark:hover:bg-zinc-700"
              }`}
            >
              Historyczne
            </button>
          </div>
        )}

        {showCreateForm && (

          <div className="ui-block bg-zinc-900 border border-zinc-800 rounded-3xl p-8 mb-10 shadow-2xl">

            <h2 className="text-3xl font-bold text-white mb-6">
              {editingCompetitionId
                ? eventLabels.titleEdit
                : eventLabels.titleCreate}
            </h2>

            {!isTrainingForm && message && (
              <p role="status" className="text-center text-white font-medium mb-4">{message}</p>
            )}

            {!canManageDisciplines && (
              <p className="bg-yellow-950/30 border border-yellow-800 text-yellow-100 rounded-xl p-4 mb-6">
                Dodawanie konkurencji jest dostępne tylko przed publikacją {eventLabels.name}.
              </p>
            )}

            {!isTrainingForm && <p className="mb-5 text-sm text-gray-300">Przycisk „Gotowe” zapisuje i zwija sekcję. Przycisk „{editingCompetitionId ? "Zapisz zmiany" : eventLabels.submitCreate}” zapisuje cały formularz i zamyka go.</p>}
            <fieldset disabled={loading} className="min-w-0">
            <section className="mb-8 overflow-hidden rounded-2xl border-2 border-emerald-800 bg-zinc-950">
              {!isTrainingForm && <button type="button" aria-expanded={eventDetailsOpen} onClick={() => { setEventDetailsOpen(!eventDetailsOpen); setSectionSaveStatus(null); }} className="flex w-full items-center justify-between gap-4 bg-emerald-950/60 px-6 py-4 text-left font-bold text-white hover:bg-emerald-900/60">
                <span className="truncate">Dane zawodów{name ? ` — ${name}` : ""}</span><span aria-hidden="true">{eventDetailsOpen ? "−" : "+"}</span>
              </button>}
            <div hidden={!isTrainingForm && !eventDetailsOpen} className="space-y-4 p-4 sm:p-6">

              <input
                id="competition-name"
                type="text"
                placeholder={eventLabels.namePlaceholder}
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-invalid={!hasText(name)}
                required
                className={requiredFieldClass(hasText(name))}
              />

              <div>
                <label htmlFor="competition-date" className="mb-2 block text-sm font-semibold text-white">{eventLabels.dateAria} *</label>
                <div className={`relative overflow-hidden ${requiredFieldClass(hasText(date))} focus-within:ring-2 focus-within:ring-emerald-500/30`}>
                  <span aria-hidden="true" className={`flex items-center justify-between gap-2 ${date ? "" : "text-gray-400"}`}><span>{displayDateInput(date)}</span><span>📅</span></span>
                  <input
                    id="competition-date"
                    type="date"
                    min={testMode ? new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Warsaw" }).format(new Date(testClock)) : undefined}
                    max={testMode ? new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Warsaw" }).format(new Date(testClock + 48 * 60 * 60 * 1000)) : undefined}
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    aria-invalid={!hasText(date)}
                    required
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  />
                </div>
              </div>

              {isTrainingForm ? (
                <input id="competition-location" type="text" placeholder={eventLabels.locationPlaceholder}
                  value={location} onChange={(e) => setLocation(e.target.value)}
                  aria-invalid={!hasText(location)} required className={requiredFieldClass(hasText(location))} />
              ) : (
                <div className="space-y-2 rounded-xl border border-zinc-700 p-4">
                  <label htmlFor="competition-location" className="block font-semibold">Strzelnica *</label>
                  <div className="relative">
                    <input id="competition-location" type="text" value={rangeSearch}
                      placeholder="Nazwa lub adres"
                      role="combobox" aria-autocomplete="list" aria-controls="range-suggestions"
                      aria-expanded={rangeSuggestionsOpen && matchingRanges.length > 0}
                      aria-activedescendant={rangeSuggestionsOpen && matchingRanges[activeRangeIndex] ? `range-option-${matchingRanges[activeRangeIndex].id}` : undefined}
                      aria-invalid={!shootingRangeId && !hasText(location)}
                      autoComplete="off"
                      onFocus={() => setRangeSuggestionsOpen(true)}
                      onBlur={() => setRangeSuggestionsOpen(false)}
                      onChange={(event) => {
                        setRangeSearch(event.target.value);
                        setShootingRangeId(null);
                        setLocation("");
                        setLatitude(null);
                        setLongitude(null);
                        setActiveRangeIndex(0);
                        setRangeSuggestionsOpen(true);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Escape") {
                          setRangeSuggestionsOpen(false);
                        } else if (matchingRanges.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
                          event.preventDefault();
                          setRangeSuggestionsOpen(true);
                          setActiveRangeIndex((index) => (index + (event.key === "ArrowDown" ? 1 : -1) + matchingRanges.length) % matchingRanges.length);
                        } else if (event.key === "Enter" && rangeSuggestionsOpen && matchingRanges[activeRangeIndex]) {
                          event.preventDefault();
                          selectRange(matchingRanges[activeRangeIndex]);
                        }
                      }}
                      className={requiredFieldClass(Boolean(shootingRangeId) || Boolean(editingCompetitionId && hasText(location)))} />
                    {rangeSuggestionsOpen && matchingRanges.length > 0 && (
                      <ul id="range-suggestions" role="listbox" className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-green-700 bg-white py-1 text-black shadow-2xl dark:bg-zinc-900 dark:text-white">
                        {matchingRanges.map((range, index) => (
                          <li id={`range-option-${range.id}`} key={range.id} role="option" aria-selected={index === activeRangeIndex}>
                            <button type="button" className={`w-full px-4 py-2 text-left hover:bg-green-100 dark:hover:bg-zinc-700 ${index === activeRangeIndex ? "bg-green-50 dark:bg-zinc-800" : ""}`}
                              onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setActiveRangeIndex(index)} onClick={() => selectRange(range)}>
                              <span className="block font-semibold">{range.name}</span>
                              {range.address && <span className="block text-sm text-gray-600 dark:text-gray-300">{range.address}</span>}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  {selectedRange?.address && <p className="text-sm text-gray-300">{selectedRange.address}</p>}
                  {rangeSuggestionsOpen && normalizedRangeSearch.length >= 2 && !matchingRanges.length && !rangesError && <p className="text-sm text-gray-300">Nie znaleziono strzelnicy w katalogu.</p>}
                  {editingCompetitionId && !shootingRangeId && hasText(location) && <p className="text-sm text-amber-200">Dotychczasowe miejsce: {location}. Wybierz strzelnicę, aby powiązać je z katalogiem.</p>}
                  <button type="button" className="text-sm font-bold underline" onClick={() => {
                    void getShootingRanges().then((items) => {
                      setRanges(items.sort((a, b) => a.name.localeCompare(b.name, "pl")));
                      setRangesError("");
                    }).catch(() => setRangesError("Nie udało się pobrać katalogu strzelnic. Spróbuj ponownie."));
                  }}>Odśwież listę strzelnic</button>
                  {rangesError && <p role="alert" className="text-sm text-red-300">{rangesError}</p>}
                  <p className="text-sm text-gray-300">Brakuje strzelnicy? <a href="/shooting-ranges/map" target="_blank" rel="noreferrer" className="font-bold underline">Dodaj ją na mapie</a>. Po zatwierdzeniu zgłoszenia wróć do formularza i wybierz obiekt z listy.</p>
                </div>
              )}

              {isTrainingForm && (
                <label className="block">
                  <span className="mb-2 block text-sm font-semibold text-white">
                    Dokładny opis i przebieg szkolenia *
                  </span>
                  <textarea
                    id="competition-description"
                    value={eventDescription}
                    onChange={(event) => setEventDescription(event.target.value)}
                    placeholder="Opisz program, przebieg, wymagania dla uczestników i informacje organizacyjne."
                    aria-invalid={!hasText(eventDescription)}
                    required
                    className={`${requiredFieldClass(hasText(eventDescription))} min-h-[220px] resize-y`}
                  />
                </label>
              )}

              {(isTrainingForm || (Boolean(editingCompetitionId) && !shootingRangeId)) && <section className="rounded-xl border border-zinc-700 bg-zinc-950/40 p-4 text-white">
                <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                  <div>
                    <h3 className="text-lg font-bold">
                      Dokładna lokalizacja wydarzenia
                    </h3>
                    <p className="mt-1 text-sm text-gray-400">
                      Podanie dokładnej lokalizacji wydarzenia może zwiększyć liczbę zainteresowanych {isTrainingForm ? "uczestników" : "strzelców"}.
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2 md:ml-auto md:justify-end">
                    <button
                      type="button"
                      onClick={handleLocateMapPosition}
                      disabled={locatingMapPosition}
                      className="ui-button rounded-lg bg-white px-4 py-2 text-sm font-bold text-zinc-900 transition hover:bg-zinc-100 disabled:cursor-wait disabled:opacity-70"
                    >
                      {locatingMapPosition ? "Lokalizuję..." : "Zlokalizuj mnie"}
                    </button>

                    {latitude !== null && longitude !== null && (
                      <button
                        type="button"
                        onClick={() => {
                          setLatitude(null);
                          setLongitude(null);
                          setMapLocationMessage("");
                        }}
                        className="ui-button rounded-lg border border-zinc-600 px-4 py-2 text-sm font-bold text-gray-200 transition hover:border-red-500 hover:text-red-200"
                      >
                        Usuń lokalizację
                      </button>
                    )}
                  </div>
                </div>

                <div className="h-80 overflow-hidden rounded-xl border border-zinc-700">
                  <LeafletLocationPicker
                    latitude={latitude}
                    longitude={longitude}
                    onChange={(nextLocation) => {
                      setLatitude(nextLocation.latitude);
                      setLongitude(nextLocation.longitude);
                    }}
                  />
                </div>

                <div className="mt-3 flex flex-col gap-1 text-sm text-gray-400 md:flex-row md:items-center md:justify-between">
                  <span>
                    {latitude !== null && longitude !== null
                      ? mapLocationMessage || "Lokalizacja mapowa ustawiona."
                      : mapLocationMessage || "Brak zaznaczonej lokalizacji mapowej."}
                  </span>
                  {latitude !== null && longitude !== null && (
                    <span className="font-semibold text-gray-300">
                      {latitude.toFixed(6)}, {longitude.toFixed(6)}
                    </span>
                  )}
                </div>
              </section>}

              {!isTrainingForm && (
                <>
              {!isTrainingForm && !canMarkPzssLicenseCalendar && (
                <fieldset className={requiredContainerClass(requiresLicensedJudge !== null)}>
                  <legend className="px-2 font-semibold">
                    Czy te zawody wymagają licencjonowanego sędziego PZSS? *
                  </legend>
                  <div className="mt-2 flex flex-wrap gap-6">
                    <label className="flex items-center gap-2 font-semibold">
                      <input
                        id="competition-requires-licensed-judge-yes"
                        type="radio"
                        name="requires-licensed-judge"
                        checked={requiresLicensedJudge === true}
                        onChange={() => setRequiresLicensedJudge(true)}
                        className="h-5 w-5"
                      />
                      Tak
                    </label>
                    <label className="flex items-center gap-2 font-semibold">
                      <input
                        id="competition-requires-licensed-judge-no"
                        type="radio"
                        name="requires-licensed-judge"
                        checked={requiresLicensedJudge === false}
                        onChange={() => setRequiresLicensedJudge(false)}
                        className="h-5 w-5"
                      />
                      Nie
                    </label>
                  </div>
                </fieldset>
              )}

              <label className="flex items-center gap-3 border border-zinc-700 bg-zinc-950 p-4 rounded-xl text-white font-semibold">
                <input
                  type="checkbox"
                  checked={useRegistrationDeadline}
                  onChange={(event) => {
                    setUseRegistrationDeadline(event.target.checked);

                    if (!event.target.checked) {
                      setRegistrationDeadline("");
                      setUseMinParticipants(false);
                      setMinParticipants("");
                    }
                  }}
                  className="h-5 w-5"
                />
                Określ termin końca zapisów
              </label>

              {useRegistrationDeadline && (
                <div>
                  <label htmlFor="competition-registration-deadline" className="mb-2 block text-sm font-semibold text-white">
                    Data i godzina końca zapisów *
                  </label>
                  <div className={`relative overflow-hidden ${requiredFieldClass(isFutureDateTimeLocal(registrationDeadline))} focus-within:ring-2 focus-within:ring-emerald-500/30`}>
                    <span aria-hidden="true" className={`flex items-center justify-between gap-2 ${registrationDeadline ? "" : "text-gray-400"}`}><span>{registrationDeadline ? displayDateInput(registrationDeadline) : "Wybierz datę i godzinę"}</span><span>📅</span></span>
                    <input
                    id="competition-registration-deadline"
                    type="datetime-local"
                    value={registrationDeadline}
                    onChange={(event) => setRegistrationDeadline(event.target.value)}
                    aria-invalid={!isFutureDateTimeLocal(registrationDeadline)}
                    required
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    />
                  </div>
                </div>
              )}

              {useRegistrationDeadline && (
                <>
                  <label className="flex items-center gap-3 border border-zinc-700 bg-zinc-950 p-4 rounded-xl text-white font-semibold">
                    <input
                      type="checkbox"
                      checked={useMinParticipants}
                      onChange={(event) => {
                        setUseMinParticipants(event.target.checked);

                        if (!event.target.checked) {
                          setMinParticipants("");
                        }
                      }}
                      className="h-5 w-5"
                    />
                    Minimalna liczba zapisanych {isTrainingForm ? "uczestników, aby odbyło się szkolenie" : "zawodników, aby odbyły się zawody"}
                  </label>

                  {useMinParticipants && (
                    <input
                      id="competition-min-participants"
                      type="number"
                      min="1"
                      step="1"
                      placeholder="Minimalna liczba osób *"
                      value={minParticipants}
                      onChange={(event) => setMinParticipants(event.target.value)}
                      aria-invalid={!isPositiveNumber(minParticipants)}
                      required
                      className={requiredFieldClass(isPositiveNumber(minParticipants))}
                    />
                  )}
                </>
              )}

              {!isTrainingForm && canMarkPzssLicenseCalendar && (
                <label className="flex items-center gap-3 border border-red-700 bg-red-950/30 p-4 rounded-xl text-white font-semibold">
                  <input
                    type="checkbox"
                    checked={pzssLicenseCalendar}
                    onChange={(event) => setPzssLicenseCalendar(event.target.checked)}
                    className="h-5 w-5"
                  />
                  Zawody z kalendarza PZSS do przedłużenia licencji
                </label>
              )}

              <div className="grid md:grid-cols-2 gap-4">
                <div className="border border-zinc-700 bg-zinc-950 rounded-2xl p-4">
                  <p className="text-white font-semibold mb-3">
                    Logo organizatora
                  </p>

                  <div className="relative h-28 rounded-xl border border-dashed border-zinc-600 bg-zinc-900 flex items-center justify-center overflow-hidden mb-3">
                    {organizerLogo ? (
                      <Image
                        src={organizerLogo}
                        alt="Logo organizatora"
                        fill
                        sizes="(min-width: 768px) 240px, 100vw"
                        className="object-contain p-2"
                        unoptimized
                      />
                    ) : (
                      <span className="text-gray-500 text-sm font-semibold">
                        Brak logo
                      </span>
                    )}
                  </div>

                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/gif,image/webp"
                    onChange={(event) => handleLogoChange(
                      event.target.files?.[0],
                      setOrganizerLogo
                    )}
                    className="w-full text-sm text-gray-300 file:mr-3 file:border-0 file:rounded-lg file:bg-green-700 file:px-3 file:py-2 file:text-white file:font-semibold"
                  />

                  {organizerLogo && (
                    <button
                      type="button"
                      onClick={() => setOrganizerLogo("")}
                      className="mt-3 bg-zinc-800 hover:bg-zinc-700 text-white px-4 py-2 rounded-lg text-sm font-semibold transition"
                    >
                      Usuń logo
                    </button>
                  )}
                </div>

                <div className="border border-zinc-700 bg-zinc-950 rounded-2xl p-4">
                  <p className="text-white font-semibold mb-3">
                    Logo sponsora
                  </p>

                  <div className="relative h-28 rounded-xl border border-dashed border-zinc-600 bg-zinc-900 flex items-center justify-center overflow-hidden mb-3">
                    {sponsorLogo ? (
                      <Image
                        src={sponsorLogo}
                        alt="Logo sponsora"
                        fill
                        sizes="(min-width: 768px) 240px, 100vw"
                        className="object-contain p-2"
                        unoptimized
                      />
                    ) : (
                      <span className="text-gray-500 text-sm font-semibold">
                        Brak logo
                      </span>
                    )}
                  </div>

                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/gif,image/webp"
                    onChange={(event) => handleLogoChange(
                      event.target.files?.[0],
                      setSponsorLogo
                    )}
                    className="w-full text-sm text-gray-300 file:mr-3 file:border-0 file:rounded-lg file:bg-green-700 file:px-3 file:py-2 file:text-white file:font-semibold"
                  />

                  {sponsorLogo && (
                    <button
                      type="button"
                      onClick={() => setSponsorLogo("")}
                      className="mt-3 bg-zinc-800 hover:bg-zinc-700 text-white px-4 py-2 rounded-lg text-sm font-semibold transition"
                    >
                      Usuń logo
                    </button>
                  )}
                </div>
              </div>

              <textarea
                placeholder="Sponsorzy"
                value={sponsors}
                onChange={(e) => setSponsors(e.target.value)}
                className="w-full border border-zinc-700 bg-zinc-800 p-4 rounded-xl text-white min-h-[96px]"
              />
                </>
              )}

              <label className="flex items-center gap-3 border border-zinc-700 bg-zinc-950 p-4 rounded-xl text-white font-semibold">
                <input
                  type="checkbox"
                  checked={useParticipantLimit}
                  onChange={(event) => {
                    setUseParticipantLimit(event.target.checked);

                    if (!event.target.checked) {
                      setParticipantLimit("");
                    }
                  }}
                  className="h-5 w-5"
                />
                Czy chcesz określić limit {isTrainingForm ? "uczestników" : "zawodników"}?
              </label>

              {useParticipantLimit && (
                <input
                  id="competition-participant-limit"
                  type="number"
                  min="1"
                  step="1"
                  placeholder="Maksymalna liczba osób *"
                  value={participantLimit}
                  onChange={(e) => setParticipantLimit(e.target.value)}
                  aria-invalid={!isPositiveNumber(participantLimit)}
                  required
                  className={requiredFieldClass(isPositiveNumber(participantLimit))}
                />
              )}

              <input
                id="competition-entry-fee"
                type="number"
                step="0.01"
                min="0"
                placeholder={eventLabels.pricePlaceholder}
                value={entryFee}
                onChange={(e) => setEntryFee(e.target.value)}
                className={optionalNumberFieldClass(entryFee)}
              />
              {!isTrainingForm && <p className="text-sm text-gray-300">Pozostaw puste, jeśli opłata dotyczy poszczególnych konkurencji.</p>}

              {!isTrainingForm && (
              <section className="rounded-xl border border-zinc-700 bg-zinc-950 p-4 text-white">
                <label className="flex items-start gap-3 font-semibold">
                  <input
                    type="checkbox"
                    checked={clubDiscountEnabled}
                    onChange={(event) => {
                      setClubDiscountEnabled(event.target.checked);

                      if (!event.target.checked) {
                        setClubDiscountScope("competition");
                        setClubDiscountAmount("");
                        setClubDiscountClubs("");
                        setClubDiscountIds([]);
                      }
                    }}
                    className="mt-1 h-5 w-5"
                  />
                  <span>
                    <span className="block">Zniżka klubowa dla wybranych klubów</span>
                    <span className="mt-1 block text-sm font-normal text-gray-400">
                      Wybierz kluby, dla których system naliczy zniżkę.
                    </span>
                  </span>
                </label>

                {clubDiscountEnabled && (
                  <div className="mt-4 space-y-4">
                    <div>
                      <label htmlFor="competition-club-discount-clubs" className="mb-2 block text-sm font-bold text-gray-200">Kluby objęte zniżką *</label>
                      {catalogClubs.length ? <>
                        <input id="competition-club-discount-clubs" placeholder="Szukaj klubu" value={clubDiscountSearch} onChange={(event) => setClubDiscountSearch(event.target.value)} className={requiredFieldClass(Boolean(clubDiscountIds.length))} />
                        <div className="mt-2 flex flex-wrap gap-2">{clubDiscountIds.map((id) => { const club = catalogClubs.find((item) => item.id === id); return <button type="button" key={id} onClick={() => setClubDiscountIds((ids) => ids.filter((value) => value !== id))} className="rounded bg-green-800 px-3 py-2">{club ? `${club.short_name} — ${club.address || club.full_name}` : `Klub ${id}`} ×</button>; })}</div>
                        <div className="mt-2 max-h-48 overflow-y-auto rounded border border-zinc-700">{catalogClubs.filter((club) => !clubDiscountIds.includes(club.id) && (club.short_name + " " + club.full_name).toLocaleLowerCase("pl").includes(clubDiscountSearch.toLocaleLowerCase("pl"))).slice(0, 30).map((club) => <button type="button" key={club.id} onClick={() => { setClubDiscountIds((ids) => [...ids, club.id]); setClubDiscountSearch(""); }} className="block w-full px-3 py-2 text-left hover:bg-zinc-700">{club.short_name} — {club.full_name} • {club.address || "brak adresu"} • {club.license_number || "brak licencji"}</button>)}</div>
                        {!clubDiscountIds.length && clubDiscountClubs && <p className="text-yellow-300">Dotychczasowe ustawienie: {clubDiscountClubs}. Wybierz kluby z katalogu.</p>}
                      </> : <input id="competition-club-discount-clubs" value={clubDiscountClubs} onChange={(event) => setClubDiscountClubs(event.target.value)} className={requiredFieldClass(hasText(clubDiscountClubs))} placeholder="Nazwa klubu" />}
                    </div>

                    <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_220px]">
                      <fieldset className="rounded-xl border border-zinc-700 bg-zinc-900/60 p-4">
                        <legend className="px-2 text-sm font-bold text-gray-200">
                          Sposób naliczania
                        </legend>
                        <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                          <label className="flex items-center gap-2 font-semibold text-gray-200">
                            <input
                              type="radio"
                              name="club-discount-scope"
                              checked={clubDiscountScope === "competition"}
                              onChange={() => setClubDiscountScope("competition")}
                              className="h-5 w-5"
                            />
                            Za całe zawody
                          </label>
                          <label className="flex items-center gap-2 font-semibold text-gray-200">
                            <input
                              type="radio"
                              name="club-discount-scope"
                              checked={clubDiscountScope === "discipline"}
                              onChange={() => setClubDiscountScope("discipline")}
                              className="h-5 w-5"
                            />
                            Za każdą konkurencję
                          </label>
                        </div>
                      </fieldset>

                      <label className="block">
                        <span className="mb-2 block text-sm font-bold text-gray-200">
                          Kwota zniżki *
                        </span>
                        <input
                          id="competition-club-discount-amount"
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="np. 10"
                          value={clubDiscountAmount}
                          onChange={(event) => setClubDiscountAmount(event.target.value)}
                          aria-invalid={!isPositiveNumber(clubDiscountAmount)}
                          className={requiredFieldClass(isPositiveNumber(clubDiscountAmount))}
                        />
                      </label>
                    </div>
                  </div>
                )}
              </section>
              )}

              {!isTrainingForm && <button type="button" onClick={() => finishSection("event")} className="rounded-xl bg-emerald-700 px-5 py-3 font-bold text-white hover:bg-emerald-600">Gotowe — zwiń dane zawodów</button>}
            </div>
              {!isTrainingForm && !eventDetailsOpen && <div className="flex items-center gap-3 px-6 py-3"><button type="button" onClick={() => handleSaveCompetition("event")} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-600">Zapisz</button>{sectionSaveStatus?.scope === "event" && <span role="status" className="text-sm text-gray-200">{sectionSaveStatus.text}</span>}</div>}
            </section>

            {!isTrainingForm && canManageDisciplines && (
              <div className="space-y-6">
                <h3 className="border-b border-zinc-600 pb-3 text-2xl font-bold text-white">Konkurencje</h3>

                {disciplines.map((discipline, index) => {
                  const trapDiscipline = isClayDiscipline(discipline);
                  const dynamicStageDiscipline = isDynamicStageDiscipline(discipline);
                  const practicalShotgunDiscipline = isPracticalShotgunDiscipline(discipline);
                  const dynamicDivisionOptions = getDynamicDisciplineDivisions(discipline.discipline_type);
                  const trapTargetsCount = getTrapTargetsCount(discipline);
                  const trapShotsCount = getTrapShotsCount(discipline);

                  return (

                <div
                  key={index}
                  className="overflow-hidden rounded-2xl border border-zinc-600 bg-zinc-950"
                >
                  <button type="button" aria-expanded={disciplineOpen[index] ?? true} onClick={() => { setDisciplineOpen((current) => current.map((open, itemIndex) => itemIndex === index ? !open : open)); setSectionSaveStatus(null); }} className="flex w-full items-center justify-between gap-4 bg-zinc-800 px-6 py-4 text-left font-bold text-white hover:bg-zinc-700">
                    <span className="truncate">{discipline.name || `Nowa konkurencja ${index + 1}`}</span><span aria-hidden="true">{(disciplineOpen[index] ?? true) ? "−" : "+"}</span>
                  </button>
                  <div hidden={!(disciplineOpen[index] ?? true)} className="p-6">

                  <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <h2 className="text-2xl font-bold text-white">
                      {discipline.id
                        ? `Konkurencja ${index + 1}`
                        : `Nowa konkurencja ${index - existingDisciplineCount + 1}`}
                    </h2>

                    <div className="flex flex-wrap gap-2 sm:justify-end">
                      <button
                        type="button"
                        onClick={() => moveDiscipline(index, -1)}
                        disabled={index === 0}
                        className="rounded-xl border border-zinc-600 px-4 py-2 font-bold text-gray-100 transition hover:border-emerald-500 hover:text-emerald-200 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        W górę
                      </button>
                      <button
                        type="button"
                        onClick={() => moveDiscipline(index, 1)}
                        disabled={index === disciplines.length - 1}
                        className="rounded-xl border border-zinc-600 px-4 py-2 font-bold text-gray-100 transition hover:border-emerald-500 hover:text-emerald-200 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        W dół
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteDiscipline(discipline, index)}
                        disabled={deletingDisciplineId === discipline.id}
                        className="bg-red-700 hover:bg-red-600 disabled:bg-gray-600 disabled:cursor-not-allowed text-white px-4 py-2 rounded-xl font-bold transition"
                      >
                        {deletingDisciplineId === discipline.id
                          ? "Usuwanie..."
                          : "Usuń konkurencję"}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-5">

                    <input
                      id={`discipline-${index}-name`}
                      type="text"
                      placeholder="Nazwa konkurencji *"
                      value={discipline.name}
                      onChange={(e) => {

                        const updated = [...disciplines];

                        updated[index].name = e.target.value;

                        setDisciplines(updated);

                      }}
                      aria-invalid={!hasText(discipline.name)}
                      required
                      className={requiredFieldClass(hasText(discipline.name))}
                    />

                    <textarea
                      placeholder="Opis konkurencji"
                      value={discipline.description}
                      onChange={(e) => {

                        const updated = [...disciplines];

                        updated[index].description = e.target.value;

                        setDisciplines(updated);

                      }}
                      className="w-full border border-zinc-700 bg-zinc-800 p-4 rounded-xl text-white min-h-[120px]"
                    />

                    <div>
                      <p className="text-white font-semibold mb-3">
                        Rodzaj konkurencji
                      </p>

                      <select
                        id={`discipline-${index}-type`}
                        value={discipline.discipline_type}
                        onChange={(e) => {

                          const updated = [...disciplines];
                          const selectedDisciplineType = e.target.value;

                          updated[index].discipline_type = selectedDisciplineType;

                          if (!isClayDisciplineType(selectedDisciplineType)) {
                            updated[index].trap_variant = "";
                            updated[index].trap_series_count = 0;
                            updated[index].clay_price = "";
                          } else {
                            updated[index].shots_count = 0;
                          }
                          if (!isDynamicStageDisciplineType(selectedDisciplineType)) {
                            updated[index].fixed_power_factor = "";
                            updated[index].fixed_division = "";
                          }
                          if (
                            isClayDisciplineType(selectedDisciplineType)
                            || isDynamicStageDisciplineType(selectedDisciplineType)
                            || isPracticalShotgunDisciplineType(selectedDisciplineType)
                          ) {
                            updated[index].one_hand_bonus_enabled = false;
                            updated[index].scoring_type = "points";
                          }
                          updated[index].stages = isDynamicStageDisciplineType(selectedDisciplineType)
                            ? updated[index].stages.length
                              ? updated[index].stages
                              : [createBlankStage(1)]
                            : [];

                          setDisciplines(updated);

                        }}
                        aria-invalid={!hasText(discipline.discipline_type)}
                        required
                        className={requiredFieldClass(hasText(discipline.discipline_type))}
                      >
                        <option value="" disabled>
                          Wybierz rodzaj konkurencji
                        </option>

                        {disciplineTypeGroups.map((group) => (
                          <optgroup key={group.label} label={group.label}>
                            {group.options.map((disciplineType) => (
                              <option key={disciplineType.value} value={disciplineType.value}>
                                {disciplineType.label}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>

                      <button
                        type="button"
                        onClick={() => setShowDisciplineContact(true)}
                        className="mt-3 text-left text-sm font-bold text-emerald-300 underline decoration-emerald-400/50 underline-offset-4 transition hover:text-emerald-200"
                      >
                        Nie znalazłem mojej konkurencji / dodaj konkurencję
                      </button>
                    </div>

                    {temporarilyUnsupportedDisciplineTypes.has(discipline.discipline_type) && (
                      <div className="rounded-xl border border-amber-500/70 bg-amber-950/35 p-4 text-amber-100">
                        <p className="font-black">Ta konkurencja jest jeszcze rozwijana</p>
                        <p className="mt-1 text-sm leading-6">
                          Dedykowany system punktowania nie został jeszcze odpowiednio zaimplementowany.
                          Obecnie możliwe jest wyłącznie wpisanie końcowego wyniku zawodnika. Osobny
                          system sędziowania, podobny do przygotowanego dla Trap i Skeet, pojawi się
                          w kolejnych etapach rozwoju.
                        </p>
                      </div>
                    )}

                    {trapDiscipline && (
                      <div className="grid md:grid-cols-2 gap-4">
                        {isHuntingTrapDiscipline(discipline) && (
                          <div className="md:col-span-2 rounded-xl border border-emerald-700/60 bg-emerald-950/30 p-4 text-sm text-emerald-100">
                            <p className="font-black">Trap Myśliwski — 20 rzutek</p>
                            <p className="mt-1">
                              5 pojedynczych, 10 w parach i 5 z podchodu. Każde trafienie jest warte 5 punktów.
                            </p>
                          </div>
                        )}
                        <div>
                          <p className="text-white font-semibold mb-3">
                            wybierz wariant {discipline.discipline_type === "skeet" ? "Skeet" : "Trapa"}
                          </p>

                          <select
                            id={`discipline-${index}-variant`}
                            value={discipline.trap_variant}
                            onChange={(e) => {

                              const updated = [...disciplines];
                              const selectedTrapVariant = e.target.value;
                              const presetSeriesCount = getTrapPresetSeriesCount(discipline, selectedTrapVariant);

                              updated[index].trap_variant = selectedTrapVariant;
                              updated[index].trap_series_count = presetSeriesCount ?? 0;
                              updated[index].shots_count = selectedTrapVariant === HUNTING_TRAP_VARIANT
                                ? HUNTING_TRAP_SHOTS_COUNT
                                : presetSeriesCount
                                ? presetSeriesCount * trapTargetsPerSeries * (discipline.discipline_type === "skeet" ? 1 : trapShotsPerTarget)
                                : 0;

                              setDisciplines(updated);

                            }}
                            aria-invalid={!hasText(discipline.trap_variant)}
                            required
                            className={requiredFieldClass(hasText(discipline.trap_variant))}
                          >
                            <option value="" disabled>
                              Wybierz wariant {discipline.discipline_type === "skeet" ? "Skeet" : "Trapa"}
                            </option>

                            {getClayVariantOptions(discipline).map((trapVariant) => (
                              <option key={trapVariant.value} value={trapVariant.value}>
                                {trapVariant.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        {discipline.trap_variant === "manual" && (
                          <div>
                            <p className="text-white font-semibold mb-3">
                              Liczba serii
                            </p>

                            <input
                              id={`discipline-${index}-series`}
                              type="number"
                              min="1"
                              step="1"
                              placeholder="Podaj liczbę serii"
                              value={
                                discipline.trap_series_count === 0
                                  ? ""
                                  : discipline.trap_series_count
                              }
                              onChange={(e) => {

                                const updated = [...disciplines];
                                const seriesCount = Number(e.target.value);

                                updated[index].trap_series_count = seriesCount;
                                updated[index].shots_count = seriesCount > 0
                                  ? seriesCount * trapTargetsPerSeries * (discipline.discipline_type === "skeet" ? 1 : trapShotsPerTarget)
                                  : 0;

                                setDisciplines(updated);

                              }}
                              aria-invalid={!isPositiveNumber(discipline.trap_series_count)}
                              required
                              className={requiredFieldClass(isPositiveNumber(discipline.trap_series_count))}
                            />
                          </div>
                        )}

                        {trapShotsCount > 0 && (
                          <p className="md:col-span-2 text-sm text-gray-300">
                            Rzutki: {trapTargetsCount}, amunicja klubowa: {trapShotsCount} szt.
                          </p>
                        )}
                      </div>
                    )}

                    {practicalShotgunDiscipline && !dynamicStageDiscipline && (
                      <div className="grid gap-4 rounded-xl border border-emerald-700/60 bg-emerald-950/25 p-4 md:grid-cols-2">
                        <div className="md:col-span-2 text-sm text-emerald-100">
                          <p className="font-black">Strzelba praktyczna</p>
                          <p className="mt-1">
                            Sędzia wpisuje czas przejazdu i liczbę trafionych celów. System liczy factor: trafienia × 10 / czas.
                          </p>
                        </div>

                        <div>
                          <p className="text-white font-semibold mb-3">
                            Liczba celów
                          </p>

                          <input
                            id={`discipline-${index}-targets`}
                            type="number"
                            min="1"
                            step="1"
                            placeholder="Podaj liczbę celów *"
                            value={
                              discipline.shots_count === 0
                                ? ""
                                : discipline.shots_count
                            }
                            onChange={(e) => {
                              const updated = [...disciplines];
                              updated[index].shots_count = Number(e.target.value);
                              setDisciplines(updated);
                            }}
                            aria-invalid={!isPositiveNumber(discipline.shots_count)}
                            required
                            className={requiredFieldClass(isPositiveNumber(discipline.shots_count))}
                          />
                        </div>

                        <div>
                          <p className="text-white font-semibold mb-3">
                            Limit czasu w sekundach
                          </p>

                          <input
                            id={`discipline-${index}-time-limit`}
                            type="number"
                            min="0"
                            step="1"
                            placeholder="Opcjonalnie, np. 60"
                            value={
                              discipline.trap_series_count === 0
                                ? ""
                                : discipline.trap_series_count
                            }
                            onChange={(e) => {
                              const updated = [...disciplines];
                              updated[index].trap_series_count = Number(e.target.value);
                              setDisciplines(updated);
                            }}
                            aria-invalid={!isNonNegativeWholeNumber(discipline.trap_series_count)}
                            className={requiredFieldClass(isNonNegativeWholeNumber(discipline.trap_series_count))}
                          />
                        </div>
                      </div>
                    )}

                    {dynamicStageDiscipline && (
                      <section className="space-y-4 rounded-xl border border-emerald-700/60 bg-emerald-950/20 p-4">
                        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
                          <div>
                            <h3 className="text-xl font-black text-white">
                              Konfiguracja torów / Stage
                            </h3>
                            <p className="mt-1 text-sm text-emerald-100">
                              Punktacja: Hit Factor. Maksymalne punkty i minimalne strzały liczą się automatycznie.
                            </p>
                          </div>

                          <label className="block md:w-52">
                            <span className="mb-2 block font-semibold text-white">
                              Liczba Stage
                            </span>
                            <input
                              id={`discipline-${index}-stage-count`}
                              type="number"
                              min="1"
                              step="1"
                              value={discipline.stages.length || ""}
                              onChange={(event) => updateStageCount(index, event.target.value)}
                              className={requiredFieldClass(discipline.stages.length > 0)}
                            />
                          </label>
                        </div>

                        <div className="grid gap-3 md:grid-cols-4">
                          <label className={requiredContainerClass(true)}>
                            <span className="text-sm font-bold text-emerald-100">Dywizja</span>
                            <select
                              value={discipline.fixed_division}
                              onChange={(event) => {
                                const updated = [...disciplines];
                                updated[index].fixed_division = event.target.value;
                                setDisciplines(updated);
                              }}
                              className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 font-black text-white"
                            >
                              <option value="">Według zawodnika</option>
                              {dynamicDivisionOptions.map((division) => (
                                <option key={division} value={division}>
                                  Stała {division}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className={requiredContainerClass(true)}>
                            <span className="text-sm font-bold text-emerald-100">Power Factor</span>
                            <select
                              value={discipline.fixed_power_factor}
                              onChange={(event) => {
                                const updated = [...disciplines];
                                updated[index].fixed_power_factor = event.target.value;
                                setDisciplines(updated);
                              }}
                              className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 font-black text-white"
                            >
                              <option value="">Według zawodnika</option>
                              {POWER_FACTOR_OPTIONS.map((powerFactor) => (
                                <option key={powerFactor} value={powerFactor}>
                                  Stały {powerFactor === "major" ? "Major" : "Minor"}
                                </option>
                              ))}
                            </select>
                          </label>
                          <div className={requiredContainerClass(true)}>
                            <p className="text-sm font-bold text-emerald-100">Metoda punktacji</p>
                            <p className="mt-1 font-black">Hit Factor</p>
                          </div>
                          <div className={requiredContainerClass(true)}>
                            <p className="text-sm font-bold text-emerald-100">Domyślne kary</p>
                            <p className="mt-1 font-black">Miss/NS/Procedural: -10</p>
                          </div>
                        </div>

                        <div className="space-y-3">
                          {discipline.stages.map((stage, stageIndex) => {
                            const minRounds = stage.min_rounds || stageComputedMinRounds(stage);
                            const maxPoints = stageMaxPoints(stage);
                            const targetCount = stageTargetsCount(stage);
                            const stageValid = hasText(stage.name) && stageHasScoredTarget(stage);

                            return (
                              <details
                                key={`${stage.id || "new"}-${stageIndex}`}
                                open={stageIndex === 0 || !stageValid}
                                className={`rounded-xl border bg-zinc-950 ${
                                  stageValid ? "border-emerald-600" : "border-red-500"
                                }`}
                              >
                                <summary className="cursor-pointer list-none p-4">
                                  <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                                    <div>
                                      <p className="text-lg font-black text-white">
                                        Stage {stageIndex + 1}: {stage.name || "bez nazwy"}
                                      </p>
                                      <p className="mt-1 text-sm text-gray-300">
                                        Cele: {targetCount} • Min. strzały: {minRounds} • Max pkt: {maxPoints}
                                      </p>
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                      <button
                                        type="button"
                                        onClick={(event) => {
                                          event.preventDefault();
                                          copyPreviousStage(index, stageIndex);
                                        }}
                                        disabled={stageIndex === 0}
                                        className="rounded-lg bg-zinc-800 px-3 py-2 text-sm font-bold text-white disabled:opacity-40"
                                      >
                                        Kopiuj z poprzedniego
                                      </button>
                                      <button
                                        type="button"
                                        onClick={(event) => {
                                          event.preventDefault();
                                          duplicateStage(index, stageIndex);
                                        }}
                                        className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-bold text-white"
                                      >
                                        Duplikuj Stage
                                      </button>
                                      {discipline.stages.length > 1 && (
                                        <button
                                          type="button"
                                          onClick={(event) => {
                                            event.preventDefault();
                                            removeStage(index, stageIndex);
                                          }}
                                          className="rounded-lg bg-red-700 px-3 py-2 text-sm font-bold text-white"
                                        >
                                          Usuń Stage
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                </summary>

                                <div className="space-y-5 border-t border-zinc-800 p-4">
                                  <div className="grid gap-4 md:grid-cols-2">
                                    <label>
                                      <span className="mb-2 block font-semibold text-white">Nazwa Stage</span>
                                      <input
                                        id={`discipline-${index}-stage-${stageIndex}-name`}
                                        value={stage.name}
                                        onChange={(event) => updateStageField(index, stageIndex, "name", event.target.value)}
                                        className={requiredFieldClass(hasText(stage.name))}
                                      />
                                    </label>

                                    <label>
                                      <span className="mb-2 block font-semibold text-white">Numer Stage</span>
                                      <input
                                        type="number"
                                        min="1"
                                        value={stage.stage_number}
                                        onChange={(event) => updateStageField(index, stageIndex, "stage_number", Number(event.target.value))}
                                        className={requiredFieldClass(Number(stage.stage_number) > 0)}
                                      />
                                    </label>
                                  </div>

                                  <div>
                                    <p className="mb-2 font-semibold text-white">Typ Stage</p>
                                    <div className="grid gap-2 md:grid-cols-5">
                                      {stageTypeOptions.map((option) => (
                                        <label
                                          key={option.value}
                                          title={option.title}
                                          className={`rounded-lg border px-3 py-3 text-sm font-bold ${
                                            stage.stage_type === option.value
                                              ? "border-emerald-500 bg-emerald-900/50 text-white"
                                              : "border-zinc-700 bg-zinc-900 text-gray-300"
                                          }`}
                                        >
                                          <input
                                            type="radio"
                                            className="sr-only"
                                            checked={stage.stage_type === option.value}
                                            onChange={() => updateStageField(index, stageIndex, "stage_type", option.value)}
                                          />
                                          {option.label}
                                        </label>
                                      ))}
                                    </div>
                                  </div>

                                  <div className="grid gap-4 md:grid-cols-2">
                                    <textarea
                                      value={stage.briefing}
                                      onChange={(event) => updateStageField(index, stageIndex, "briefing", event.target.value)}
                                      placeholder="Opis przebiegu toru / briefing"
                                      className="min-h-28 rounded-xl border border-zinc-700 bg-zinc-900 p-4 text-white"
                                    />
                                    <textarea
                                      value={stage.notes}
                                      onChange={(event) => updateStageField(index, stageIndex, "notes", event.target.value)}
                                      placeholder="Uwagi dla zawodników"
                                      className="min-h-28 rounded-xl border border-zinc-700 bg-zinc-900 p-4 text-white"
                                    />
                                  </div>

                                  <div className="grid gap-4 md:grid-cols-2">
                                    {paperTargetFieldOptions.map(([field, label]) => {
                                      const targetValue = Number(stage[field] || 0);
                                      const scoredPaperTarget = scoredPaperTargetStageFields.has(field);
                                      const showShotsPerTarget = scoredPaperTarget && targetValue > 0;
                                      const shotsPerTargetFieldId = firstActiveScoredPaperTargetField(stage) === field
                                        ? `discipline-${index}-stage-${stageIndex}-paper-required-hits`
                                        : undefined;

                                      return (
                                        <div
                                          key={field}
                                          className={`grid gap-4 ${
                                            showShotsPerTarget ? "md:col-span-2 md:grid-cols-2" : ""
                                          }`}
                                        >
                                          <label>
                                            <span className="mb-2 block text-sm font-semibold text-white">{label}</span>
                                            <input
                                              id={field === "paper_targets" ? `discipline-${index}-stage-${stageIndex}-paper-targets` : undefined}
                                              type="number"
                                              min="0"
                                              value={String(stage[field] || "")}
                                              onChange={(event) => updateStageField(
                                                index,
                                                stageIndex,
                                                field,
                                                Number(event.target.value) as never
                                              )}
                                              className={requiredFieldClass(stageHasScoredTarget(stage))}
                                            />
                                          </label>

                                          {showShotsPerTarget && (
                                            <label>
                                              <span className="mb-2 block text-sm font-semibold text-white">Strzały na tarczę</span>
                                              <input
                                                id={shotsPerTargetFieldId}
                                                type="number"
                                                min="1"
                                                value={stagePaperShotsPerTarget(stage) || ""}
                                                onChange={(event) => updateStageField(
                                                  index,
                                                  stageIndex,
                                                  "paper_required_hits",
                                                  stagePaperTargets(stage) * Math.max(Number(event.target.value || 0), 0) as never
                                                )}
                                                className={requiredFieldClass(stageRequiredPaperHits(stage) > 0)}
                                              />
                                            </label>
                                          )}
                                        </div>
                                      );
                                    })}
                                  </div>

                                  <div className="grid gap-4 md:grid-cols-2">
                                    {[
                                      ["poppers", "Poppery"],
                                      ["mini_poppers", "Mini poppery"],
                                      ["plates", "Plate"],
                                      ["mini_plates", "Mini plate"],
                                      ["steel_no_shoots", "No Shoot metalowe"],
                                    ].map(([field, label]) => (
                                      <label key={field}>
                                        <span className="mb-2 block text-sm font-semibold text-white">{label}</span>
                                        <input
                                          type="number"
                                          min="0"
                                          value={String(stage[field as keyof DynamicStage] || "")}
                                          onChange={(event) => updateStageField(
                                            index,
                                            stageIndex,
                                            field as keyof DynamicStage,
                                            Number(event.target.value) as never
                                          )}
                                          className={requiredFieldClass(stageHasScoredTarget(stage))}
                                        />
                                      </label>
                                    ))}
                                  </div>

                                  <div className="grid gap-4 md:grid-cols-4">
                                    {[
                                      ["popper_points", "Pkt popper"],
                                      ["mini_popper_points", "Pkt mini popper"],
                                      ["plate_points", "Pkt plate"],
                                      ["mini_plate_points", "Pkt mini plate"],
                                    ].map(([field, label]) => (
                                      <label key={field}>
                                        <span className="mb-2 block text-sm font-semibold text-white">{label}</span>
                                        <input
                                          type="number"
                                          min="0"
                                          value={String(stage[field as keyof DynamicStage] ?? 5)}
                                          onChange={(event) => updateStageField(
                                            index,
                                            stageIndex,
                                            field as keyof DynamicStage,
                                            Number(event.target.value) as never
                                          )}
                                          className="w-full rounded-xl border border-zinc-700 bg-zinc-900 p-4 text-white"
                                        />
                                      </label>
                                    ))}
                                  </div>

                                  <div className="grid gap-4 md:grid-cols-2">
                                    <label>
                                      <span className="mb-2 block text-sm font-semibold text-white">Minimalna liczba strzałów</span>
                                      <input
                                        type="number"
                                        min="0"
                                        value={stage.min_rounds || ""}
                                        placeholder={String(stageComputedMinRounds(stage))}
                                        onChange={(event) => updateStageField(index, stageIndex, "min_rounds", Number(event.target.value))}
                                        className="w-full rounded-xl border border-zinc-700 bg-zinc-900 p-4 text-white"
                                      />
                                    </label>
                                    <div className={requiredContainerClass(true)}>
                                      <p className="text-sm font-bold text-emerald-100">Maks. punkty Stage</p>
                                      <p className="mt-1 text-2xl font-black">{maxPoints}</p>
                                    </div>
                                  </div>

                                  <p className="text-sm text-gray-300">Zaznacz kary używane w sędziowaniu i wpisz ich wartość punktową. Odznaczenie ustawia wartość na 0.</p>
                                  <div className="grid gap-4 md:grid-cols-3">
                                    {[
                                      ["penalty_miss", "Miss"],
                                      ["penalty_no_shoot", "No Shoot"],
                                      ["penalty_procedural", "Procedural"],
                                      ["penalty_ftsa", "FTSA"],
                                      ["penalty_extra_shot", "Extra Shot"],
                                      ["penalty_extra_hit", "Extra Hit"],
                                    ].map(([field, label]) => {
                                      const value = String(stage[field as keyof DynamicStage] ?? "0");
                                      const enabled = Number(value.replace(",", ".")) !== 0;
                                      return (
                                        <div key={field}>
                                          <label className="mb-2 flex items-center gap-2 text-sm font-semibold text-white">
                                            <input
                                              type="checkbox"
                                              checked={enabled}
                                              onChange={(event) => updateStageField(
                                                index, stageIndex, field as keyof DynamicStage,
                                                (event.target.checked ? "-10" : "0") as never
                                              )}
                                            />
                                            {label}
                                          </label>
                                          <input
                                            type="number"
                                            step="1"
                                            aria-label={`Wartość kary ${label}`}
                                            value={value}
                                            onChange={(event) => updateStageField(
                                              index, stageIndex, field as keyof DynamicStage,
                                              event.target.value as never
                                            )}
                                            className={requiredFieldClass(hasText(value))}
                                          />
                                        </div>
                                      );
                                    })}
                                  </div>

                                  <div className="grid gap-4 md:grid-cols-2">
                                    <label>
                                      <span className="mb-2 block text-sm font-semibold text-white">Kara własna - nazwa</span>
                                      <input
                                        value={stage.custom_penalties[0]?.name || ""}
                                        onChange={(event) => {
                                          const customPenalties = [...stage.custom_penalties];
                                          customPenalties[0] = {
                                            name: event.target.value,
                                            value: customPenalties[0]?.value || "-10",
                                          };
                                          updateStageField(index, stageIndex, "custom_penalties", customPenalties);
                                        }}
                                        className="w-full rounded-xl border border-zinc-700 bg-zinc-900 p-4 text-white"
                                      />
                                    </label>
                                    <div>
                                      <label className="mb-2 flex items-center gap-2 text-sm font-semibold text-white">
                                        <input
                                          type="checkbox"
                                          checked={Number(stage.custom_penalties[0]?.value ?? "0") !== 0}
                                          onChange={(event) => {
                                            const customPenalties = [...stage.custom_penalties];
                                            customPenalties[0] = {
                                              name: customPenalties[0]?.name || "",
                                              value: event.target.checked ? "-10" : "0",
                                            };
                                            updateStageField(index, stageIndex, "custom_penalties", customPenalties);
                                          }}
                                        />
                                        Kara własna
                                      </label>
                                      <input
                                        type="number"
                                        step="1"
                                        aria-label="Wartość kary własnej"
                                        value={stage.custom_penalties[0]?.value || "-10"}
                                        onChange={(event) => {
                                          const customPenalties = [...stage.custom_penalties];
                                          customPenalties[0] = {
                                            name: customPenalties[0]?.name || "",
                                            value: event.target.value,
                                          };
                                          updateStageField(index, stageIndex, "custom_penalties", customPenalties);
                                        }}
                                        className="w-full rounded-xl border border-zinc-700 bg-zinc-900 p-4 text-white"
                                      />
                                    </div>
                                  </div>
                                </div>
                              </details>
                            );
                          })}
                        </div>
                      </section>
                    )}

                    <div className={`grid gap-4 ${trapDiscipline ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
                      <div>
                        <p className="text-white font-semibold mb-3">
                          Typ amunicji
                        </p>

                        <select
                          id={`discipline-${index}-ammo-type`}
                          value={discipline.ammo_type}
                          onChange={(e) => {

                            const updated = [...disciplines];

                            updated[index].ammo_type = e.target.value;

                            setDisciplines(updated);

                          }}
                          aria-invalid={!hasText(discipline.ammo_type)}
                          required
                          className={requiredFieldClass(hasText(discipline.ammo_type))}
                        >
                          <option value="" disabled>
                            Wybierz typ amunicji
                          </option>

                          {ammoTypes.map((ammoType) => (
                            <option key={ammoType} value={ammoType}>
                              {ammoType}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <p className="text-white font-semibold mb-3">
                          Cena za sztukę
                        </p>

                        <input
                          id={`discipline-${index}-ammo-price`}
                          type="number"
                          step="0.01"
                          min="0"
                            placeholder="Cena za sztukę *"
                          value={discipline.ammo_price}
                          onChange={(e) => {

                            const updated = [...disciplines];

                            updated[index].ammo_price = e.target.value;

                            setDisciplines(updated);

                          }}
                          aria-invalid={!isNonNegativeNumber(discipline.ammo_price)}
                          required
                          className={requiredFieldClass(isNonNegativeNumber(discipline.ammo_price))}
                        />
                      </div>

                      {trapDiscipline && (
                        <div>
                          <p className="text-white font-semibold mb-3">
                            Cena za 1 rzutek
                          </p>

                          <input
                            id={`discipline-${index}-clay-price`}
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder="Cena za rzutek *"
                            value={discipline.clay_price}
                            onChange={(e) => {

                              const updated = [...disciplines];

                              updated[index].clay_price = e.target.value;

                              setDisciplines(updated);

                            }}
                            aria-invalid={!isNonNegativeNumber(discipline.clay_price)}
                            required
                            className={requiredFieldClass(isNonNegativeNumber(discipline.clay_price))}
                          />
                        </div>
                      )}
                    </div>

                    <div>

                      {!entryFee && (
                        <div className="mb-5">
                          <p className="text-white font-semibold mb-3">
                            Cena przystąpienia do konkurencji
                          </p>

                          <input
                            id={`discipline-${index}-entry-fee`}
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder="Cena konkurencji *"
                            value={discipline.entry_fee}
                            onChange={(e) => {

                              const updated = [...disciplines];

                              updated[index].entry_fee = e.target.value;

                              setDisciplines(updated);

                            }}
                            aria-invalid={!isNonNegativeNumber(discipline.entry_fee)}
                            required
                            className={requiredFieldClass(isNonNegativeNumber(discipline.entry_fee))}
                          />
                        </div>
                      )}

                      {!trapDiscipline && !dynamicStageDiscipline && !practicalShotgunDiscipline && (
                        <>
                          <label className="mb-3 block font-semibold text-white" htmlFor={`discipline-${index}-scoring`}>
                            Sposób zapisu wyniku
                          </label>
                          <select
                            id={`discipline-${index}-scoring`}
                            value={discipline.scoring_type}
                            onChange={(event) => {
                              const updated = [...disciplines];
                              updated[index].scoring_type = event.target.value;
                              if (event.target.value === "factor") {
                                updated[index].one_hand_bonus_enabled = false;
                              }
                              setDisciplines(updated);
                            }}
                            className="w-full rounded-xl border border-zinc-700 bg-zinc-800 p-4 text-white"
                          >
                            <option value="points">Punkty</option>
                            <option value="factor">Faktor</option>
                          </select>
                          {discipline.scoring_type === "factor" && (
                            <p className="mt-2 text-sm leading-6 text-gray-300">
                              W wynikach zawodów pozostaje faktor. Do rankingu trafiają punkty:
                              najlepszy faktor w konkurencji daje 100 pkt, a pozostałe proporcjonalnie.
                            </p>
                          )}
                          <p className="text-white font-semibold mb-3">
                            Liczba wszystkich strzałów: ocenianych i próbnych
                          </p>

                          <input
                            id={`discipline-${index}-shots`}
                            type="number"
                            min="1"
                            step="1"
                            placeholder="Liczba strzałów *"
                            value={
                              discipline.shots_count === 0
                                ? ""
                                : discipline.shots_count
                            }
                            onChange={(e) => {

                              const updated = [...disciplines];

                              updated[index].shots_count = Number(e.target.value);

                              setDisciplines(updated);

                            }}
                            aria-invalid={!isPositiveNumber(discipline.shots_count)}
                            required
                            className={requiredFieldClass(isPositiveNumber(discipline.shots_count))}
                          />

                          {discipline.scoring_type !== "factor" && (
                            <label className="mt-4 flex items-start gap-3 rounded-xl border border-zinc-700 bg-zinc-900 p-4 text-white">
                              <input
                                type="checkbox"
                                checked={discipline.one_hand_bonus_enabled}
                                onChange={(event) => {
                                  const updated = [...disciplines];
                                  updated[index].one_hand_bonus_enabled = event.target.checked;
                                  setDisciplines(updated);
                                }}
                                className="mt-1 h-5 w-5"
                              />
                              <span>
                                <span className="block font-black">
                                  Bonus za strzelanie z jednej ręki +5 pkt
                                </span>
                                <span className="mt-1 block text-sm leading-6 text-gray-300">
                                  Na karcie sędziowania pojawi się opcja zaznaczenia próby jedną ręką.
                                  System doliczy 5 punktów do wpisanego wyniku.
                                </span>
                              </span>
                            </label>
                          )}
                        </>
                      )}

                    </div>

                  </div>
                  <button type="button" onClick={() => finishSection(index)} className="mt-6 rounded-xl bg-emerald-700 px-5 py-3 font-bold text-white hover:bg-emerald-600">Gotowe — zwiń konkurencję</button>
                  </div>
                  {!(disciplineOpen[index] ?? true) && <div className="flex items-center gap-3 px-6 py-3"><button type="button" onClick={() => handleSaveCompetition(index)} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-600">Zapisz</button>{sectionSaveStatus?.scope === index && <span role="status" className="text-sm text-gray-200">{sectionSaveStatus.text}</span>}</div>}
                </div>

                  );
                })}

              </div>
            )}

            {!isTrainingForm && <button type="button" onClick={() => handleToggleForm("competition")} disabled={loading} className="ui-button mt-6 w-full md:w-auto bg-green-700 hover:bg-green-600 text-white px-6 py-4 rounded-2xl font-bold transition">Zamknij</button>}

            {isTrainingForm && <button
              onClick={() => handleSaveCompetition()}
              disabled={loading}
              className="w-full mt-4 bg-green-700 hover:bg-green-600 disabled:opacity-50 text-white py-4 rounded-xl font-bold transition"
            >
              {loading
                ? "Zapisywanie..."
                : editingCompetitionId
                  ? "Zapisz zmiany"
                  : eventLabels.submitCreate}
            </button>}
            </fieldset>

            {isTrainingForm && message && (
              <p className="text-center text-white font-medium mt-4">
                {message}
              </p>
            )}

          </div>

        )}

        {!showCreateForm && (
          <>
            {message && (
              <div className="mb-4 rounded-xl border border-yellow-300 bg-yellow-50 px-4 py-3 font-semibold text-yellow-900 dark:border-yellow-700 dark:bg-yellow-950/40 dark:text-yellow-100">
                {message}
              </div>
            )}

            <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <input
                value={competitionNameFilter}
                onChange={(event) => setCompetitionNameFilter(event.target.value)}
                placeholder="Filtruj po nazwie zawodów"
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-950 placeholder:text-zinc-500 focus:border-green-700 focus:outline-none dark:border-zinc-700 dark:bg-zinc-800 dark:text-white dark:placeholder:text-gray-500 md:w-80"
              />

              <span className="ui-button w-full rounded-lg bg-zinc-100 px-4 py-2 text-sm font-bold text-zinc-800 dark:bg-zinc-800 dark:text-gray-200 md:w-auto">
                Data {activeTab === "history" ? "↓" : "↑"}
              </span>
            </div>

            {visibleCompetitions.length === 0 ? (
              <div className="rounded-2xl border border-zinc-200 bg-white p-6 text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-gray-300">
                {competitionNameFilter.trim()
                  ? "Brak zawodów pasujących do filtra."
                  : activeTab === "history"
                    ? "Nie masz jeszcze zakończonych zawodów."
                    : "Nie masz jeszcze aktualnych zawodów."}
              </div>
            ) : (
              <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
                <div className="hidden grid-cols-[1.5fr_0.7fr_1fr_1.5fr] gap-4 border-b border-zinc-200 bg-zinc-50 px-4 py-3 text-xs font-bold uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950/50 dark:text-gray-400 lg:grid">
                  <p>Nazwa Wydarzenia</p>
                  <p>Data {activeTab === "history" ? "↓" : "↑"}</p>
                  <p>Lokalizacja</p>
                  <p aria-hidden="true" />
                </div>

                {visibleCompetitions.map((competition) => {
                  const isTrainingEvent = competition.event_type === "training";
                  const shootersCount = competition.shooters_count || competition.participants?.length || 0;
                  const missingMinParticipants = competition.min_participants
                    ? Math.max(competition.min_participants - shootersCount, 0)
                    : 0;
                  const missingJudgesCount = competition.missing_judge_disciplines?.length || 0;
                  const canStartByDate = testMode || isCompetitionDateReached(competition.date);
                  const startBlockedByMinParticipants = Boolean(
                    competition.min_participants && missingMinParticipants > 0
                  );
                  const canCancelPublishedEvent = !testMode && Boolean(
                    competition.status === "published"
                    && shootersCount > 0
                  );
                  const canDeleteCompetition = !(
                    competition.status === "published"
                    && shootersCount > 0
                  );
                  const startDisabled = !canStartByDate
                    || missingJudgesCount > 0
                    || startBlockedByMinParticipants;
                  const startTitle = missingJudgesCount > 0
                    ? `Przypisz sędziego do: ${competition.missing_judge_disciplines?.join(", ")}`
                    : startBlockedByMinParticipants
                      ? `Brakuje jeszcze ${missingMinParticipants} zawodników do minimalnej liczby zapisanych`
                      : canStartByDate
                        ? ""
                        : "Zawody można rozpocząć najwcześniej w dniu zawodów";

                  return (
                  <div
                    key={competition.id}
                    className="relative isolate grid gap-4 overflow-hidden border-b border-zinc-200 px-4 py-4 text-sm last:border-b-0 dark:border-zinc-800 lg:grid-cols-[1.5fr_0.7fr_1fr_1.5fr] lg:items-center"
                  >
                    <div className="relative z-10 min-w-0">
                      <div className="mb-2 flex flex-wrap gap-2">
                        {isTrainingEvent && (
                          <span className="rounded-full bg-blue-100 px-3 py-1 text-xs font-bold text-blue-800 dark:bg-blue-950/50 dark:text-blue-200">
                            Szkolenie
                          </span>
                        )}

                        <span className="rounded-full bg-yellow-100 px-3 py-1 text-xs font-bold text-yellow-800">
                          {getCompetitionStatusLabel(competition.status)}
                        </span>

                        <span className="rounded-full bg-zinc-100 px-3 py-1 text-xs font-bold text-zinc-700 dark:bg-zinc-800 dark:text-gray-200">
                          {isTrainingEvent ? "Bloki" : "Dyscypliny"}: {competition.disciplines_count}
                        </span>

                        {competition.pzss_license_calendar && (
                          <span className="rounded-full bg-red-700 px-3 py-1 text-xs font-bold text-white">
                            Zawody z kalendarza PZSS do przedłużenia licencji
                          </span>
                        )}
                      </div>

                      <p className="truncate text-base font-bold text-zinc-950 dark:text-white">
                        {testMode ? <TestEventName name={competition.name} expiresAt={competition.expires_at} /> : competition.name}
                      </p>

                      <p className="mt-1 text-xs text-zinc-600 dark:text-gray-400">
                        {isTrainingEvent ? "Uczestnicy" : "Zawodnicy"}: {shootersCount}
                        {competition.participant_limit
                          ? `/${competition.participant_limit}`
                          : " / Bez limitu"}
                      </p>

                      {competition.min_participants && (
                        <p className="mt-1 text-xs font-semibold text-zinc-600 dark:text-gray-400">
                          Minimum do odbycia {isTrainingEvent ? "szkolenia" : "zawodów"}: {shootersCount}/{competition.min_participants}
                          {missingMinParticipants > 0
                            ? `, brakuje ${missingMinParticipants}`
                            : ", próg spełniony"}
                        </p>
                      )}

                      {missingJudgesCount > 0 && competition.status === "published" && (
                        <p className="mt-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs font-bold text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200">
                          Nie można rozpocząć zawodów: brak przypisanego sędziego dla konkurencji: {competition.missing_judge_disciplines?.join(", ")}. Przypisz sędziego w szczegółach zawodów.
                        </p>
                      )}

                      {startBlockedByMinParticipants && competition.status === "published" && (
                        <p className="mt-2 rounded-lg border border-yellow-300 bg-yellow-50 px-3 py-2 text-xs font-bold text-yellow-900 dark:border-yellow-800 dark:bg-yellow-950/40 dark:text-yellow-100">
                          Nie można rozpocząć zawodów: brakuje jeszcze {missingMinParticipants} zawodników do minimalnej liczby zapisanych.
                        </p>
                      )}

                      {competition.status === "cancelled" && (
                        <p className="mt-2 rounded-lg border border-zinc-300 bg-zinc-50 px-3 py-2 text-xs font-bold text-zinc-800 dark:border-zinc-700 dark:bg-zinc-950/50 dark:text-gray-200">
                          {isTrainingEvent ? "Szkolenie zostało odwołane." : "Zawody zostały odwołane."}
                        </p>
                      )}

                      {(competition.organizer_full_name || competition.sponsors) && (
                        <p className="mt-1 truncate text-xs text-zinc-500 dark:text-gray-500">
                          {[competition.organizer_full_name, competition.sponsors ? `Sponsorzy: ${competition.sponsors}` : ""].filter(Boolean).join(" • ")}
                        </p>
                      )}
                    </div>

                    <p className="relative z-10 text-zinc-700 dark:text-gray-300">
                      {competition.date}
                    </p>

                    <p className="relative z-10 text-zinc-700 dark:text-gray-300">
                      {competition.location}
                    </p>

                    <div className="relative z-10 flex flex-wrap gap-2 lg:justify-end">
                      <button
                        type="button"
                        onClick={() => router.push(`/organizer/${competition.id}${testMode ? "?test=1" : adminClubQuery}`)}
                        className="ui-button bg-zinc-700 hover:bg-zinc-600 text-white px-4 py-2 rounded-xl font-semibold"
                      >
                        Szczegóły
                      </button>

                      {!isTrainingEvent && (
                        <button
                          type="button"
                          onClick={() => router.push(`/organizer/${competition.id}${testMode ? "?test=1" : adminClubQuery}#judges`)}
                          className="ui-button bg-emerald-800 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl font-semibold"
                        >
                          Sędziowie
                        </button>
                      )}

                      {!testMode && <button
                        type="button"
                        onClick={() => setCopyDialogCompetition(competition)}
                        disabled={copyingCompetitionId === competition.id}
                        className="ui-button bg-violet-700 hover:bg-violet-600 disabled:bg-gray-500 disabled:cursor-not-allowed text-white px-4 py-2 rounded-xl font-semibold"
                      >
                        {copyingCompetitionId === competition.id ? "Kopiuję..." : "Kopiuj"}
                      </button>}

                      {competition.status === "draft" && (
                        <button
                          type="button"
                          onClick={() => handleEditCompetition(competition)}
                          className="ui-button bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-xl font-semibold"
                        >
                          Edytuj
                        </button>
                      )}

                      {competition.status === "draft" && (
                        <button
                          type="button"
                          onClick={() => handleTogglePublication(competition)}
                          className="ui-button bg-green-700 hover:bg-green-600 text-white px-4 py-2 rounded-xl font-semibold"
                        >
                          Publikuj
                        </button>
                      )}

                      {competition.status === "published" && !hasShooterEntries(competition) && (
                        <button
                          type="button"
                          onClick={() => handleTogglePublication(competition)}
                          className="ui-button bg-orange-600 hover:bg-orange-500 text-white px-4 py-2 rounded-xl font-semibold"
                        >
                          Cofnij Publikację
                        </button>
                      )}

                      {competition.status === "published" && (
                        <button
                          type="button"
                          onClick={() => handleStartCompetition(competition)}
                          disabled={startDisabled}
                          title={startTitle}
                          className="ui-button bg-green-800 hover:bg-green-700 disabled:bg-gray-500 disabled:cursor-not-allowed text-white px-4 py-2 rounded-xl font-semibold"
                        >
                          Rozpocznij
                        </button>
                      )}

                      {canCancelPublishedEvent && (
                        <button
                          type="button"
                          onClick={() => openCancelCompetitionDialog(competition)}
                          disabled={cancellingCompetitionId === competition.id}
                          className="ui-button bg-red-800 hover:bg-red-700 disabled:bg-gray-500 disabled:cursor-not-allowed text-white px-4 py-2 rounded-xl font-semibold"
                        >
                          {cancellingCompetitionId === competition.id
                            ? "Odwołuję..."
                            : isTrainingEvent
                              ? "Odwołaj szkolenie"
                              : "Odwołaj zawody"}
                        </button>
                      )}

                      {competition.status === "started" && (
                        <button
                          type="button"
                          onClick={() => handleFinishCompetition(competition)}
                          className="ui-button bg-orange-700 hover:bg-orange-600 text-white px-4 py-2 rounded-xl font-semibold"
                        >
                          Zakończ
                        </button>
                      )}

                      {!testMode && canViewCompetitionResults(competition.status) && (
                        <button
                          type="button"
                          onClick={() => router.push(`/organizer/${competition.id}/results${adminClubQuery}`)}
                          className="ui-button bg-green-800 hover:bg-green-700 text-white px-4 py-2 rounded-xl font-semibold"
                        >
                          Wyniki
                        </button>
                      )}

                      {competition.status === "completed" && (!testMode || !isTrainingEvent) && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleDownloadResultsPdf(competition)}
                            disabled={resultsPdfDownloadingId === competition.id}
                            className="ui-button bg-blue-700 hover:bg-blue-600 disabled:bg-gray-500 disabled:cursor-not-allowed text-white px-4 py-2 rounded-xl font-semibold"
                          >
                            {resultsPdfDownloadingId === competition.id ? "Generuję..." : "PDF wyników"}
                          </button>

                          <button
                            type="button"
                            onClick={() => { setMessage(""); if (competition.has_pzss_communique) void handleDownloadPzssCommuniquesPdf(competition); else setPzssDialogCompetition(competition); }}
                            disabled={pzssPdfDownloadingId === competition.id}
                            className="ui-button bg-sky-700 hover:bg-sky-600 disabled:bg-gray-500 disabled:cursor-not-allowed text-white px-4 py-2 rounded-xl font-semibold"
                          >
                            {pzssPdfDownloadingId === competition.id ? "Przygotowuję..." : competition.has_pzss_communique ? "Pobierz Komunikaty PZSS" : "Komunikaty dla PZSS"}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDownloadResultsExcel(competition)}
                            disabled={resultsExcelDownloadingId === competition.id}
                            title="Pobierz czyste dane wyników — każda konkurencja w osobnym arkuszu"
                            className="ui-button bg-emerald-700 hover:bg-emerald-600 disabled:bg-gray-500 disabled:cursor-not-allowed text-white px-4 py-2 rounded-xl font-semibold"
                          >
                            {resultsExcelDownloadingId === competition.id ? "Generuję..." : "Excel wyników"}
                          </button>
                        </>
                      )}

                      {testMode ? (
                        <button type="button" onClick={() => handleDeleteCompetition(competition.id)} className="ui-button bg-red-700 hover:bg-red-600 text-white px-4 py-2 rounded-xl font-semibold">Usuń</button>
                      ) : competition.status !== "completed" && canDeleteCompetition ? (
                        <button
                          type="button"
                          onClick={() => handleDeleteCompetition(competition.id)}
                          disabled={competition.status === "started"}
                          className="ui-button bg-red-700 hover:bg-red-600 disabled:bg-gray-500 disabled:cursor-not-allowed text-white px-4 py-2 rounded-xl font-semibold"
                        >
                          Usuń
                        </button>
                      ) : null}
                    </div>
                  </div>
                  );
                })}
              </div>
            )}
          </>
        )}

      </div>

      {pzssDialogCompetition && <PzssOfficialsDialog competitionId={pzssDialogCompetition.id} isTest={Boolean(pzssDialogCompetition.is_test)} competitionName={pzssDialogCompetition.name} error={message} busy={pzssPdfDownloadingId !== null} onClose={() => setPzssDialogCompetition(null)} onSubmit={(officials) => handleDownloadPzssCommuniquesPdf(pzssDialogCompetition, officials)} />}

      {cancelDialogCompetition && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 px-4 py-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-competition-title"
        >
          <div className="w-full max-w-xl rounded-2xl border border-red-500/70 bg-zinc-950 p-6 text-white shadow-2xl">
            <h2 id="cancel-competition-title" className="text-2xl font-black text-red-200">
              Odwołać {cancelDialogCompetition.event_type === "training" ? "szkolenie" : "zawody"}?
            </h2>

            <p className="mt-4 text-base leading-7 text-gray-100">
              Ta akcja oznaczy {cancelDialogCompetition.event_type === "training" ? "szkolenie" : "zawody"} jako odwołane i wyśle powiadomienia push do zapisanych uczestników.
            </p>

            <div className="mt-3 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3">
              <p className="font-bold text-white">
                {cancelDialogCompetition.name}
              </p>
              <p className="mt-1 text-sm text-gray-300">
                Zapisani {cancelDialogCompetition.event_type === "training" ? "uczestnicy" : "zawodnicy"}: {cancelDialogCompetition.shooters_count || cancelDialogCompetition.participants?.length || 0}
                {cancelDialogCompetition.min_participants
                  ? `/${cancelDialogCompetition.min_participants}`
                  : ""}
              </p>
            </div>

            <label className="mt-5 block rounded-xl border border-zinc-700 bg-zinc-900 p-4 font-semibold text-white">
              <span className="block text-sm uppercase tracking-wide text-red-200">
                Powód odwołania
              </span>
              <textarea
                value={cancellationReason}
                onChange={(event) => setCancellationReason(event.target.value)}
                maxLength={220}
                rows={3}
                placeholder="Np. awaria strzelnicy, warunki pogodowe, decyzja organizatora"
                className="mt-3 w-full resize-none rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-base text-white outline-none transition placeholder:text-zinc-500 focus:border-red-400"
              />
              <span className="mt-2 block text-xs font-medium text-gray-400">
                Ten tekst pojawi się w powiadomieniu push dla zapisanych uczestników.
              </span>
            </label>

            <label className="mt-5 flex items-start gap-3 rounded-xl border border-zinc-700 bg-zinc-900 p-4 font-semibold text-white">
              <input
                type="checkbox"
                checked={notifyCancelledParticipants}
                onChange={(event) => setNotifyCancelledParticipants(event.target.checked)}
                className="mt-1 h-5 w-5"
              />
              <span>
                wyślij też email do zapisanych {cancelDialogCompetition.event_type === "training" ? "uczestników" : "zawodników"} o odwołaniu
              </span>
            </label>

            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => {
                  setCancelDialogCompetition(null);
                  setNotifyCancelledParticipants(false);
                  setCancellationReason("");
                }}
                disabled={cancellingCompetitionId === cancelDialogCompetition.id}
                className="ui-button rounded-xl bg-zinc-700 px-6 py-3 font-bold text-white transition hover:bg-zinc-600 disabled:cursor-not-allowed disabled:bg-gray-600"
              >
                Anuluj
              </button>

              <button
                type="button"
                onClick={handleCancelCompetition}
                disabled={cancellingCompetitionId === cancelDialogCompetition.id}
                className="ui-button rounded-xl bg-red-800 px-6 py-3 font-bold text-white transition hover:bg-red-700 disabled:cursor-wait disabled:bg-gray-600"
              >
                {cancellingCompetitionId === cancelDialogCompetition.id
                  ? "Odwołuję..."
                  : cancelDialogCompetition.event_type === "training"
                    ? "Odwołaj szkolenie"
                    : "Odwołaj zawody"}
              </button>
            </div>
          </div>
        </div>
      )}

      {copyDialogCompetition && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 px-4 py-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="copy-competition-title"
        >
          <div className="w-full max-w-xl rounded-2xl border border-violet-500/70 bg-zinc-950 p-6 text-white shadow-2xl">
            <h2 id="copy-competition-title" className="text-2xl font-black text-violet-200">
              Skopiować zawody?
            </h2>

            <p className="mt-4 text-base leading-7 text-gray-100">
              Zawody zostaną skopiowane jako szkic bez zawodników i wyników.
              Skopiowane zostaną konkurencje, opisy, logotypy i ustawienia zawodów.
            </p>

            <p className="mt-3 rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 font-bold text-white">
              {copyDialogCompetition.name}
            </p>

            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setCopyDialogCompetition(null)}
                disabled={copyingCompetitionId === copyDialogCompetition.id}
                className="ui-button rounded-xl bg-zinc-700 px-6 py-3 font-bold text-white transition hover:bg-zinc-600 disabled:cursor-not-allowed disabled:bg-gray-600"
              >
                NIE
              </button>

              <button
                type="button"
                onClick={handleCopyCompetition}
                disabled={copyingCompetitionId === copyDialogCompetition.id}
                className="ui-button rounded-xl bg-green-700 px-6 py-3 font-bold text-white transition hover:bg-green-600 disabled:cursor-not-allowed disabled:bg-gray-600"
              >
                {copyingCompetitionId === copyDialogCompetition.id ? "Kopiuję..." : "TAK"}
              </button>
            </div>
          </div>
        </div>
      )}

      {showDisciplineContact && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center bg-black/80 px-4 py-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="discipline-contact-title"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-emerald-500/60 bg-zinc-950 p-6 text-white shadow-2xl sm:p-8">
            <h2 id="discipline-contact-title" className="text-2xl font-black text-emerald-200 sm:text-3xl">
              Dodajmy Twoją konkurencję
            </h2>
            <p className="mt-4 leading-7 text-zinc-200">
              Nie znalazłeś tutaj swojej konkurencji albo uważasz, że jest źle skonfigurowana?
              To nie problem 🙂 Skontaktuj się z nami, a przygotujemy ją specjalnie dla Ciebie.
              Opisz dokładnie, czego potrzebujesz oraz w jaki sposób konkurencja powinna być
              sędziowana. Brakująca konkurencja pojawi się na tej liście, a o przebiegu prac
              będziesz informowany na bieżąco.
            </p>

            <a
              href="mailto:info@system-strzelecki.pl?subject=Nowa%20konkurencja%20w%20Systemie%20Strzeleckim"
              className="mt-6 inline-flex items-center rounded-xl bg-emerald-400 px-5 py-3 font-black text-emerald-950 transition hover:bg-emerald-300"
            >
              Napisz: info@system-strzelecki.pl
            </a>

            <div className="mt-6">
              <p className="mb-3 text-sm font-bold uppercase tracking-wider text-zinc-400">
                Lub skontaktuj się przez media społecznościowe
              </p>
              <SocialMediaIcons />
            </div>

            <div className="mt-7 flex justify-end">
              <button
                type="button"
                onClick={() => setShowDisciplineContact(false)}
                className="rounded-xl bg-zinc-800 px-6 py-3 font-bold text-white transition hover:bg-zinc-700"
              >
                Zamknij
              </button>
            </div>
          </div>
        </div>
      )}

      {premiumPublicationDialog && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 px-4 py-6">
          <div className="w-full max-w-xl rounded-2xl border border-amber-500/70 bg-zinc-950 p-6 text-white shadow-2xl">
            <h2 className="text-2xl font-black text-amber-200">
              Limit opublikowanych zawodów
            </h2>

            <p className="mt-4 whitespace-pre-line text-base leading-7 text-gray-100">
              {premiumPublicationDialog}
            </p>

            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setPremiumPublicationDialog("")}
                className="ui-button rounded-xl bg-green-700 px-6 py-3 font-bold text-white transition hover:bg-green-600"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}

    </main>
  );
}
