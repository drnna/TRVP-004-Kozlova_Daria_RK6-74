import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
test("Касса с отдельной тестовой БД", async (t) => {
  const server = spawn(process.execPath, ["server.js"], {
    env: { ...process.env, PORT: "3189", CINEMA_MODE: "test" },
  });
  t.after(() => server.kill());
  await Promise.race([
    once(server.stdout, "data"),
    once(server, "exit").then(() => {
      throw Error("Проверьте доступ к MySQL и базе trvp004test");
    }),
  ]);
  const api = "http://127.0.0.1:3189/api";
  const init = await (await fetch(api)).json();
  async function send(path, body, ok = true) {
    const res = await fetch(api + "/" + path, {
      method: !body ? "DELETE" : path.includes("/") ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    assert.equal(res.ok, ok, data.error || path);
    return data;
  }
  const s = { film: "Мир", hall: "C", start: "2035-09-10T23:00", minutes: 100 };
  const created = await send("shows", s);
  const id = created.shows.find((x) => x.film === s.film).id;
  await send("shows", { ...s, start: "2035-09-11T00:54" }, false);
  const extra = await send("shows", { ...s, start: "2035-09-11T00:55" });
  await send("shows/" + id, { ...s, minutes: 101 }, false);
  await send("shows/" + id, { ...s, minutes: 99 });
  const b = { person: "Иванов Иван Олегович", qty: 3, show: "S101" };
  await send("bookings", b);
  const merged = await send("bookings", {
    ...b,
    person: "  иванов   Иван Олегович ",
  });
  const last = merged.bookings.at(-1);
  assert.equal(merged.bookings.length, init.bookings.length + 1);
  assert.equal(last.qty, 6);
  await send("bookings", b, false);
  await send("bookings", { ...b, qty: 1.5 }, false);
  await send("shows/S101", { ...init.shows[0], hall: "C" }, false);
  const path = "bookings/" + last.id;
  await send(path, { ...b, show: "S102" }, false);
  await send(path, { ...b, show: "S104", qty: 4 }, false);
  const moved = await send(path, { ...b, show: "S104" });
  assert.equal(moved.bookings.find((x) => x.id === last.id).show, "S104");
  await send("bookings", { ...b, show: "S104", person: "Иван", qty: 1 }, false);
  await send(path);
  await send("bookings", { ...b, show: id });
  const final = await send("shows/" + id);
  await send(
    "shows/" + extra.shows.find((x) => x.start === "2035-09-11T00:55").id,
  );
  assert.deepEqual(final.bookings, init.bookings);
});
