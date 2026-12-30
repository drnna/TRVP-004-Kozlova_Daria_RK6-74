import express from "express";
import mysql from "mysql2/promise";
import dotenv from "dotenv";
import { readFileSync } from "node:fs";
import { change, check, pause, limit } from "./rules.js";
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
for (const query of readFileSync(
  new URL("./schema.sql", import.meta.url),
  "utf8",
).split(";")) {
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
  app.get(path, async (req, res) => res.json((await transaction(state))[type]));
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
