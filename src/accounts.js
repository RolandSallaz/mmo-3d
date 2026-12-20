import { FACTIONS } from "../shared/factions.js";
import "./accounts.css";
import "./factions.css";

const form = document.querySelector("#menu");
const pass = form.querySelector("#account-pass");
const confirm = form.querySelector("#confirm-pass");
const signup = form.querySelector("#signup");
const nick = form.querySelector("#nickname");
const modes = form.querySelectorAll("[data-mode]");
const reveal = form.querySelector("#reveal");
function showPassword(visible) {
  pass.type = visible ? "text" : "password";
  reveal.setAttribute("aria-pressed", String(visible));
  reveal.setAttribute("aria-label", visible ? "Скрыть пароль" : "Показать пароль");
}
reveal.onclick = () => showPassword(pass.type === "password");
let mode;
function select(next) {
  mode = next;
  const choosing = mode === "choose";
  form.classList.toggle("choosing", choosing);
  const login = mode === "login";
  form.querySelector("h1").tabIndex = -1;
  form.querySelector("h1").textContent = {
    login:"Вход в игру", register:"Регистрация", choose:"Выбор фракции",
  }[mode];
  form.querySelector("#credentials").hidden = choosing;
  form.querySelector("#allegiance").hidden = !choosing;
  form.querySelector("fieldset").disabled = !choosing;
  for (const radio of form.elements.faction) radio.checked = false;
  nick.readOnly = choosing;
  form.querySelector("#new-pilot").hidden = !login;
  form.querySelector("[data-mode=register]").hidden = !login;
  form.querySelector("[data-mode=login]").hidden = login;
  showPassword(false);
  const register = mode === "register";
  nick.pattern = "[\\p{L}\\p{N}][\\p{L}\\p{N} _\\-]{2,23}";
  nick.placeholder = register ? "От 3 до 24 символов" : "Введите ник";
  nick.title = "От 3 до 24 символов. Начните с буквы или цифры.";
  pass.autocomplete = register ? "new-password" : "current-password";
  pass.placeholder = register ? "Не менее 10 символов" : "Введите пароль";
  signup.hidden = !register;
  reveal.tabIndex = register ? -1 : 0;
  signup.querySelectorAll("input").forEach(input => input.disabled = !register);
  confirm.setCustomValidity("");
  if (!choosing) pass.value = "";
  confirm.value = "";
  form.querySelector("#join").textContent = register ? "Создать аккаунт" : choosing ? "Начать игру" : "Войти";
  document.querySelector("#status").textContent = "";
}
for (const button of modes) button.onclick = () => {
  if (!form.querySelector("#join").disabled) select(button.dataset.mode);
};
for (const input of [pass,confirm]) input.oninput = () => confirm.setCustomValidity(
  mode === "register" && pass.value !== confirm.value ? "Пароли не совпадают" : "");
select("login");

export async function joinAccount(client, nickname) {
  const credentials = { mode, nickname, password:pass.value, damageBatches: true };
  if (mode === "choose") credentials.faction = form.elements.faction.value;
  const room = await client.joinOrCreate("world", credentials);
  select("login");
  return room;
}

export function showAccount(room) {
  document.querySelector("#logout").onclick = () => {
    document.querySelector("#settings").close();
    room.leave();
  };
  room.onStateChange.once(state => {
    const pilot = state.players.get(room.sessionId);
    if (!pilot) return;
    document.querySelector("#account-info").textContent =
      [pilot.nickname, FACTIONS[pilot.faction]?.name, pilot.registered ? "Аккаунт" : "Гость"].filter(Boolean).join(" · ");
  });
}
export function accountError(error) {
  if (error.message === "ACCOUNT_PENDING") {
    select("choose");
    form.querySelector("h1").focus();
    return "";
  }
  if (error.message === "ACCOUNT_SELECTED") select("login");
  const messages = {
    ACCOUNT_SELECTED:"Фракция уже выбрана. Войдите в игру.",
    ACCOUNT_TAKEN:"Этот ник уже занят. Войдите или выберите другой.",
    ACCOUNT_DENIED:"Неверный ник или пароль.",
    ACCOUNT_BUSY:"Слишком много попыток. Попробуйте через минуту.",
    ACCOUNT_FACTION:"Выберите фракцию.",
    ACCOUNT_INPUT:"Проверьте ник и пароль. Пароль должен содержать не менее 10 символов.",
  };
  return messages[error.message];
}

const news = document.querySelector("#game-news");
const articles = news.querySelectorAll("article");
let current = 0;
function showNews(step) {
  current = (current + step + articles.length) % articles.length;
  articles.forEach((article, index) => article.hidden = index !== current);
  news.querySelector("#news-count").textContent = (current + 1) + " / " + articles.length;
}
for (const arrow of news.querySelectorAll("[data-step]")) {
  arrow.onclick = () => showNews(Number(arrow.dataset.step));
}
showNews(0);
