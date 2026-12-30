import express from "express";
import mysql from "mysql2/promise";
import dotenv from "dotenv";
import { pathToFileURL } from "node:url";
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

async function start() {
  dotenv.config({ quiet: true });

  const name =
    process.env.CINEMA_MODE === "test"
      ? "trvp004test"
      : process.env.CINEMA_MODE === "demo"
        ? "trvp004demo"
        : "trvp004";
  const settings = {
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD,
    charset: "utf8mb4",
  };
  const setup = await mysql.createConnection(settings);
  await setup.query(
    "CREATE DATABASE IF NOT EXISTS " + name + " CHARACTER SET utf8mb4",
  );
  await setup.end();
  const pool = mysql.createPool({
    ...settings,
    database: name,
    connectionLimit: 6,
  });
  const schema = `CREATE TABLE IF NOT EXISTS halls (
 id VARCHAR(16) PRIMARY KEY,
 name VARCHAR(80) NOT NULL,
 capacity INT NOT NULL CHECK(capacity>0)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS shows (
 id VARCHAR(16) PRIMARY KEY,
 film VARCHAR(120) NOT NULL,
 start DATETIME NOT NULL,
 minutes INT NOT NULL CHECK(minutes BETWEEN 1 AND 1439),
 hall VARCHAR(16) NOT NULL,
 FOREIGN KEY(hall) REFERENCES halls(id),
 INDEX(hall,start)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS bookings (
 id VARCHAR(16) PRIMARY KEY,
 person VARCHAR(120) NOT NULL,
 qty INT NOT NULL CHECK(qty>0),
 show_id VARCHAR(16) NOT NULL,
 seq BIGINT AUTO_INCREMENT UNIQUE,
 FOREIGN KEY(show_id) REFERENCES shows(id) ON DELETE CASCADE
) ENGINE=InnoDB;
`;
  for (const query of schema.split(";")) {
    if (query.trim()) await pool.query(query);
  }
  // Все изменения расписания и броней используют одну блокировку залов.
  async function transaction(fn) {
    const db = await pool.getConnection();
    try {
      await db.beginTransaction();
      await db.query("SELECT id FROM halls ORDER BY id FOR UPDATE");
      const result = await fn(db);
      await db.commit();
      return result;
    } catch (e) {
      await db.rollback();
      throw e;
    } finally {
      db.release();
    }
  }
  async function state(db) {
    const [halls] = await db.query("SELECT * FROM halls ORDER BY id");
    const [shows] = await db.query(
      "SELECT id,film,DATE_FORMAT(start,'%Y-%m-%dT%H:%i') AS start,minutes,hall FROM shows ORDER BY start,id",
    );
    const [bookings] = await db.query(
      "SELECT id,person,qty,show_id AS `show` FROM bookings ORDER BY seq",
    );
    return { pause, limit, halls, shows, bookings };
  }
  await transaction(async (db) => {
    if ((await state(db)).halls.length) return;
    await db.query(
      "INSERT INTO halls VALUES ('A','Большой',80),('B','Синий',36),('C','Камерный',8)",
    );
    const now = new Date();
    const day = new Date(+now - now.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 10);
    for (const row of [
      ["S101", "Интерстеллар", "11:00", 169, "A"],
      ["S102", "Амели", "13:30", 122, "B"],
      ["S103", "Дюна", "15:00", 155, "A"],
      ["S104", "Интерстеллар", "18:30", 169, "C"],
      ["S105", "Амели", "20:00", 122, "B"],
    ])
      await db.execute("INSERT INTO shows VALUES(?,?,?,?,?)", [
        row[0],
        row[1],
        day + "T" + row[2],
        ...row.slice(3),
      ]);
    await db.query(
      "INSERT INTO bookings(id,person,qty,show_id) VALUES ('B101','Волкова Анна Павловна',2,'S101'),('B102','Орлов Иван Олегович',4,'S101'),('B103','Соколова Ирина Юрьевна',5,'S104')",
    );
  });
  const app = express();
  app.use(express.json({ limit: "8kb" }));
  app.use(express.static("public"));
  app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  app.get("/api", async (req, res) => res.json(await transaction(state)));
  for (const type of ["shows", "bookings"]) {
    const path = "/api/" + type;
    app.get(path, async (req, res) =>
      res.json((await transaction(state))[type]),
    );
    const write = async (req, res) => {
      check(req.is("application/json"), "Требуется JSON");
      const result = await transaction(async (db) => {
        await change(
          db,
          await state(db),
          type,
          req.params.id,
          req.method,
          req.body || {},
        );
        return state(db);
      });
      res.json(result);
    };
    app.post(path, write);
    app.put(path + "/:id", write);
    app.delete(path + "/:id", write);
  }
  app.use((e, req, res, next) => {
    if (!e.status) console.error(e.code);
    res
      .status(e.status || 500)
      .json({ error: e.status === 400 ? e.message : "Ошибка базы данных" });
  });
  const port = Number(process.env.PORT || 3218);
  app.listen(port, "127.0.0.1", () =>
    console.log("Касса http://127.0.0.1:" + port),
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await start();
