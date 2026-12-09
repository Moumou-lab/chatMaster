const form = document.querySelector("#question-form");
const questionField = document.querySelector("#question");
const count = document.querySelector("#question-count");
const submitButton = form.querySelector("button");
const result = document.querySelector("#result");
const transcript = document.querySelector("#conversation-turns");
const turnTemplate = document.querySelector("#conversation-turn-template");
const resetConversation = document.querySelector("#reset-conversation");
const welcome = document.querySelector("#chat-welcome");
const prompts = document.querySelectorAll(".starter-list button");
const isRoleplay = new URLSearchParams(window.location.search).get("mode") === "roleplay";
const history = [];
const contextTurnLimit = 6;

if (isRoleplay) {
  document.title = "名师角色扮演 · 师大先生";
  document.querySelector("#knowledge-nav").removeAttribute("aria-current");
  document.querySelector("#roleplay-nav").setAttribute("aria-current", "page");

  document.querySelector("#welcome-title").textContent = "想和哪位名师聊聊？";
  document.querySelector("#welcome-description").textContent = "输入名师姓名开启对话。AI 依据人物资料模拟第一人称回答。";
  document.querySelector("#chat-mark").textContent = "谈";
  questionField.placeholder = "写下想对哪位名师说的话…";
  result.setAttribute("aria-label", "名师角色扮演对话");

  const examples = [
    "孟宪承先生，您理想中的大学是什么样的？",
    "吕思勉先生，您为什么写《白话本国史》？",
    "刘佛年先生，您如何理解师范教育？",
  ];
  prompts.forEach((button, index) => {
    button.firstElementChild.textContent = examples[index];
  });
}

const initialPlaceholder = questionField.placeholder;

function fitComposer() {
  questionField.style.height = "auto";
  questionField.style.height = `${questionField.scrollHeight}px`;
}

function updateComposer() {
  count.textContent = `${questionField.value.length} / ${questionField.maxLength}`;
  questionField.setCustomValidity("");
  fitComposer();
}

const viewport = window.visualViewport;
if (viewport) {
  // Some mobile browsers shrink only the visual viewport when the keyboard opens.
  const resizeChat = () => {
    document.body.style.setProperty("--chat-viewport", viewport.scale === 1 ? `${viewport.height}px` : "");
    fitComposer();
  };
  viewport.addEventListener("resize", resizeChat);
  resizeChat();
}

resetConversation.addEventListener("click", () => {
  history.length = 0;
  transcript.replaceChildren();
  welcome.hidden = false;
  result.scrollTop = 0;
  resetConversation.hidden = true;
  form.reset();
  questionField.placeholder = initialPlaceholder;
  updateComposer();
  questionField.focus();
});

function knowledgeSource(doc, index) {
  const text = doc.trim();
  const heading = /^(?:【([^\n】]+)】|#{1,6}\s+([^\n]+))[^\S\n]*(?:\n|$)/.exec(text);
  const body = heading ? text.slice(heading[0].length).trim() || text : text;
  const card = document.createElement("details");
  card.className = "chat-source";
  const summary = document.createElement("summary");
  const number = document.createElement("span");
  number.className = "chat-source-number";
  number.textContent = `库${index + 1}`;
  const caption = document.createElement("div");
  const title = document.createElement("strong");
  title.textContent = heading?.[1] || heading?.[2] || "库内资料片段";
  const preview = document.createElement("span");
  preview.className = "chat-source-preview";
  preview.textContent = body.slice(0, 200);
  caption.append(title, preview);
  summary.append(number, caption);
  const passage = document.createElement("p");
  passage.className = "chat-source-body";
  passage.textContent = body;
  card.append(summary, passage);
  return card;
}

function webSource(source, index) {
  if (typeof source?.url !== "string") return null;
  let url;
  try {
    url = new URL(source.url);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;

  const item = document.createElement("li");
  item.className = "chat-web-source";
  const link = document.createElement("a");
  link.href = url.href;
  link.textContent = source.title || "查看网页";
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  item.append(`[网${index + 1}] `, link);
  return item;
}

function renderAnswer(turn, payload) {
  if (isRoleplay) {
    turn.querySelector(".person-name").textContent = payload.person;
    turn.querySelector(".person-avatar").textContent = Array.from(payload.person)[0];
    turn.querySelector(".person-meta").hidden = false;
  }

  const answer = turn.querySelector(".answer");
  renderMarkdown(answer, payload.answer);
  answer.hidden = false;
  const list = turn.querySelector(".turn-source-list");
  const docs = Array.isArray(payload.docs) ? payload.docs : [];
  docs.forEach((doc, index) => {
    if (typeof doc !== "string" || !doc.trim()) return;
    const item = document.createElement("li");
    item.append(knowledgeSource(doc, index));
    list.append(item);
  });
  if (Array.isArray(payload.web_sources)) {
    payload.web_sources.forEach((source, index) => {
      const item = webSource(source, index);
      if (item) list.append(item);
    });
  }
  if (list.childElementCount) {
    const sources = turn.querySelector(".turn-sources");
    sources.querySelector("summary").textContent = `参考资料（${list.childElementCount}）`;
    sources.hidden = false;
  }
}

for (const button of prompts) {
  button.addEventListener("click", () => {
    questionField.value = `华东师范大学${button.firstElementChild.textContent}`;
    updateComposer();
    questionField.focus();
  });
}

questionField.addEventListener("input", updateComposer);
questionField.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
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
  const label = submitButton.firstElementChild;
  transcript.append(turn);
  welcome.hidden = true;
  resetConversation.hidden = false;
  status.setAttribute("data-pending", "");
  status.textContent = isRoleplay ? "正在查找资料并生成名师回答…" : "正在检索资料并生成回答…";
  questionField.value = "";
  updateComposer();
  if (document.activeElement === submitButton) questionField.focus({ preventScroll: true });
  result.scrollTop = result.scrollHeight;
  submitButton.disabled = true;
  label.textContent = "生成中";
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
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(typeof payload?.detail === "string" ? payload.detail : "问答服务暂时不可用，请稍后重试。");
    }
    if (typeof payload?.answer !== "string" || !payload.answer.trim() ||
        (isRoleplay && (typeof payload.person !== "string" || !payload.person.trim()))) {
      throw new Error("本次没有生成回答，请重试。");
    }

    const follow = result.scrollHeight - result.scrollTop - result.clientHeight < 40;
    renderAnswer(turn, payload);
    if (payload.web_unavailable) status.textContent = "已根据库内资料生成回答。联网补充暂不可用。";
    else {
      status.textContent = "回答已生成。";
      status.classList.add("sr-only");
    }
    if (follow) {
      const question = turn.querySelector(".turn-question");
      const anchor = question.offsetHeight < result.clientHeight / 2 ? question : turn.querySelector(".assistant-heading");
      result.scrollTop += anchor.getBoundingClientRect().top - result.getBoundingClientRect().top - 14;
    }

    history.push({
      query,
      answer: payload.answer.slice(0, 1800),
      ...(isRoleplay ? { person: payload.person } : {}),
    });
    if (history.length > contextTurnLimit) history.shift();
    questionField.placeholder = isRoleplay ? `继续向${payload.person}提问…` : "可以接着追问，或换个话题…";
  } catch (error) {
    let message = error.message;
    if (error.name === "TimeoutError") message = "等待回答超时，请重试。";
    if (error instanceof TypeError) message = "无法连接问答服务，请确认后端已启动。";
    status.textContent = message;
    status.setAttribute("data-error", "");
    if (!questionField.value) {
      questionField.value = query;
      updateComposer();
    }
  } finally {
    status.removeAttribute("data-pending");
    submitButton.disabled = false;
    resetConversation.disabled = false;
    label.textContent = "发送";
  }
});
