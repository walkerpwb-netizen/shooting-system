import assert from "node:assert/strict";
import { test } from "node:test";
import { manualClubDiscount } from "../lib/manual-club-discount.ts";

const competition = {
  name: "Zawody",
  organizer_full_name: "Organizator",
  club_discount_enabled: true,
  club_discount_scope: "discipline",
  club_discount_amount: "10.00",
  club_discount_clubs: '["KŻR Warka"]',
  club_discount_catalog_ids: [246],
};

test("discount follows the selected catalog identity and is capped at the entry fee", () => {
  assert.equal(manualClubDiscount(competition, "KŻR Warka", "246", 2, 50), 20);
  assert.equal(manualClubDiscount(competition, "KŻR Warka", "246", 2, 15), 15);
  assert.equal(manualClubDiscount(competition, "KŻR Warka", "999", 2, 50), 0);
  assert.equal(manualClubDiscount(competition, "Brak", "none", 2, 50), 0);
});

test("competition discounts apply once and legacy discounts match the stored name", () => {
  const legacy = { ...competition, club_discount_scope: "competition", club_discount_catalog_ids: [], club_discount_clubs: "KŻR Warka" };
  assert.equal(manualClubDiscount(legacy, "kżr warka", "246", 2, 50), 10);
  assert.equal(manualClubDiscount(legacy, "Inny klub", "246", 2, 50), 0);
});

test("the historical Poronin rule remains available", () => {
  const legacy = { ...competition, name: "II PUCHAR STRZELNICY PORONIN", club_discount_enabled: false, club_discount_catalog_ids: [] };
  assert.equal(manualClubDiscount(legacy, "KŻR Warka", "246", 2, 50), 20);
});
