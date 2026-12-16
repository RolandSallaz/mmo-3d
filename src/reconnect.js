import "./reconnect.css";

const dialog = document.querySelector("#reconnect");
const title = dialog.querySelector("h2");
const detail = dialog.querySelector("p");
const progress = dialog.querySelector("output");
const actions = dialog.querySelector("footer");
const [again, back] = actions.querySelectorAll("button");
let timer;

// A modal keeps the interrupted screen (including an open dock) beneath it.
dialog.addEventListener("cancel", event => event.preventDefault());
dialog.addEventListener("keydown", event => event.stopPropagation());

export function showReconnect(connection) {
  clearInterval(timer);
  actions.hidden = true;
  progress.hidden = false;
  title.textContent = connection ? "Связь потеряна" : "Возвращаемся в игру";
  const update = () => {
    const message = navigator.onLine
      ? "Восстанавливаем соединение с сервером…"
      : "Нет подключения к интернету. Проверьте сеть.";
    if (detail.textContent !== message) detail.textContent = message;
    const label = connection
      ? `Попытка ${Math.max(1, connection.retryCount)} из ${connection.maxRetries}`
      : "Восстанавливаем сессию";
    if (progress.textContent !== label) progress.textContent = label;
  };
  update();
  timer = setInterval(update, 500);
  if (!dialog.open) dialog.showModal();
}

export function hideReconnect() {
  clearInterval(timer);
  dialog.close();
  again.onclick = back.onclick = null;
}

export function reconnectFailed(retry, login) {
  clearInterval(timer);
  title.textContent = "Связь не восстановлена";
  detail.textContent = "Повторите попытку. Если сессия завершилась, войдите заново.";
  progress.hidden = true;
  actions.hidden = false;
  again.onclick = retry;
  back.onclick = login;
  if (!dialog.open) dialog.showModal();
  again.focus();
}
