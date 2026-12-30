import { randomUUID } from "node:crypto";
export const pause = 15,
  limit = 6;
const uid = () => randomUUID().slice(0, 8);
export function check(ok, msg) {
  if (!ok) throw Object.assign(new Error(msg), { status: 400 });
}
function clean(v) {
  check(
    typeof v === "string" && v.trim() && v.length <= 120,
    "Проверьте текстовое поле",
  );
  return v.trim().replace(/\s+/g, " ");
}
const key = (v) => v.toLowerCase().replaceAll("ё", "е");
const time = (v) => Date.parse(v + "Z") / 60000;
export async function change(db, snapshot, type, id, method, data) {
  const { shows, bookings, halls } = snapshot;
  const run = (q, ...p) => db.execute(q, p);
  const old = (type === "shows" ? shows : bookings).find((x) => x.id === id);
  check(method === "POST" ? !id : old, "Запись не найдена");
  if (method === "DELETE")
    return await run("DELETE FROM " + type + " WHERE id=?", id);
  const occupied = (s) =>
    bookings.reduce((n, b) => n + (b.show === s && b.id !== id ? b.qty : 0), 0);
  if (type === "shows") {
    const { start, minutes, hall } = data,
      film = clean(data.film);
    const room = halls.find((h) => h.id === hall);
    check(
      room && Number.isInteger(minutes) && minutes > 0 && minutes < 1440,
      "Проверьте зал и длительность",
    );
    check(
      /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(start) &&
        Number(start.slice(0, 4)) >= 1000 &&
        Number.isFinite(time(start)) &&
        new Date(time(start) * 60000).toISOString().slice(0, 16) === start,
      "Некорректная дата",
    );
    check(
      room.capacity >=
        bookings.filter((b) => b.show === id).reduce((n, b) => n + b.qty, 0),
      "В новом зале недостаточно мест",
    );
    for (const s of shows)
      if (s.hall === hall && s.id !== id)
        check(
          time(start) >= time(s.start) + s.minutes + pause ||
            time(s.start) >= time(start) + minutes + pause,
          "Зал занят. Учитывайте паузу " +
            pause +
            " мин после фильма «" +
            s.film +
            "» или перед ним.",
        );
    await run(
      old
        ? "UPDATE shows SET film=?,start=?,minutes=?,hall=? WHERE id=?"
        : "INSERT INTO shows(film,start,minutes,hall,id) VALUES(?,?,?,?,?)",
      film,
      start,
      minutes,
      hall,
      id || uid(),
    );
  } else {
    const { show, qty } = data,
      person = clean(data.person);
    const target = shows.find((s) => s.id === show);
    check(
      target &&
        (!old ||
          key(target.film) === key(shows.find((s) => s.id === old.show).film)),
      "Перенос возможен только на тот же фильм",
    );
    check(
      Number.isInteger(qty) && qty > 0,
      "Введите целое число билетов больше нуля",
    );
    const same = bookings.find(
      (b) => b.id !== id && b.show === show && key(b.person) === key(person),
    );
    const total = qty + (same?.qty || 0);
    check(
      total <= limit,
      "Лимит на человека — " + limit + " билетов. Получится " + total + ".",
    );
    check(
      occupied(show) + qty <= halls.find((h) => h.id === target.hall).capacity,
      "В зале недостаточно свободных мест",
    );
    if (same) {
      await run("UPDATE bookings SET qty=? WHERE id=?", total, same.id);
      if (old) await run("DELETE FROM bookings WHERE id=?", id);
    } else
      await run(
        old
          ? "UPDATE bookings SET person=?,qty=?,show_id=? WHERE id=?"
          : "INSERT INTO bookings(person,qty,show_id,id) VALUES(?,?,?,?)",
        person,
        qty,
        show,
        id || uid(),
      );
  }
}
