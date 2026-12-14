import "./pirate-call.css";

export function setupPirateCall(panel, send, notice) {
  const title = panel.querySelector("strong");
  const line = panel.querySelector("p");
  const status = panel.querySelector("small");
  const pay = panel.querySelector("[data-pay]");
  const refuse = panel.querySelector("[data-refuse]");
  const time = panel.querySelector("time");
  const bar = panel.querySelector("progress");
  let call, timer, ends, pending, credits;

  // Keep the call interactive when the pilot opens the journal during flight.
  function place() {
    const parent = document.querySelector("dialog:modal") ?? document.body;
    if (parent !== panel.parentElement) parent.append(panel);
    if (panel.showPopover && !panel.matches(":popover-open")) panel.showPopover();
  }
  const observer = new MutationObserver(place);

  function reset() {
    clearInterval(timer);
    observer.disconnect();
    panel.hidePopover?.();
    panel.hidden = true;
    call = undefined;
    pending = false;
    credits = undefined;
  }

  function tick() {
    const left = Math.max(0, ends - performance.now());
    time.textContent = Math.ceil(left / 1000) + " с";
    bar.value = left;
    pay.disabled = pending || !left || credits === undefined || credits < call.price;
    refuse.disabled = pending || !left;
  }

  function answer(choice) {
    if (!call || pending) return;
    pending = true;
    tick();
    status.textContent = choice === "pay" ? "Проверяем перевод…" : "Передаём ответ…";
    send("pirate:answer", { id: call.id, choice });
  }
  pay.onclick = () => answer("pay");
  refuse.onclick = () => answer("refuse");

  return {
    open(message) {
      reset();
      call = message;
      ends = performance.now() + call.duration;
      title.textContent = call.name + " · Пират";
      line.textContent = `Пилот, переводи ${call.price} кр. и лети спокойно. Даю ${call.passMinutes} мин. прохода, пока ты не трогаешь моих. Откажешься или промолчишь — атакуем.`;
      pay.textContent = `Заплатить ${call.price} кр.`;
      status.textContent = "Проверяем баланс…";
      bar.max = call.duration;
      panel.hidden = false;
      place();
      for (const dialog of document.querySelectorAll("dialog")) observer.observe(dialog, { attributes: true, attributeFilter: ["open"] });
      tick();
      timer = setInterval(tick, 200);
      send("inventory:get");
    },
    update(snapshot) {
      if (!call || pending) return;
      credits = snapshot.credits;
      status.textContent = `На счету ${credits} кр.` + (credits < call.price ? " Недостаточно для откупа." : "");
      tick();
    },
    error(message) {
      if (!call || message.id !== call.id) return;
      pending = false;
      status.textContent = message.text;
      tick();
    },
    end(message) {
      if (!call || message.id !== call.id) return;
      reset();
      notice(message.text);
    },
    reset,
  };
}
