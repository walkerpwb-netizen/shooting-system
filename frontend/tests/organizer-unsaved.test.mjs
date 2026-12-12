import assert from "node:assert/strict";
import test from "node:test";
import { disciplineSnapshot, hasUnsavedOrganizerChanges } from "../lib/organizer-unsaved.ts";

test("closing checks event and each saved or new discipline", () => {
  const first = { id: 1, name: "Pistolet", stages: [{ name: "Tor 1" }] };
  const second = { id: 2, name: "Karabin", stages: [] };
  const saved = { event: "saved", disciplines: new Map([
    [1, disciplineSnapshot(first, 0)],
    [2, disciplineSnapshot(second, 1)],
  ]) };

  assert.equal(hasUnsavedOrganizerChanges(saved, "saved", [first, second]), false);
  assert.equal(hasUnsavedOrganizerChanges(saved, "changed", [first, second]), true);
  assert.equal(hasUnsavedOrganizerChanges(saved, "saved", [{ ...first, stages: [{ name: "Zmieniony" }] }, second]), true);
  assert.equal(hasUnsavedOrganizerChanges(saved, "saved", [first, second, { name: "Nowa" }]), true);
  assert.equal(hasUnsavedOrganizerChanges(saved, "saved", [second, first]), true);
  assert.equal(hasUnsavedOrganizerChanges(saved, "saved", [first]), false);
  assert.equal(hasUnsavedOrganizerChanges(null, "saved", []), true);
});

test("saving one discipline leaves another edited discipline unsaved", () => {
  const first = { id: 1, name: "Pierwsza" };
  const second = { id: 2, name: "Druga" };
  const saved = { event: "saved", disciplines: new Map([
    [1, disciplineSnapshot(first, 0)],
    [2, disciplineSnapshot(second, 1)],
  ]) };
  const changedFirst = { ...first, name: "Zmieniona pierwsza" };
  const changedSecond = { ...second, name: "Zmieniona druga" };
  saved.disciplines.set(1, disciplineSnapshot(changedFirst, 0));
  assert.equal(hasUnsavedOrganizerChanges(saved, "saved", [changedFirst, changedSecond]), true);
  saved.disciplines.set(2, disciplineSnapshot(changedSecond, 1));
  assert.equal(hasUnsavedOrganizerChanges(saved, "saved", [changedFirst, changedSecond]), false);
});
