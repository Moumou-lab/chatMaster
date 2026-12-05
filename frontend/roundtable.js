const form = document.querySelector("#roundtable-form");
const topicField = document.querySelector("#topic");
const guests = [...form.querySelectorAll('[name="participant"]')];
const submitButton = form.querySelector("button[type='submit']");
const status = document.querySelector("#meeting-status");
const result = document.querySelector("#meeting-result");
const example = document.querySelector("#example-topic");
const references = document.querySelector("#meeting-source-list");
const sourceDetails = document.querySelector("#meeting-sources");

example.addEventListener("click", () => {
  topicField.value = example.firstChild.textContent.trim();
  topicField.focus();
});

function showStatus(message, isError = false) {
  status.textContent = message;
  status.toggleAttribute("data-error", isError);
  status.hidden = !message;
}

function renderTurns(list, turns) {
  const items = turns.map(({ person, text, reply_to }) => {
    const item = document.createElement("li");
    const speaker = document.createElement("h4");
    speaker.textContent = person;
    if (reply_to) {
      const target = document.createElement("span");
      target.textContent = `回应 ${reply_to}`;
      speaker.append(target);
    }
    const statement = document.createElement("p");
    statement.textContent = text;
    item.append(speaker, statement);
    return item;
  });
  list.replaceChildren(...items);
}

function renderMeeting(topic, payload) {
  document.querySelector("#meeting-result-topic").textContent = topic;
  renderTurns(document.querySelector("#opening-statements"), payload.opening);
  renderTurns(document.querySelector("#response-statements"), payload.responses);
  document.querySelector("#meeting-summary").textContent = payload.summary;
  references.replaceChildren(...payload.references.map(({ number, person, text }) => {
    const item = document.createElement("li");
    const label = document.createElement("strong");
    label.textContent = `[${number}] ${person}`;
    const excerpt = document.createElement("p");
    excerpt.textContent = text;
    item.append(label, excerpt);
    return item;
  }));
  sourceDetails.hidden = !payload.references.length;
  sourceDetails.open = false;
  document.querySelector("#meeting-sources-label").textContent = `查看参考资料（${payload.references.length}）`;
  result.hidden = false;
  result.focus();
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (submitButton.disabled) return;

  const topic = topicField.value.trim();
  const participants = guests.map((guest) => guest.value.trim());
  if (!topic) {
    showStatus("请输入讨论议题。", true);
    topicField.focus();
    return;
  }
  const incomplete = participants.findIndex((person) => person.length < 2);
  if (incomplete !== -1) {
    showStatus("请输入三位参会名师的姓名。", true);
    guests[incomplete].focus();
    return;
  }
  if (new Set(participants.map((person) => person.toLowerCase())).size !== participants.length) {
    showStatus("请选择三位不同的名师。", true);
    return;
  }

  submitButton.disabled = true;
  result.hidden = true;
  showStatus("正在检索名师资料并组织两轮讨论，请稍候…");
  try {
    const response = await fetch("/roundtable", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic, participants }),
      signal: AbortSignal.timeout(240_000),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      showStatus(typeof payload.detail === "string" ? payload.detail : "圆桌会议暂时无法开始，请稍后重试。", true);
      return;
    }
    renderMeeting(topic, payload);
    showStatus("讨论已完成。");
  } catch (error) {
    showStatus(error.name === "TimeoutError" ? "等待讨论超时，请重试。" : "圆桌会议暂时无法加载，请稍后重试。", true);
  } finally {
    submitButton.disabled = false;
  }
});
