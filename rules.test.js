import { test } from "node:test";
import assert from "node:assert/strict";
import { change } from "./rules.js";
const shows = [
  { id: "a", film: "Мир", hall: "1", minutes: 100, start: "2035-09-10T23:00" },
  { id: "b", film: "Мир", hall: "2", minutes: 100, start: "2035-09-10T23:00" },
  {
    id: "c",
    film: "Другой",
    hall: "3",
    minutes: 100,
    start: "2035-09-10T23:00",
  },
];
const snapshot = {
  shows,
  halls: ["1", "2", "3"].map((id, i) => ({ id, capacity: i === 1 ? 4 : 20 })),
  bookings: [
    { id: "x", person: "Иванов Иван", qty: 3, show: "a" },
    { id: "y", person: "Иванов Иван", qty: 2, show: "b" },
  ],
};
const apply = (type, id, data) => {
  const calls = [];
  return change(
    { execute: (sql, args) => calls.push([sql, args]) },
    snapshot,
    type,
    id,
    id ? "PUT" : "POST",
    data,
  ).then(() => calls);
};
const book = (qty, show = "a", id) =>
  apply("bookings", id, { person: "  иванов   Иван  ", qty, show });
test("Повторная бронь складывается до шести", async () =>
  assert.deepEqual((await book(3))[0][1], [6, "x"]));
test("Лимит билетов", () => assert.rejects(book(4), /Лимит/));
test("Положительное целое количество", async () => {
  for (const n of [0, -1, 1.5, "1"]) await assert.rejects(book(n), /целое/);
});
test("Перенос на другой фильм невозможен", () =>
  assert.rejects(book(1, "c", "x"), /тот же фильм/));
test("Переполнение при переносе", () =>
  assert.rejects(book(3, "b", "x"), /недостаточно/));
test("Перенос с объединением", async () =>
  assert.deepEqual(
    (await book(2, "b", "x")).map((x) => x[1]),
    [[4, "y"], ["x"]],
  ));
test("При редактировании собственная бронь не занимает места дважды", async () =>
  assert.equal((await book(4, "b", "y")).length, 1));
test("Пауза 14 минут через полночь отклонена, 15 разрешена", async () => {
  const add = (start) => apply("shows", null, { ...shows[0], start });
  await assert.rejects(add("2035-09-11T00:54"), /занят/);
  assert.equal((await add("2035-09-11T00:55")).length, 1);
});
test("Пауза до существующего показа", async () => {
  await assert.rejects(
    apply("shows", null, { ...shows[0], start: "2035-09-10T21:06" }),
    /занят/,
  );
});
test("Редактирование сеанса сохраняет его ID", async () =>
  assert.equal(
    (await apply("shows", "a", { ...shows[0], id: "z" }))[0][1].at(-1),
    "a",
  ));
