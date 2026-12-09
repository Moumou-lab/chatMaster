const form = document.querySelector("#question-form");
const questionField = document.querySelector("#question");
const submitButton = form.querySelector("button");
const result = document.querySelector("#result");
const transcript = document.querySelector("#conversation-turns");
const turnTemplate = document.querySelector("#conversation-turn-template");
const resetConversation = document.querySelector("#reset-conversation");
const isRoleplay = new URLSearchParams(window.location.search).get("mode") === "roleplay";
const history = [];
const contextTurnLimit = 6;

if (isRoleplay) {
  document.title = "师大先生 · 上海高校名师角色扮演";
  const knowledgeNav = document.querySelector("#knowledge-nav");
  const roleplayNav = document.querySelector("#roleplay-nav");
  knowledgeNav.classList.remove("nav-current");
  knowledgeNav.removeAttribute("aria-current");
  roleplayNav.classList.add("nav-current");
  roleplayNav.setAttribute("aria-current", "page");

  document.querySelector("#hero-title").textContent = "与名师对话";
  document.querySelector(".hero-description").textContent = "根据名师档案和公开资料，以第一人称模拟讲述生平与学术经历。";
  document.querySelector(".section-mark").textContent = "师";
  document.querySelector("#ask-title").textContent = "名师角色扮演";
  document.querySelector("#ask-description").textContent = "输入名师姓名和你想问的问题，可附上学校以便查找资料。";
  questionField.placeholder = "例如，介绍上海交大刘江来的科研经历";
  questionField.maxLength = 500;
  document.querySelector("#result-title").textContent = "名师对话记录";

  const examples = [
    "介绍上海交大刘江来的科研经历",
    "介绍复旦大学陆谷孙的词典编纂经历",
    "介绍上海应用技术大学汪小帆的研究方向",
  ];
  document.querySelectorAll(".question-list button").forEach((button, index) => {
    button.firstChild.textContent = examples[index] + " ";
  });
}

function secureLink(value) {
  if (typeof value !== "string" || !value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

function externalLink(url, label) {
  const link = document.createElement("a");
  link.href = url.href;
  link.textContent = label;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

const initialPlaceholder = questionField.placeholder;

resetConversation.addEventListener("click", () => {
  history.length = 0;
  transcript.replaceChildren();
  result.hidden = true;
  form.reset();
  questionField.setCustomValidity("");
  questionField.placeholder = initialPlaceholder;
  questionField.focus();
});

function renderAnswer(turn, payload) {
  if (isRoleplay) {
    const panel = turn.querySelector(".person-panel");
    panel.querySelector(".person-name").textContent = payload.person;
    panel.querySelector(".person-avatar").textContent = Array.from(payload.person)[0] || "师";
    panel.hidden = false;
  }

  const answer = turn.querySelector(".answer");
  answer.textContent = payload.answer;
  answer.hidden = false;
  const list = turn.querySelector(".turn-source-list");
  const docs = Array.isArray(payload.docs) ? payload.docs.filter((doc) => typeof doc === "string" && doc.trim()) : [];
  docs.forEach((doc, index) => {
    const item = document.createElement("li");
    item.textContent = isRoleplay ? `[库${index + 1}] ${doc}` : doc;
    list.append(item);
  });
  if (isRoleplay && Array.isArray(payload.web_sources)) {
    payload.web_sources.forEach((source, index) => {
      const url = secureLink(source.url);
      if (!url) return;
      const item = document.createElement("li");
      item.append(`[网${index + 1}] `, externalLink(url, source.title));
      list.append(item);
    });
  }
  if (list.childElementCount) {
    turn.querySelector(".turn-sources").hidden = false;
    turn.querySelector("summary").textContent = `查看参考资料（${list.childElementCount}）`;
  }
  const status = turn.querySelector(".status");
  if (payload.web_unavailable) {
    status.textContent = "已根据库内资料生成回答。联网补充暂不可用。";
  } else if (isRoleplay && !payload.web_sources?.length && docs.length) {
    status.textContent = "已根据库内资料生成回答，未找到可用的联网资料。";
  } else {
    status.hidden = true;
  }
}

for (const button of document.querySelectorAll(".question-list button")) {
  button.addEventListener("click", () => {
    questionField.value = button.firstChild.textContent.trim();
    questionField.setCustomValidity("");
    questionField.focus();
  });
}

questionField.addEventListener("input", () => questionField.setCustomValidity(""));
questionField.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    if (!submitButton.disabled) form.requestSubmit();
  }
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (submitButton.disabled) return;
  const query = questionField.value.trim();
  if (!query) {
    questionField.setCustomValidity("请输入问题。");
    questionField.reportValidity();
    return;
  }

  const turn = turnTemplate.content.firstElementChild.cloneNode(true);
  turn.querySelector(".turn-question").textContent = query;
  const status = turn.querySelector(".status");
  status.textContent = isRoleplay ? "正在查找资料并生成名师回答…" : "正在检索资料并生成回答…";
  transcript.append(turn);
  result.hidden = false;
  turn.focus({ preventScroll: true });
  turn.scrollIntoView({ block: "start" });
  questionField.value = "";
  submitButton.disabled = true;
  resetConversation.disabled = true;

  try {
    const body = { query, history: history.slice(-contextTurnLimit) };
    if (!isRoleplay) body.top_k = 3;
    const response = await fetch(isRoleplay ? "/roleplay" : "/rag", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(isRoleplay ? 180_000 : 120_000),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(typeof payload.detail === "string" ? payload.detail : "问答服务暂时不可用，请稍后重试。");
    }
    if (typeof payload.answer !== "string" || !payload.answer.trim() || (isRoleplay && !payload.person)) {
      throw new Error("本次没有生成回答，请重试。");
    }

    renderAnswer(turn, payload);
    history.push({
      query,
      answer: payload.answer.slice(0, 1800),
      ...(isRoleplay ? { person: payload.person } : {}),
    });
    if (history.length > contextTurnLimit) history.shift();
    questionField.placeholder = isRoleplay ? `继续向${payload.person}提问…` : "可以接着追问，或换个话题…";
    if (document.activeElement === turn) turn.scrollIntoView({ block: "start" });
  } catch (error) {
    let message = error.message;
    if (error.name === "TimeoutError") message = "等待回答超时，请重试。";
    if (error instanceof TypeError) message = "无法连接问答服务，请确认后端已启动。";
    status.textContent = message;
    status.setAttribute("data-error", "");
    if (!questionField.value) questionField.value = query;
  } finally {
    submitButton.disabled = false;
    resetConversation.disabled = false;
  }
});
