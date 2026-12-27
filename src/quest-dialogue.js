import { QUEST_NOCTIL_COUNT, hasWorkingEngine } from "../shared/inventory.js";
import { deliveryFine, DELIVERY_PORTS } from "../shared/delivery-contracts.js";

const crew = {
  dispatch: ["Мира Вей", "Диспетчер"],
  engineer: ["Лев Корс", "Инженер верфи"],
  captain: ["Ада Ренн", "Капитан Дозора"],
};

const manifests = {
  dawn: "Подшипники для буксира. Вчера он притащил с пояса три баржи на одном двигателе. Сегодня очередь верфи выручать его.",
  polar: "Запасные клапаны для криолаборатории. Один заклинило, и теперь учёные по очереди держат его открытым вручную.",
  amber: "Керамика для солнечной печи. Старая облицовка пошла трещинами, а плавку уже начали.",
};

export function conversation(id, quest, faction, snapshot) {
  const port = DELIVERY_PORTS[quest.finish].name;
  if (quest.contract) return {
    speaker: "dispatch",
    offer: `Пилот, есть срочный заказ. Груз — «${quest.title}». Получатель уже забронировал причал. Порт назначения — ${port}.`,
    active: `Пломба на месте. Ваш получатель — ${port}. Жду подтверждения доставки.`,
    questions: [
      ["Чем я рискую?", `За потерю контейнера придётся заплатить ${deliveryFine(quest.credits)} кр. За целую пломбу получите ${quest.credits} кр.`],
      ["Как пройти через врата?", "Примите заказ и откройте маршрут к цели. На карте нажмите «Отправиться в путь». Автопилот сам проложит курс через врата."],
    ],
    ready: "Пломба цела. Получатель на линии, передавайте груз.",
  };
  switch (id) {
    case "firstDelivery": return {
      speaker: "dispatch",
      offer: `Приём, пилот! Это ${faction.system}. На орбитальной станции ждут одну посылку. Сможете доставить её первым рейсом?`,
      active: `Контейнер на борту. Пункт назначения — ${port}. Дайте знать, когда пристыкуетесь.`,
      questions: [
        ["Что в контейнере?", manifests[snapshot.faction] ?? manifests.dawn,
          "А кто встретит на станции?", "Лев Корс, наш инженер. Приберёг для вас двигатель. Только не говорите ему, что я испортила сюрприз."],
        ["Как найти станцию?", `После приёма груза нажмите «Маршрут к цели». Ищите на карте «${port}» и подтвердите вылет.`],
      ],
      ready: "Вижу ваш контейнер в ведомости. Передавайте его на причал, а я оформлю оплату.",
    };
    case "aridFlight": return {
      speaker: "engineer",
      offer: snapshot.aridEngineReplacement ? "Потеряли двигатель? У меня остался запасной. Освободите для него ячейку и забирайте заказ."
        : `Двигатель уже в трюме. Проверим, как он тянет? Жду вас в космопорту на планете ${faction.destination}.`,
      active: hasWorkingEngine(snapshot) || snapshot.aridWeaponReplacement
        ? `Жду вас в космопорту. Курс на ${faction.destination}.` : "Не вижу новый двигатель в системах корабля. Загляните в ангар перед вылетом.",
      questions: [
        ["Где установить двигатель?", "Зайдите в ангар, выберите двигатель в трюме и установите его на активный корабль."],
        ["Почему именно туда?", "Там у Дозора испытательный полигон. Мне нужны замеры после рейса, а вам там выдадут первый лазер."],
      ],
      ready: "Показания в норме. Можете забрать лазер из мастерской. Для него нужна свободная ячейка.",
    };
    case "weaponFitment": return {
      speaker: "engineer",
      offer: `Капитан просила проверить вашу подготовку. Летите в сектор «${faction.belt}» и разбейте один астероид. Потом возвращайтесь.`,
      active: snapshot.weaponFitmentAsteroidDestroyed ? `Телеметрию получил. Проверьте, что лазер на месте, и возвращайтесь на ${faction.destination}.`
        : `Жду запись с полигона. Проверьте лазер в ангаре и найдите астероид в секторе «${faction.belt}».`,
      questions: [
        ["Что нужно привезти?", "Только корабль с установленным лазером. Телеметрию я получу автоматически. Руду можете оставить себе."],
        ["Кто такая капитан?", "Ада Ренн. У неё в ангаре стоит совсем новый «Стриж». Уже неделю перебирает пилотов."],
      ],
      ready: "Запись полёта у меня. Чистая работа! Забирайте оплату, капитан просит вас на связь.",
    };
    case "materialsQuest": return {
      speaker: "captain",
      offer: `Корс за вас поручился. В секторе «${faction.belt}» уничтожьте астероид и двух Ноктилов. Вернётесь — передам вам «Стриж».`,
      active: `Доклад по сектору «${faction.belt}». Ноктилов уничтожено ${snapshot.materialsQuestNoctils ?? 0} из ${QUEST_NOCTIL_COUNT}. ${snapshot.materialsQuestAsteroidDestroyed ? "Астероид засчитан." : "Ещё жду отметку об астероиде."}`,
      questions: [
        ["Почему там Ноктилы?", "Идут за добытчиками. Последний караван бросил груз у врат. Мы нашли контейнеры, но отметки на радаре остались.",
          "Они идут из разлома?", "Пока это догадка. Дальние посты слышат один и тот же сигнал перед каждой стаей. Мне нужен пилот, который сможет это проверить."],
        ["Где забрать корабль?", `Вернитесь на планету ${faction.destination} и сдайте задание. «Стриж С‑2» появится в ангаре, прежний корабль останется у вас.`],
      ],
      ready: "Два Ноктила и астероид. Всё сходится. Подтвердите приём корабля, пилот. Добро пожаловать в Дозор.",
    };
  }
}

export function setupDialogue(panel) {
  const line = panel.querySelector("#quest-description");
  const choices = panel.querySelector(".crew-choices");
  let key;
  function show(text, options) {
    line.textContent = text;
    choices.replaceChildren(...options.map(([label, respond]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.onclick = () => {
        respond();
        choices.firstElementChild?.focus({ preventScroll: true });
      };
      return button;
    }));
  }
  return function update(context) {
    if (!context) {
      key = undefined;
      panel.hidden = true;
      return;
    }
    const { id, quest, faction, snapshot, state, ready, blocked } = context;
    const { speaker, offer, active, questions, ready: handover } = conversation(id, quest, faction, snapshot);
    const greeting = ready ? handover : blocked || (state === "accepted" ? active : offer);
    const next = [id, snapshot.faction, greeting].join("|");
    if (key === next) return;
    key = next;
    panel.hidden = false;
    panel.dataset.speaker = speaker;
    const [name, role] = crew[speaker];
    panel.querySelector("strong").textContent = name;
    panel.querySelector("small").textContent = role;
    function home() {
      show(greeting, questions.map(([question, answer, more, reply]) => [question, () => {
        const back = ["К заданию", home];
        show(answer, more ? [[more, () => show(reply, [back])], back] : [back]);
      }]));
    }
    home();
  };
}
