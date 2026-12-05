const form = document.querySelector("#question-form");
const questionField = document.querySelector("#question");
const submitButton = form.querySelector("button");
const status = document.querySelector("#status");
const result = document.querySelector("#result");
const sources = document.querySelector("#sources");
const sourceList = document.querySelector("#source-list");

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
  showStatus("正在检索资料并生成回答…");

  try {
    const response = await fetch("/rag", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, top_k: 3 }),
      signal: AbortSignal.timeout(120_000),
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

    document.querySelector("#result-question").textContent = query;
    document.querySelector("#answer").textContent = payload.answer;
    const docs = Array.isArray(payload.docs) ? payload.docs.filter((doc) => typeof doc === "string" && doc.trim()) : [];
    sourceList.replaceChildren();
    for (const doc of docs) {
      const item = document.createElement("li");
      item.textContent = doc;
      sourceList.append(item);
    }

    sources.open = false;
    sources.hidden = docs.length === 0;
    document.querySelector("#sources-label").textContent = `查看参考资料（${docs.length}）`;
    showStatus("回答已生成。");
    result.hidden = false;
    result.scrollIntoView({ block: "nearest" });
  } catch (error) {
    const message = error.name === "TimeoutError" ? "等待回答超时，请重试。" : "无法连接问答服务，请确认后端已启动。";
    showStatus(message, true);
  } finally {
    submitButton.disabled = false;
  }
});
