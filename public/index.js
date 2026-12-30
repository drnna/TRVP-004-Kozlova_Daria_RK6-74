const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;");
let data = await fetch("/api").then((r) => r.json()),
  selected;
const hall = (s) => data.halls.find((h) => h.id === s.hall);
const date = (s) => s.start.slice(0, 10).split("-").reverse().join(".");
const clock = (s) => s.start.slice(11);
const bookings = (s) => data.bookings.filter((b) => b.show === s.id);
const used = (s) => bookings(s).reduce((n, b) => n + b.qty, 0);
const duration = (s) =>
  Math.floor(s.minutes / 60) + " ч " + (s.minutes % 60) + " мин";
const option = (id, label, current) =>
  `<option value="${id}" ${id === current ? "selected" : ""}>${esc(label)}</option>`;
function render() {
  const list = data.shows.filter(
    (s) => !$("day").value || s.start.startsWith($("day").value),
  );
  const s = list.find((x) => x.id === selected) || list[0];
  selected = s?.id;
  $("list").innerHTML =
    list
      .map(
        (x) =>
          `<button class="show ${x === s ? "active" : ""}" data-id="${x.id}"><b>${clock(x)}<small>${date(x)}</small></b><span>${esc(x.film)}<small>${hall(x).name} · ${duration(x)}</small></span><em>${used(x)} / ${hall(x).capacity}</em></button>`,
      )
      .join("") ||
    "<p>Сеансов нет. Выберите другую дату или добавьте сеанс.</p>";
  $("list")
    .querySelectorAll("button")
    .forEach(
      (b) =>
        (b.onclick = () => {
          selected = b.dataset.id;
          render();
        }),
    );
  $("rules").textContent =
    "Пауза между сеансами в одном зале — " +
    data.pause +
    " мин   ·   До " +
    data.limit +
    " билетов на человека за сеанс";
  if (!s) {
    $("detail").textContent = "Выберите сеанс";
    return;
  }
  const capacity = hall(s).capacity;
  $("detail").innerHTML =
    `<article><div class="row"><label>ЗАЛ · ${hall(s).name.toUpperCase()}</label><code>#${s.id}</code></div>
 <h2>${esc(s.film)}</h2>${date(s)} &nbsp; / &nbsp; ${clock(s)} &nbsp; / &nbsp; ${duration(s)}
 <div class="row"><b>Свободно мест — ${capacity - used(s)}</b><span>Занято ${used(s)} из ${capacity}</span></div>
 <progress value="${used(s)}" max="${capacity}"></progress></article>
 <div class="row"><button class="soft" id="edit">Изменить сеанс</button><button class="danger" id="remove">Удалить сеанс</button></div>
 <div class="row"><h3>Брони · ${bookings(s).length}</h3><button id="book">＋ Добавить бронь</button></div>
 ${
   bookings(s)
     .map(
       (b) =>
         `<div class="row ticket"><span>${esc(b.person)}<small>#${b.id} · Билетов — ${b.qty}</small></span><button class="soft" data-edit="${b.id}">Изменить / Перенести</button><button class="danger" data-del="${b.id}">Удалить</button></div>`,
     )
     .join("") || "<p>На этот сеанс пока нет броней.</p>"
 }`;
  $("edit").onclick = () => showForm(s);
  $("remove").onclick = () =>
    openForm(
      "Удалить сеанс?",
      "Будут удалены и все брони на «" + esc(s.film) + "».",
      "shows",
      s,
      true,
    );
  $("book").onclick = () => bookForm(s);
  for (const b of bookings(s)) {
    document.querySelector('[data-edit="' + b.id + '"]').onclick = () =>
      bookForm(s, b);
    document.querySelector('[data-del="' + b.id + '"]').onclick = () =>
      openForm(
        "Удалить бронь?",
        esc(b.person) + " · " + b.qty + " бил.",
        "bookings",
        b,
        true,
      );
  }
}
function showForm(s) {
  openForm(
    s ? "Изменить сеанс" : "Новый сеанс",
    `
 <label>Фильм<input required maxlength="120" name="film" value="${esc(s?.film || "")}"></label>
 <label>Дата и время<input required type="datetime-local" name="start" value="${s?.start || ($("day").value || data.shows[0]?.start.slice(0, 10) || new Date().toISOString().slice(0, 10)) + "T10:00"}"></label>
 <div class="row"><label>Часы<input required type="number" min="0" max="23" name="hours" value="${s ? Math.floor(s.minutes / 60) : 2}"></label>
 <label>Минуты<input type="number" required min="0" max="59" name="mins" value="${s ? s.minutes % 60 : 0}"></label></div>
 <label>Зал<select name="hall">${data.halls.map((h) => option(h.id, h.name + " · мест " + h.capacity, s?.hall)).join("")}</select></label>`,
    "shows",
    s,
  );
}
function bookForm(s, b) {
  const norm = (f) => f.toLowerCase().replaceAll("ё", "е");
  const choices = data.shows.filter((x) =>
    b ? norm(x.film) === norm(s.film) : x === s,
  );
  openForm(
    b ? "Изменить или перенести бронь" : "Новая бронь",
    `<label>ФИО<input name="person" required maxlength="120" value="${esc(b?.person || "")}"></label>
 <label>Количество билетов<input required name="qty" type="number" min="1" value="${b?.qty || 1}"></label>
 <label>Сеанс · ${esc(s.film)}<select name="show">${choices.map((x) => option(x.id, date(x) + " · " + clock(x) + " · " + hall(x).name + " · свободно " + (hall(x).capacity - used(x)), s.id)).join("")}</select></label>
 <small>Повторные брони на одно ФИО суммируются. Лимит — ${data.limit} билетов.</small>`,
    "bookings",
    b,
  );
}
function openForm(title, html, type, obj, del = false) {
  $("heading").textContent = title;
  $("fields").innerHTML = html;
  $("error").textContent = "";
  $("save").textContent = del ? "Удалить" : "Сохранить";
  $("modal").showModal();
  $("form").onsubmit = async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    if (d.hours) d.minutes = Number(d.hours) * 60 + Number(d.mins);
    if (d.qty) d.qty = Number(d.qty);
    $("save").disabled = true;
    try {
      const res = await fetch("/api/" + type + (obj ? "/" + obj.id : ""), {
        method: del ? "DELETE" : obj ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(d),
      });
      const next = await res.json();
      if (!res.ok) throw Error(next.error);
      if (!del) {
        selected =
          d.show ||
          obj?.id ||
          next.shows.find((s) => !data.shows.some((x) => x.id === s.id)).id;
        if ($("day").value)
          $("day").value = next.shows
            .find((x) => x.id === selected)
            .start.slice(0, 10);
      }
      data = next;
      render();
      $("modal").close();
    } catch (err) {
      $("error").textContent = err.message;
    } finally {
      $("save").disabled = false;
    }
  };
}
$("cancel").onclick = () => $("modal").close();
$("add").onclick = () => showForm();
$("day").onchange = render;
$("reset").onclick = () => {
  $("day").value = "";
  render();
};
render();
