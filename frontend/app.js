const form = document.querySelector("#question-form");
const questionField = document.querySelector("#question");
const submitButton = form.querySelector("button");
const status = document.querySelector("#status");
const result = document.querySelector("#result");
const sources = document.querySelector("#sources");
const sourceList = document.querySelector("#source-list");

const isRoleplay = new URLSearchParams(window.location.search).get("mode") === "roleplay";
const resultTitle = document.querySelector("#result-title");
const personPanel = document.querySelector("#person-panel");

if (isRoleplay) {
  document.title = "师大先生 · 名师角色扮演";
  const knowledgeNav = document.querySelector("#knowledge-nav");
  const roleplayNav = document.querySelector("#roleplay-nav");
  knowledgeNav.classList.remove("nav-current");
  knowledgeNav.removeAttribute("aria-current");
  roleplayNav.classList.add("nav-current");
  roleplayNav.setAttribute("aria-current", "page");

  document.querySelector("#hero-title").textContent = "与名师对话";
  document.querySelector(".hero-label").lastChild.textContent = " 名师角色扮演";
  document.querySelector(".hero-description").textContent = "从个人简介和公开资料出发，听名师用第一人称讲述自己的经历与学术。";
  document.querySelector(".section-mark").textContent = "师";
  document.querySelector("#ask-title").textContent = "名师角色扮演";
  document.querySelector("#ask-description").textContent = "输入一位名师的姓名或想问的问题，我会查找简介，并联网补充相关资料。";
  questionField.placeholder = "例如，介绍曹锡华的学术贡献";
  questionField.maxLength = 500;
  resultTitle.textContent = "名师模拟回答";

  const examples = ["介绍曹锡华", "曹孚是如何理解教育的？", "介绍钱学森的求学经历"];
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

function renderPerson(payload) {
  personPanel.hidden = !isRoleplay;
  if (!isRoleplay) return;

  document.querySelector("#person-name").textContent = payload.person;
  document.querySelector("#person-initial").textContent = Array.from(payload.person)[0] || "师";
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

function showStatus(message, isError = false) {
  status.textContent = message;
  status.toggleAttribute("data-error", isError);
  status.hidden = !message;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (submitButton.disabled) return;

  const query = questionField.value.trim();
  if (!query) {
    questionField.setCustomValidity("请输入问题。");
    questionField.reportValidity();
    return;
  }

  submitButton.disabled = true;
  result.hidden = true;
  showStatus(isRoleplay ? "正在检索个人简介、补充公开资料并生成回答…" : "正在检索资料并生成回答…");

  try {
    const response = await fetch(isRoleplay ? "/roleplay" : "/rag", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(isRoleplay ? { query } : { query, top_k: 3 }),
      signal: AbortSignal.timeout(isRoleplay ? 180_000 : 120_000),
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = typeof payload.detail === "string" ? payload.detail : "";
      showStatus(detail || "问答服务暂时不可用，请稍后重试。", true);
      return;
    }
    if (typeof payload.answer !== "string" || !payload.answer.trim()) {
      showStatus("本次没有生成回答，请重试。", true);
      return;
    }

    renderPerson(payload);
    document.querySelector("#result-question").textContent = query;
    document.querySelector("#answer").textContent = payload.answer;
    const docs = Array.isArray(payload.docs) ? payload.docs.filter((doc) => typeof doc === "string" && doc.trim()) : [];
    sourceList.replaceChildren();
    docs.forEach((doc, index) => {
      const item = document.createElement("li");
      item.textContent = isRoleplay ? `[库${index + 1}] ${doc}` : doc;
      sourceList.append(item);
    });
    if (isRoleplay && Array.isArray(payload.web_sources)) {
      payload.web_sources.forEach((source, index) => {
        const url = secureLink(source.url);
        if (!url) return;
        const item = document.createElement("li");
        item.append(`[网${index + 1}] `, externalLink(url, source.title));
        sourceList.append(item);
      });
    }

    sources.open = false;
    sources.hidden = sourceList.childElementCount === 0;
    document.querySelector("#sources-label").textContent = `查看参考资料（${sourceList.childElementCount}）`;
    if (payload.web_unavailable) {
      showStatus("已根据库内资料生成回答。联网补充暂不可用。");
    } else if (isRoleplay && !payload.web_sources?.length && docs.length) {
      showStatus("已根据库内资料生成回答，未找到可用的联网资料。");
    } else {
      showStatus("回答已生成。");
    }
    result.hidden = false;
    result.scrollIntoView({ block: "nearest" });
  } catch (error) {
    const message = error.name === "TimeoutError" ? "等待回答超时，请重试。" : "无法连接问答服务，请确认后端已启动。";
    showStatus(message, true);
  } finally {
    submitButton.disabled = false;
  }
});
