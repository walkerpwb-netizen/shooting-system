import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import postcss from "postcss";

const css = postcss.parse(readFileSync(new URL("../app/globals.css", import.meta.url), "utf8"));

function declaration(selectorPart, property) {
  let value;
  css.walkRules((rule) => {
    if (!rule.selector.includes(".organizer-test-mode") || !rule.selector.includes(selectorPart)) return;
    rule.walkDecls(property, (decl) => { value = decl.value; });
  });
  assert.ok(value, `Brak ${property} dla ${selectorPart}`);
  return value;
}

function luminance(hex) {
  const channels = hex.match(/[\da-f]{2}/gi).map((part) => {
    const channel = parseInt(part, 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function contrast(first, second) {
  const [dark, light] = [luminance(first), luminance(second)].sort((a, b) => a - b);
  return (light + 0.05) / (dark + 0.05);
}

test("test mode messages, badges and placeholders remain readable", () => {
  for (const background of [".bg-red-50", ".bg-yellow-50", ".bg-blue-50", ".bg-green-50", ".bg-zinc-50"]) {
    const color = declaration(background, "color");
    const fill = declaration(background, "background-color");
    assert.ok(contrast(color, fill) >= 4.5, `${background} ma zbyt mały kontrast`);
  }
  const hint = declaration("::placeholder", "color");
  for (const fill of [declaration(":is(input, textarea, select)", "background-color"), declaration(".bg-zinc-50", "background-color")]) {
    assert.ok(contrast(hint, fill) >= 4.5, "Podpowiedź pola ma zbyt mały kontrast");
  }
});
