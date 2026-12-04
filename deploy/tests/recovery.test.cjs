const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");

const script = readFileSync(join(__dirname, "../maintenance/recovery.js"), "utf8");
const flush = () => new Promise(setImmediate);

async function run(initialStatus, { offline = false, hidden = false, pathname = "/profile", clockSkew = 0 } = {}) {
  let elapsed = 0;
  let status = initialStatus;
  let disconnected = offline;
  const intervals = {};
  const calls = { fetch: 0, reload: 0, replace: [], listeners: {} };
  const elements = Object.fromEntries(["retry", "status", "countdown-panel", "countdown", "end-time"].map((id) => [id, { hidden: true, textContent: "", addEventListener: (name, handler) => { calls.listeners[name] = handler; } }]));
  class DeviceDate extends Date {
    static now() { return 1000000 + elapsed + clockSkew; }
  }
  vm.runInNewContext(script, {
    AbortSignal,
    Date: DeviceDate,
    performance: { now: () => elapsed },
    fetch: async () => {
      calls.fetch++;
      if (disconnected) throw new Error("offline");
      return { ok: true, json: async () => typeof status === "function" ? status(elapsed) : status };
    },
    document: {
      visibilityState: hidden ? "hidden" : "visible",
      getElementById: (id) => elements[id],
      addEventListener: () => {},
    },
    window: {
      location: { pathname, href: `https://system-strzelecki.pl${pathname}`, reload: () => calls.reload++, replace: (path) => calls.replace.push(path) },
      addEventListener: () => {},
      setInterval: (handler, delay) => { intervals[delay] = handler; },
    },
  });
  await flush();
  return {
    ...calls,
    calls,
    elements,
    setStatus: (next) => { status = next; },
    setOffline: (next) => { disconnected = next; },
    advance: async (milliseconds) => { elapsed += milliseconds; intervals[1000](); await flush(); },
    poll: async () => { await intervals[10000](); await flush(); },
  };
}

const timed = (expiresAt = 4600) => (elapsed) => ({ restricted: 1, expires_at: expiresAt, server_time: 1000 + elapsed / 1000 });

test("stays on maintenance screen while restricted", async () => {
  const result = await run({ restricted: 1 });
  assert.equal(result.reload, 0);
  assert.equal(result.fetch, 1);
});

test("returns automatically to the original page once accessible", async () => {
  assert.deepEqual((await run({ restricted: 0 })).replace, ["https://system-strzelecki.pl/profile"]);
});

test("does not reload on network failure or malformed status", async () => {
  assert.equal((await run({}, { offline: true })).reload, 0);
  const malformed = await run({ restricted: 1, expires_at: "not a number", server_time: 1000 });
  assert.equal(malformed.reload, 0);
  assert.equal(malformed.elements["countdown-panel"].hidden, true);
});

test("does not poll while the app is hidden", async () => {
  assert.equal((await run({}, { hidden: true })).fetch, 0);
});

test("API documents return to the home page with a GET navigation", async () => {
  const result = await run({ restricted: 0 }, { pathname: "/api/premium/example" });
  assert.deepEqual(result.replace, ["/"]);
  assert.equal(result.reload, 0);
});

test("counts down each second from 60:00 using the server clock", async () => {
  const result = await run(timed());
  assert.equal(result.elements["countdown-panel"].hidden, false);
  assert.equal(result.elements.countdown.textContent, "60:00");
  await result.advance(1000);
  assert.equal(result.elements.countdown.textContent, "59:59");
  await result.advance(59000);
  assert.equal(result.elements.countdown.textContent, "59:00");
  assert.match(result.elements["end-time"].textContent, /Powrót o/);
});

test("refresh and a wrong device clock cannot reset the shared countdown", async () => {
  const result = await run({ restricted: 1, expires_at: 4600, server_time: 2800 }, { clockSkew: 1000000000000 });
  assert.equal(result.elements.countdown.textContent, "30:00");
  await result.advance(60000);
  assert.equal(result.elements.countdown.textContent, "29:00");
});

test("at zero waits for server confirmation and never displays a negative time", async () => {
  const result = await run(timed(1060));
  await result.advance(60000);
  assert.equal(result.elements.countdown.textContent, "00:00");
  assert.match(result.elements.status.textContent, /Przywracamy/);
  assert.deepEqual(result.calls.replace, []);
  result.setStatus({ restricted: 0, expires_at: 0 });
  await result.advance(1000);
  assert.deepEqual(result.calls.replace, ["https://system-strzelecki.pl/profile"]);
});

test("manual off returns before countdown ends and only navigates once", async () => {
  const result = await run(timed());
  result.setStatus({ restricted: 0 });
  await result.poll();
  await result.poll();
  assert.equal(result.calls.replace.length, 1);
});

test("a new maintenance deadline updates the visible countdown", async () => {
  const result = await run(timed(1060));
  await result.advance(30000);
  assert.equal(result.elements.countdown.textContent, "00:30");
  result.setStatus(timed(1630));
  await result.poll();
  assert.equal(result.elements.countdown.textContent, "10:00");
});

test("network failure at zero keeps the page until connectivity returns", async () => {
  const result = await run(timed(1060));
  result.setOffline(true);
  await result.advance(61000);
  assert.equal(result.elements.countdown.textContent, "00:00");
  assert.deepEqual(result.calls.replace, []);
  result.setOffline(false);
  result.setStatus({ restricted: 0 });
  await result.advance(1000);
  assert.equal(result.calls.replace.length, 1);
});
