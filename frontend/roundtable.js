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
const meetingTally = document.querySelector("#meeting-tally");
const progress = document.querySelector("#meeting-progress");
const roundsContainer = document.querySelector("#meeting-rounds");
const conclusion = document.querySelector("#meeting-conclusion");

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

async function post(path, body, timeout) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(typeof payload.detail === "string" ? payload.detail : "圆桌会议暂时不可用，请稍后重试。");
  }
  return response;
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
    const response = await post("/roundtable/prepare", { messages: [...history, user] }, 180_000);
    const plan = await response.json();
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
      planForm.focus({ preventScroll: true });
      planForm.scrollIntoView({ block: "nearest" });
    } else {
      topicField.focus({ preventScroll: true });
      topicField.scrollIntoView({ block: "nearest" });
    }
    showStatus("");
  } catch (error) {
    showStatus(error.name === "TimeoutError" ? "准备讨论超时，请重试。" : error.message, true);
  } finally {
    setBusy(false);
  }
});

function renderRound(turns, number) {
  const section = document.createElement("section");
  section.className = "meeting-stage";
  const heading = document.createElement("h3");
  heading.textContent = `第 ${number} 轮 · ${number === 1 ? "独立发言" : "交叉回应"}`;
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

function renderReferences(sources) {
  references.replaceChildren(...sources.map(({ number, person, text }) => {
    const item = document.createElement("li");
    const label = document.createElement("strong");
    label.textContent = `[${number}] ${person}`;
    const excerpt = document.createElement("p");
    excerpt.textContent = text;
    item.append(label, excerpt);
    return item;
  }));
  sourceDetails.hidden = !sources.length;
  sourceDetails.open = false;
  document.querySelector("#meeting-sources-label").textContent = `查看参考资料（${sources.length}）`;
}

async function* meetingEvents(body) {
  if (!body) throw new Error("未收到讨论记录，请重试。");
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const lines = (pending + value).split("\n");
      pending = lines.pop();
      for (const line of lines) {
        if (line.trim()) yield JSON.parse(line);
      }
    }
    if (pending.trim()) yield JSON.parse(pending);
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

planForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentPlan || startButton.disabled) return;

  const { topic, participants } = currentPlan;
  const max_rounds = Number(roundBudget.value);
  setBusy(true);
  showStatus("");
  document.querySelector("#meeting-result-topic").textContent = topic;
  meetingTally.removeAttribute("data-error");
  meetingTally.textContent = `正在检索名师资料 · 最多 ${max_rounds} 轮`;
  roundsContainer.replaceChildren();
  renderReferences([]);
  conclusion.hidden = true;
  progress.max = max_rounds;
  progress.value = 0;
  progress.hidden = false;
  result.hidden = false;
  result.focus({ preventScroll: true });
  result.scrollIntoView({ block: "start" });

  let completed = 0;
  try {
    const response = await post("/roundtable/stream", { topic, participants, max_rounds }, 300_000);
    for await (const event of meetingEvents(response.body)) {
      if (event.type === "references") {
        renderReferences(event.references);
        meetingTally.textContent = `正在进行第 1 轮 · 剩余 ${max_rounds} 轮`;
      } else if (event.type === "round") {
        roundsContainer.append(renderRound(event.turns, event.number));
        completed = event.number;
        const remaining = max_rounds - completed;
        progress.value = completed;
        if (completed === 1 && document.activeElement === result) {
          result.scrollIntoView({ block: "start" });
        }
        const state = remaining ? `最多还剩 ${remaining} 轮` : "主持人正在整理结论";
        meetingTally.textContent = `已完成 ${completed} / ${max_rounds} 轮 · ${state}`;
      } else if (event.type === "summary") {
        document.querySelector("#meeting-summary").textContent = event.summary;
        conclusion.hidden = false;
        const reason = event.finish_reason === "concluded_early" ? "主持人提前结束讨论" : "已到设定轮数上限";
        meetingTally.textContent = `已完成 ${completed} / ${max_rounds} 轮 · ${reason}`;
        progress.hidden = true;
        conclusion.focus({ preventScroll: true });
        conclusion.scrollIntoView({ block: "start" });
        return;
      } else if (event.type === "error") {
        throw new Error(event.detail);
      }
    }
    throw new Error("讨论连接中断，已完成的轮次仍可查看。");
  } catch (error) {
    meetingTally.setAttribute("data-error", "");
    meetingTally.textContent = error.name === "TimeoutError" ? "等待讨论超时，已完成的轮次仍可查看。" : error.message;
  } finally {
    progress.hidden = true;
    setBusy(false);
  }
});
