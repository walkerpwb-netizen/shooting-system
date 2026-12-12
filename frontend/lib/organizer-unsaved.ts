type SavedForm = { event: string; disciplines: Map<number, string> };
type IdentifiedDiscipline = { id?: number };

export function disciplineSnapshot(discipline: IdentifiedDiscipline, index: number) {
  const { id: _id, ...fields } = discipline;
  void _id;
  return JSON.stringify({ ...fields, position: index });
}

export function hasUnsavedOrganizerChanges(
  saved: SavedForm | null,
  event: string,
  disciplines: IdentifiedDiscipline[],
) {
  return !saved || saved.event !== event || disciplines.some((discipline, index) =>
    !discipline.id || saved.disciplines.get(discipline.id) !== disciplineSnapshot(discipline, index)
  );
}
