const setupForm = document.querySelector("#setup-form");
const setupButton = setupForm.querySelector("button[type='submit']");
const setupPanel = document.querySelector("#meeting-setup");
const setupRecord = document.querySelector("#setup-record");
const room = document.querySelector("#meeting-room");
const records = document.querySelector("#meeting-records");
const recordLink = document.querySelector("#record-link");
const topicField = document.querySelector("#topic");
const topicCount = document.querySelector("#topic-count");
const inputLabel = document.querySelector("#setup-input-label");
const setupSubmitLabel = document.querySelector("#setup-submit-label");
const dialogue = document.querySelector("#setup-dialogue");
const example = document.querySelector("#example-topic");
const examples = document.querySelector("#roundtable-examples");
const resetButton = document.querySelector("#reset-meeting");
const planForm = document.querySelector("#meeting-plan");
const startButton = planForm.querySelector("button[type='submit']");
const roundBudget = document.querySelector("#round-budget");
const status = document.querySelector("#meeting-status");
const references = document.querySelector("#meeting-source-list");
const sourceDetails = document.querySelector("#meeting-sources");
const meetingTally = document.querySelector("#meeting-tally");
const progress = document.querySelector("#meeting-progress");
const roundsContainer = document.querySelector("#meeting-rounds");
const conclusion = document.querySelector("#meeting-conclusion");
const newMeetingButton = document.querySelector("#new-meeting");
const retryButton = document.querySelector("#retry-meeting");
const seatList = document.querySelector("#seat-list");
const roomCount = document.querySelector("#room-count");
const roomState = document.querySelector("#room-state");
const agenda = document.querySelector("#meeting-agenda");
const agendaSteps = document.querySelector("#agenda-steps");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

const seatPositions = {
  1: [[50, 15]],
  2: [[50, 15], [50, 85]],
  3: [[50, 15], [79, 74], [21, 74]],
  4: [[50, 13], [83, 50], [50, 87], [17, 50]],
  5: [[50, 14], [83, 40], [70, 81], [30, 81], [17, 40]],
};

let messages = [];
let currentPlan = null;

function updateTopicCount() {
  topicCount.textContent = `${topicField.value.length} / ${topicField.maxLength}`;
}

topicField.addEventListener("input", updateTopicCount);
example.addEventListener("click", () => {
  topicField.value = example.firstElementChild.textContent;
  updateTopicCount();
  topicField.focus();
});

function resetMeeting() {
  messages = [];
  currentPlan = null;
  dialogue.replaceChildren();
  setupForm.reset();
  planForm.reset();
  planForm.hidden = true;
  setupPanel.hidden = false;
  setupRecord.hidden = true;
  records.hidden = true;
  recordLink.hidden = true;
  resetButton.hidden = true;
  examples.hidden = false;
  renderRoom();
  renderReferences([]);
  agenda.hidden = true;
  setReplyMode(false);
  updateTopicCount();
  showStatus("");
  topicField.focus();
}

resetButton.addEventListener("click", resetMeeting);
newMeetingButton.addEventListener("click", resetMeeting);

function renderRoom(participants = [], ready = false) {
  const positions = seatPositions[participants.length || 5];
  seatList.replaceChildren(...positions.map(([x, y], index) => {
    const seat = document.createElement("li");
    seat.style.setProperty("--seat-x", `${x}%`);
    seat.style.setProperty("--seat-y", `${y}%`);
    if (participants.length) {
      seat.className = "seat-card";
      seat.dataset.seat = index;
      seat.textContent = participants[index];
      seat.title = participants[index];
    } else {
      seat.className = "seat-empty";
      seat.setAttribute("aria-hidden", "true");
    }
    return seat;
  }));
  roomCount.textContent = participants.length ? `${participants.length} 位名师` : "可邀请 2–5 位名师";
  roomState.textContent = ready ? "阵容已确认" : participants.length ? "阵容待确认" : "等待入席";
}

function renderGuestList(list, participants) {
  list.replaceChildren(...participants.map((person, index) => {
    const item = document.createElement("li");
    item.dataset.seat = index;
    item.textContent = person;
    return item;
  }));
}

renderRoom();

function setReplyMode(reply) {
  inputLabel.textContent = reply ? "继续补充" : "讨论议题";
  setupSubmitLabel.textContent = reply ? "发送补充" : "确认议题";
  topicField.placeholder = reply
    ? "例如，请从不同高校推荐数学教育和教育学名师。"
    : "写下你想讨论的问题…";
}

function showStatus(message, isError = false) {
  status.textContent = message;
  status.toggleAttribute("data-error", isError);
  status.hidden = !message;
}

function setBusy(busy) {
  setupButton.disabled = busy;
  topicField.readOnly = busy;
  example.disabled = busy;
  resetButton.disabled = busy;
  startButton.disabled = busy;
  roundBudget.disabled = busy;
  newMeetingButton.disabled = busy;
  retryButton.disabled = busy;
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
  const text = document.createElement(role === "user" ? "p" : "div");
  if (role === "user") text.textContent = content;
  else renderMarkdown(text, content);
  item.append(header, text);
  appendToRecord(dialogue, dialogue, item);
}

function appendToRecord(record, list, item) {
  const follow = record.scrollHeight - record.scrollTop - record.clientHeight < 32;
  list.append(item);
  if (follow) record.scrollTop = record.scrollHeight;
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
  setupSubmitLabel.textContent = "确认中";
  showStatus("圆桌助手正在确认议题和参会人选…");
  try {
    const response = await post("/roundtable/prepare", { messages: [...history, user] }, 180_000);
    const plan = await response.json();
    if (!Array.isArray(plan?.participants) || plan.participants.length > 5 ||
        typeof plan.message !== "string" || !plan.message.trim() ||
        (plan.ready && (typeof plan.topic !== "string" || !plan.topic.trim() || plan.participants.length < 2))) {
      throw new Error("未收到完整的讨论安排，请重试。");
    }
    const roster = plan.participants.length ? `\n当前人选：${plan.participants.join("、")}` : "";
    messages.push(user, { role: "assistant", content: plan.message.slice(0, 1500 - roster.length) + roster });
    setupRecord.hidden = false;
    addMessage("user", content);
    addMessage("assistant", plan.message);
    topicField.value = "";
    updateTopicCount();
    resetButton.hidden = false;
    examples.hidden = true;
    currentPlan = plan.ready ? plan : null;
    renderRoom(plan.participants, plan.ready);
    planForm.hidden = !currentPlan;
    if (currentPlan) {
      document.querySelector("#plan-topic").textContent = plan.topic;
      renderGuestList(document.querySelector("#plan-guests"), plan.participants);
      if (Number.isInteger(plan.max_rounds) && plan.max_rounds >= 1 && plan.max_rounds <= 5) {
        roundBudget.value = plan.max_rounds;
      }
      planForm.focus({ preventScroll: true });
      planForm.scrollIntoView({ block: "nearest" });
    } else {
      topicField.focus({ preventScroll: true });
      setupRecord.scrollIntoView({ block: "nearest" });
    }
    showStatus("");
  } catch (error) {
    showStatus(error.name === "TimeoutError" ? "准备讨论超时，请重试。" :
      error instanceof TypeError ? "无法连接圆桌服务，请确认后端已启动。" : error.message, true);
  } finally {
    setReplyMode(messages.length > 0);
    setBusy(false);
  }
});

function highlightSeat(index = -1) {
  seatList.querySelector('[aria-current="true"]')?.removeAttribute("aria-current");
  seatList.children[index]?.setAttribute("aria-current", "true");
}

function renderTurn({ person, text, reply_to }, seat) {
  const item = document.createElement("li");
  item.dataset.seat = seat;
  const title = document.createElement("h4");
  const speaker = document.createElement("span");
  speaker.className = "speaker-name";
  speaker.textContent = person;
  title.append(speaker);
  if (reply_to) {
    const target = document.createElement("span");
    target.className = "reply-target";
    target.textContent = `↳ 回应 ${reply_to}`;
    title.append(target);
  }
  const statement = document.createElement("div");
  renderMarkdown(statement, text, roundtableCitation);
  item.append(title, statement);
  return item;
}

function speakerPause(milliseconds) {
  if (reducedMotion.matches || document.hidden) return;
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function renderRound(turns, number, participants) {
  const section = document.createElement("section");
  section.className = "meeting-stage";
  section.id = `meeting-round-${number}`;
  section.tabIndex = -1;
  const heading = document.createElement("h3");
  heading.textContent = `第 ${number} 轮`;
  const format = document.createElement("span");
  format.textContent = number === 1 ? "独立发言" : "交叉回应";
  heading.append(format);
  const list = document.createElement("ol");
  list.className = "meeting-turns";

  section.append(heading, list);
  roundsContainer.hidden = false;
  appendToRecord(roundsContainer, roundsContainer, section);

  for (const turn of turns) {
    const seat = participants.indexOf(turn.person);
    roomState.textContent = `${turn.person}发言`;
    highlightSeat(seat);
    await speakerPause(210);
    appendToRecord(roundsContainer, list, renderTurn(turn, seat));
    await speakerPause(390);
  }
  highlightSeat();
}

function roundtableCitation(number) {
  const target = document.getElementById(`meeting-source-${number}`);
  if (!target) return null;

  const link = document.createElement("a");
  link.className = "citation-link";
  link.href = `#${target.id}`;
  link.textContent = `[${number}]`;
  link.setAttribute("aria-label", `查看参考资料 ${number}`);
  link.addEventListener("click", (event) => {
    event.preventDefault();
    sourceDetails.open = true;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "nearest" });
  });
  return link;
}

function renderReferences(sources) {
  const people = new Map();
  for (const { number, person, text, title, url } of sources) {
    if (!people.has(person)) {
      const group = document.createElement("section");
      const heading = document.createElement("h3");
      heading.textContent = person;
      const list = document.createElement("ol");
      group.append(heading, list);
      people.set(person, { group, list });
    }
    const item = document.createElement("li");
    item.id = `meeting-source-${number}`;
    item.tabIndex = -1;
    const label = document.createElement("strong");
    label.textContent = `[${number}] `;
    if (url && URL.canParse(url) && new URL(url).protocol === "https:") {
      const link = document.createElement("a");
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = title || "查看网页";
      label.append(link);
    } else {
      label.append("资料片段");
    }
    const excerpt = document.createElement("p");
    excerpt.textContent = text;
    item.append(label, excerpt);
    people.get(person).list.append(item);
  }
  references.replaceChildren(...Array.from(people.values(), ({ group }) => group));
  sourceDetails.hidden = !sources.length;
  sourceDetails.open = false;
  document.querySelector("#meeting-sources-label").textContent = `参考资料（${sources.length}）`;
}

function setupAgenda(maxRounds) {
  const steps = Array.from({ length: maxRounds }, (_, index) => {
    const item = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = `第 ${index + 1} 轮`;
    const state = document.createElement("span");
    state.textContent = "待开始";
    item.append(label, state);
    return item;
  });
  agendaSteps.replaceChildren(...steps);
  agenda.hidden = false;
}

function updateAgenda(completed, running, pendingText = "未完成") {
  Array.from(agendaSteps.children).forEach((item, index) => {
    const number = index + 1;
    const done = number <= completed;
    const active = running && number === completed + 1;
    item.dataset.status = done ? "done" : "pending";
    if (active) item.setAttribute("aria-current", "step");
    else item.removeAttribute("aria-current");

    item.lastElementChild.textContent = done ? "已完成" : active ? "进行中" : running ? "待开始" : pendingText;
    if (done && item.firstElementChild.tagName !== "A") {
      const link = document.createElement("a");
      link.href = `#meeting-round-${number}`;
      link.textContent = item.firstElementChild.textContent;
      link.addEventListener("click", (event) => {
        const round = document.getElementById(`meeting-round-${number}`);
        if (!round) return;
        event.preventDefault();
        round.focus({ preventScroll: true });
        roundsContainer.scrollTop += round.getBoundingClientRect().top - roundsContainer.getBoundingClientRect().top;
        roundsContainer.scrollIntoView({ block: "nearest" });
      });
      item.firstElementChild.replaceWith(link);
    }
  });
}

function renderSummary(text) {
  const titlePattern = /^(?:#{1,6}\s*|[-*]\s+)?(?:[一二三四\d]+[.、]\s*)?(?:\*\*|【)?(结论|可执行方案|适用条件|分歧)(?:(?:\*\*)?\s*[：:]\s*(?:\*\*)?|】\s*|(?:\*\*)?\s*$)\s*(.*)$/;
  const sections = [{ title: "", lines: [] }];
  let fence = "";
  for (const line of text.split("\n")) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    const match = !fence && line.trim().match(titlePattern);
    if (match) sections.push({ title: match[1], lines: [match[2]] });
    else sections.at(-1).lines.push(line);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1].startsWith(fence) && !marker[2].trim()) fence = "";
    }
  }

  const content = [];
  for (const { title, lines } of sections) {
    const body = lines.join("\n").trim();
    if (!title && !body) continue;

    const statement = document.createElement("div");
    renderMarkdown(statement, body, roundtableCitation);
    if (!title) {
      content.push(statement);
      continue;
    }
    const section = document.createElement("section");
    const heading = document.createElement("h4");
    heading.textContent = title;
    section.append(heading, statement);
    content.push(section);
  }
  document.querySelector("#meeting-summary").replaceChildren(...content);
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

async function startMeeting() {
  if (!currentPlan || startButton.disabled) return;

  const { topic, participants, plan_id } = currentPlan;
  const max_rounds = Number(roundBudget.value);
  setBusy(true);
  showStatus("");
  document.querySelector("#meeting-result-topic").textContent = topic;
  setupAgenda(max_rounds);
  roomState.textContent = "资料准备中";
  meetingTally.removeAttribute("data-error");
  meetingTally.textContent = `正在检索名师资料 · 最多 ${max_rounds} 轮`;
  roundsContainer.replaceChildren();
  roundsContainer.hidden = true;
  renderReferences([]);
  conclusion.hidden = true;
  retryButton.hidden = true;
  newMeetingButton.hidden = true;
  progress.max = max_rounds;
  progress.value = 0;
  progress.hidden = false;
  setupPanel.hidden = true;
  records.hidden = false;
  recordLink.href = "#meeting-result";
  recordLink.firstElementChild.textContent = "查看讨论记录";
  recordLink.hidden = false;
  room.focus({ preventScroll: true });
  room.scrollIntoView({ block: "start" });

  let completed = 0;
  try {
    const response = await post("/roundtable/stream", { topic, participants, max_rounds, plan_id }, 300_000);
    for await (const event of meetingEvents(response.body)) {
      if (event.type === "references") {
        renderReferences(event.references);
        roomState.textContent = "第 1 轮";
        updateAgenda(0, true);
        meetingTally.textContent = `正在进行第 1 轮 · 剩余 ${max_rounds} 轮`;
      } else if (event.type === "round") {
        await renderRound(event.turns, event.number, participants);
        completed = event.number;
        const remaining = max_rounds - completed;
        progress.value = completed;
        roomState.textContent = remaining ? "讨论进行中" : "整理纪要";
        updateAgenda(completed, remaining > 0);
        const state = remaining ? `最多还剩 ${remaining} 轮` : "主持人正在整理结论";
        meetingTally.textContent = `已完成 ${completed} / ${max_rounds} 轮 · ${state}`;
      } else if (event.type === "summary") {
        renderSummary(event.summary);
        conclusion.hidden = false;
        roomState.textContent = "讨论结束";
        updateAgenda(completed, false, "未进行");
        const reason = event.finish_reason === "concluded_early" ? "主持人提前结束讨论" : "已到设定轮数上限";
        meetingTally.textContent = `已完成 ${completed} / ${max_rounds} 轮 · ${reason}`;
        progress.hidden = true;
        recordLink.href = "#meeting-conclusion";
        recordLink.firstElementChild.textContent = "查看会议纪要";
        return;
      } else if (event.type === "error") {
        throw new Error(event.detail);
      }
    }
    throw new Error("讨论连接中断，已完成的轮次仍可查看。");
  } catch (error) {
    roomState.textContent = "讨论已中断";
    updateAgenda(completed, false);
    meetingTally.setAttribute("data-error", "");
    meetingTally.textContent = error.name === "TimeoutError" ? "等待讨论超时，已完成的轮次仍可查看。" :
      error instanceof TypeError ? "圆桌连接失败，请重试讨论。" : error.message;
    retryButton.hidden = false;
  } finally {
    highlightSeat();
    progress.hidden = true;
    newMeetingButton.hidden = false;
    setBusy(false);
  }
}

planForm.addEventListener("submit", (event) => {
  event.preventDefault();
  startMeeting();
});

retryButton.addEventListener("click", startMeeting);
