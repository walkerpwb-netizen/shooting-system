type DiscountCompetition = {
  name: string;
  organizer_full_name: string;
  club_discount_enabled: boolean;
  club_discount_scope: "competition" | "discipline";
  club_discount_amount: string;
  club_discount_clubs: string;
  club_discount_catalog_ids: number[];
};

export function manualClubDiscount(competition: DiscountCompetition, club: string, catalogId: string, disciplineCount: number, baseFee: number): number {
  const normalize = (value: string) => value.trim().toLowerCase();
  const namesValue = competition.club_discount_clubs || competition.organizer_full_name || "";
  let names: string[];
  try {
    const parsed: unknown = JSON.parse(namesValue);
    names = Array.isArray(parsed) ? parsed.filter((name): name is string => typeof name === "string") : namesValue.split(",");
  } catch {
    names = namesValue.split(",");
  }
  const ids = competition.club_discount_catalog_ids || [];
  const matches = ids.length
    ? Boolean(catalogId && catalogId !== "none" && ids.includes(Number(catalogId)))
    : Boolean(normalize(club) && names.some((name) => normalize(name) === normalize(club)));
  const amount = Number((competition.club_discount_amount || "0").replace(",", "."));
  const configured = competition.club_discount_enabled && matches && Number.isFinite(amount) && amount > 0
    ? Math.min(baseFee, amount * (competition.club_discount_scope === "discipline" ? disciplineCount : disciplineCount > 0 ? 1 : 0))
    : 0;
  if (configured > 0) return configured;
  return normalize(competition.name) === "ii puchar strzelnicy poronin" && normalize(club) === "kżr warka"
    ? Math.min(baseFee, disciplineCount * 10)
    : 0;
}
