const setupForm = document.querySelector("#setup-form");
const setupButton = setupForm.querySelector("button[type='submit']");
const topicField = document.querySelector("#topic");
const inputLabel = document.querySelector("#setup-input-label");
const dialogue = document.querySelector("#setup-dialogue");
const example = document.querySelector("#example-topic");
const examples = document.querySelector("#roundtable-examples");
const resetButton = document.querySelector("#reset-meeting");
const planForm = document.querySelector("#meeting-plan");
const startButton = planForm.querySelector("button[type='submit']");
const roundBudget = document.querySelector("#round-budget");
const status = document.querySelector("#meeting-status");
const result = document.querySelector("#meeting-result");
const references = document.querySelector("#meeting-source-list");
const sourceDetails = document.querySelector("#meeting-sources");

let messages = [];
let currentPlan = null;

example.addEventListener("click", () => {
  topicField.value = example.firstChild.textContent.trim();
  topicField.focus();
});

resetButton.addEventListener("click", () => {
  messages = [];
  currentPlan = null;
  dialogue.replaceChildren();
  setupForm.reset();
  planForm.reset();
  planForm.hidden = true;
  result.hidden = true;
  resetButton.hidden = true;
  examples.hidden = false;
  setReplyMode(false);
  showStatus("");
  topicField.focus();
});

function setReplyMode(reply) {
  inputLabel.textContent = reply ? "继续补充" : "讨论议题";
  topicField.placeholder = reply
    ? "例如，想听数学教育和教育学名师的看法，请帮我推荐。"
    : "例如，中学数学教学应如何兼顾基础训练与独立思考？";
}

function showStatus(message, isError = false) {
  status.textContent = message;
  status.toggleAttribute("data-error", isError);
  status.hidden = !message;
}

function setBusy(busy) {
  setupButton.disabled = busy;
  resetButton.disabled = busy;
  startButton.disabled = busy;
  roundBudget.disabled = busy;
}

async function postJson(path, body, timeout) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(typeof payload.detail === "string" ? payload.detail : "圆桌会议暂时不可用，请稍后重试。");
  }
  return payload;
}

function addMessage(role, content) {
  const item = document.createElement("li");
  item.dataset.role = role;
  const header = document.createElement("strong");
  header.textContent = role === "user" ? "你" : "圆桌助手";
  const text = document.createElement("p");
  text.textContent = content;
  item.append(header, text);
  dialogue.append(item);
}

setupForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (setupButton.disabled) return;
  const content = topicField.value.trim();
  if (!content) {
    showStatus("请输入讨论议题或你的补充。", true);
    return;
  }

  const user = { role: "user", content };
  // Keep the original question and the most recent complete exchanges.
  const history = messages.length > 22 ? [...messages.slice(0, 2), ...messages.slice(-20)] : messages;

  setBusy(true);
  showStatus("圆桌助手正在确认议题和参会人选…");
  try {
    const plan = await postJson("/roundtable/prepare", { messages: [...history, user] }, 180_000);
    const roster = plan.participants.length ? `\n当前人选：${plan.participants.join("、")}` : "";
    messages.push(user, { role: "assistant", content: plan.message + roster });
    addMessage("user", content);
    addMessage("assistant", plan.message);
    topicField.value = "";
    resetButton.hidden = false;
    examples.hidden = true;
    result.hidden = true;
    setReplyMode(true);
    currentPlan = plan.ready ? plan : null;
    planForm.hidden = !currentPlan;
    if (currentPlan) {
      document.querySelector("#plan-topic").textContent = plan.topic;
      const guests = plan.participants.map((person) => {
        const item = document.createElement("li");
        item.textContent = person;
        return item;
      });
      document.querySelector("#plan-guests").replaceChildren(...guests);
      if (plan.max_rounds !== null) roundBudget.value = plan.max_rounds;
    }
    showStatus("");
  } catch (error) {
    showStatus(error.name === "TimeoutError" ? "准备讨论超时，请重试。" : error.message, true);
  } finally {
    setBusy(false);
  }
});

function renderRound(turns, index) {
  const section = document.createElement("section");
  section.className = "meeting-stage";
  const heading = document.createElement("h3");
  heading.textContent = `第 ${index + 1} 轮 · ${index === 0 ? "独立发言" : "交叉回应"}`;
  const list = document.createElement("ol");
  list.className = "meeting-turns";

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
  section.append(heading, list);
  return section;
}

function renderMeeting(topic, payload) {
  document.querySelector("#meeting-result-topic").textContent = topic;
  const reason = payload.finish_reason === "concluded_early" ? "主持人提前结束讨论" : "已到设定轮数上限";
  document.querySelector("#meeting-tally").textContent = `完成 ${payload.rounds.length} / ${payload.max_rounds} 轮 · ${reason}`;
  document.querySelector("#meeting-rounds").replaceChildren(...payload.rounds.map(renderRound));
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

planForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentPlan || startButton.disabled) return;

  const { topic, participants } = currentPlan;
  const max_rounds = Number(roundBudget.value);
  setBusy(true);
  result.hidden = true;
  showStatus(`名师正在讨论，最多 ${max_rounds} 轮。完成后会显示讨论记录和结论。`);
  try {
    const payload = await postJson("/roundtable", { topic, participants, max_rounds }, 300_000);
    renderMeeting(topic, payload);
    showStatus("讨论已完成。");
  } catch (error) {
    showStatus(error.name === "TimeoutError" ? "等待讨论超时，请重试。" : error.message, true);
  } finally {
    setBusy(false);
  }
});
