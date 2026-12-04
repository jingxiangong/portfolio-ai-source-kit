const body = document.body;
const portfolioOrigin = body.dataset.portfolioOrigin;
const close = document.querySelector("#close");
const form = document.querySelector("form");
const input = document.querySelector("#question");
const send = form.querySelector("button");
const welcome = document.querySelector("#welcome");
const chatContent = document.querySelector("#chat-content");
const messages = document.querySelector("#messages");
const quotePreview = document.querySelector("#quote");
const quoteText = document.querySelector("#quote-text");
const welcomeHeading = welcome.querySelector("h2");
const suggestions = [...welcome.querySelectorAll(".suggestions button")];
const welcomeText = {
  en: {
    heading: "Ask me anything.",
    label: "Suggested questions",
    prompts: [
      "What projects are featured here?",
      "How does the owner approach their work?",
      "Which project should I explore first?",
      "Tell me about the portfolio owner",
    ],
  },
  zh: {
    heading: "想了解什么？",
    label: "推荐问题",
    prompts: [
      "能推荐几个项目吗？",
      "这份作品集的作者是怎么开展设计工作的？",
      "推荐先看哪个项目？",
      "介绍一下这份作品集的作者",
    ],
  },
  ja: {
    heading: "何について知りたいですか？",
    label: "おすすめの質問",
    prompts: [
      "おすすめのプロジェクトをいくつか教えてください。",
      "このポートフォリオの作成者はどのようにデザインに取り組んでいますか？",
      "まずどのプロジェクトを見ればいいですか？",
      "このポートフォリオの作成者について教えてください。",
    ],
  },
};
const embedded = window.parent !== window;
const shownFollowUps = new Set();
const serviceUnavailable = "The assistant is temporarily unavailable. Try again in a moment.";
const maxHistoryPairs = 5;
const maxHistoryMessageLength = 240;
const maxRequestBytes = 16_000;
const encoder = new TextEncoder();
let quote = null;
let pending = null;
let history = [];
let followLatest = true;

function setWelcomeLanguage(language) {
  if (language !== "en" && language !== "zh" && language !== "ja") return;
  const copy = welcomeText[language];
  if (document.documentElement.lang === language) return;
  document.documentElement.lang = language;
  welcomeHeading.textContent = copy.heading;
  welcome.setAttribute("aria-label", copy.label);
  suggestions.forEach((button, index) => { button.querySelector("span").textContent = copy.prompts[index]; });
}

function currentPage() {
  if (!embedded) return;
  // Read at submit time so client-side routing cannot leave a stale page hint.
  return new Promise(resolve => {
    const { port1, port2 } = new MessageChannel();
    function finish(page) {
      clearTimeout(timeout);
      port1.close();
      resolve(page);
    }
    const timeout = setTimeout(finish, 250);
    port1.onmessage = event => finish(event.data);
    window.parent.postMessage({ type: "portfolio-ai:page-context" }, portfolioOrigin, [port2]);
  });
}

function setQuote(selection) {
  quote = selection;
  quotePreview.hidden = !selection;
  const text = selection?.text ?? "";
  quoteText.textContent = text.length > 180 ? `${text.slice(0, 180)}…` : text;
  input.placeholder = selection ? "Ask about this quote..." : "Ask about this portfolio...";
}

function clipHistoryText(text) {
  // Avoid sending half of a character at the truncation boundary.
  return text.trim().slice(0, maxHistoryMessageLength).replace(/[\uD800-\uDBFF]$/u, "").trimEnd();
}

function encodeRequest(content, selectionContext, pageContext, followUpSourceId) {
  const request = { messages: [...history, { role: "user", content }], selectionContext, pageContext, followUpSourceId };
  let encoded = JSON.stringify(request);
  while (encoder.encode(encoded).byteLength > maxRequestBytes && request.messages.length > 1) {
    request.messages = request.messages.slice(2);
    encoded = JSON.stringify(request);
  }
  if (encoder.encode(encoded).byteLength <= maxRequestBytes) return encoded;
}

function scrollToLatest() {
  if (followLatest) chatContent.scrollTop = chatContent.scrollHeight;
}

function createQuestion(content, selection) {
  const question = document.createElement("div");
  question.className = "user";
  question.setAttribute("role", "group");
  question.setAttribute("aria-label", "Your question");
  if (selection?.text) {
    const quote = document.createElement("blockquote");
    quote.className = "messageQuote";
    const icon = document.createElement("img");
    icon.src = "/widget/quote.svg";
    icon.alt = "";
    const text = document.createElement("span");
    text.textContent = selection.text;
    text.title = selection.text;
    quote.append(icon, text);
    question.append(quote);
  }
  const text = document.createElement("p");
  text.textContent = content;
  question.append(text);
  return question;
}

function updateSend() {
  send.disabled = Boolean(pending) || !input.value.trim();
}

function viewSources(sources) {
  const links = document.createElement("div");
  for (const source of sources) {
    let url;
    try { url = new URL(source.href); } catch { continue; }
    if (url.origin !== portfolioOrigin || url.username || url.password || typeof source.section !== "string") continue;
    const link = document.createElement("a");
    link.href = url.href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = `${source.section} ↗`;
    links.append(link);
  }
  if (!links.children.length) return null;
  const metadata = document.createElement("div");
  metadata.className = "metadata";
  const details = document.createElement("details");
  details.className = "sources";
  const summary = document.createElement("summary");
  const count = document.createElement("span");
  count.textContent = String(links.children.length).padStart(2, "0");
  summary.append("Sources", count);
  details.append(summary, links);
  metadata.append(details);
  return metadata;
}

function portfolioUrl(path) {
  try {
    const url = new URL(path, portfolioOrigin);
    if (url.origin === portfolioOrigin && !url.username && !url.password) return url;
  } catch { /* The recommendation may no longer be available. */ }
  return null;
}

function viewRecommendations(groups) {
  const recommendations = document.createDocumentFragment();
  for (const group of groups) {
    const section = document.createElement("section");
    section.className = "recommendationGroup";
    section.setAttribute("aria-label", group.title);
    const heading = document.createElement("h2");
    heading.textContent = group.title;
    section.append(heading);
    for (const item of group.items) {
      const url = portfolioUrl(item.url);
      if (!url || !item.title) continue;
      const link = document.createElement("a");
      link.className = group.kind === "projects" ? "projectCard" : "articleRecommendation";
      link.href = url.href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      const cover = item.cover && portfolioUrl(item.cover);
      if (group.kind === "projects" && cover) {
        const image = document.createElement("img");
        image.src = cover.href;
        image.alt = item.alt ?? "";
        image.loading = "lazy";
        image.decoding = "async";
        link.append(image);
      }
      const copy = document.createElement("div");
      copy.className = "recommendationCopy";
      const title = document.createElement("strong");
      title.textContent = item.title;
      copy.append(title);
      for (const [className, value] of [["recommendationSummary", item.summary], ["recommendationReason", item.reason]]) {
        if (!value) continue;
        const paragraph = document.createElement("span");
        paragraph.className = className;
        paragraph.textContent = value;
        copy.append(paragraph);
      }
      link.append(copy);
      section.append(link);
    }
    if (section.children.length > 1) recommendations.append(section);
  }
  return recommendations;
}

function showAnswer(status, { answer, sources = [], followUpQuestions = [], answerParts = [answer], excerptFallback = false, followUpSourceIds = [], recommendationGroups = [] }) {
  const reply = document.createElement("div");
  reply.className = "assistant";
  reply.setAttribute("role", "group");
  reply.setAttribute("aria-label", "Response");
  if (excerptFallback) {
    const notice = document.createElement("p");
    notice.className = "excerptNotice";
    notice.textContent = "Showing a portfolio excerpt because the model reply could not be used.";
    reply.append(notice);
  }
  const text = document.createElement("p");
  text.className = "answer";
  for (const part of answerParts) {
    if (typeof part === "string") {
      text.append(part);
      continue;
    }
    const link = document.createElement("a");
    link.href = part.href;
    link.textContent = part.text;
    if (!part.href.startsWith("mailto:")) {
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
    text.append(link);
  }
  reply.append(text);
  reply.append(viewRecommendations(recommendationGroups));
  const citations = viewSources(sources);
  if (citations) reply.append(citations);
  if (followUpQuestions.length) {
    const followups = document.createElement("div");
    followups.className = "followups";
    followups.setAttribute("aria-label", "Suggested follow-up questions");
    for (const [index, question] of followUpQuestions.slice(0, 2).entries()) {
      const sourceId = followUpSourceIds[index];
      if (typeof question !== "string" || !question.trim() || shownFollowUps.has(sourceId || question)) continue;
      shownFollowUps.add(sourceId || question);
      const button = document.createElement("button");
      button.type = "button";
      button.title = question;
      const icon = document.createElement("img");
      icon.src = "/widget/followup.svg";
      icon.alt = "";
      const label = document.createElement("span");
      label.textContent = question;
      button.append(icon, label);
      button.addEventListener("click", () => void ask(question, sourceId));
      followups.append(button);
    }
    if (followups.children.length) reply.append(followups);
  }
  status.replaceWith(reply);
  scrollToLatest();
  return text.textContent;
}

async function ask(value, followUpSourceId) {
  const content = value.trim();
  if (!content || pending) return;
  const request = new AbortController();
  pending = request;
  const selectionContext = followUpSourceId ? undefined : quote ?? undefined;
  setQuote(null);
  input.value = "";
  updateSend();
  welcome.hidden = true;
  messages.hidden = false;
  const status = document.createElement("p");
  status.className = "thinking";
  status.textContent = "Thinking...";
  messages.append(createQuestion(content, selectionContext), status);
  followLatest = true;
  scrollToLatest();
  let receivedReply = false;
  try {
    const pageContext = selectionContext ? undefined : await currentPage();
    if (pending !== request) return;
    const requestBody = encodeRequest(content, selectionContext, pageContext, followUpSourceId);
    if (!requestBody) {
      showAnswer(status, { answer: "This request is too large. Shorten your question or selection and try again." });
      return;
    }
    const response = await fetch("/api/preview", {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: request.signal,
      credentials: "same-origin", mode: "same-origin", redirect: "error", referrerPolicy: "strict-origin",
      body: requestBody,
    });
    receivedReply = true;
    if (pending !== request) return;
    if (!response.ok) {
      const answer = response.status === 400 && followUpSourceId ? "This follow-up is no longer available. Try entering a new question." :
        response.status === 400 && selectionContext ? "This selection could not be verified. Select a shorter passage on the current page." :
        response.status === 400 ? "Enter a question of up to 2,000 characters." :
        response.status === 401 || response.status === 403 ? "Chat access was refused. Reopen the chat from the connected portfolio and try again." :
        response.status === 429 ? "Too many requests. Please try again later." : serviceUnavailable;
      showAnswer(status, { answer });
      return;
    }
    const result = await response.json();
    if (pending !== request) return;
    if (typeof result.answer !== "string" || !result.answer.trim()) throw new Error("Invalid reply");
    const answer = showAnswer(status, result);
    history = [...history.slice(-(maxHistoryPairs - 1) * 2), { role: "user", content: clipHistoryText(content) },
      { role: "assistant", content: clipHistoryText(answer) || clipHistoryText(result.answer) }];
  } catch {
    if (pending === request) showAnswer(status, { answer: receivedReply ? serviceUnavailable : "The chat could not reach the server. Check your connection and try again." });
  } finally {
    if (pending === request) {
      pending = null;
      updateSend();
    }
  }
}

document.querySelector("#reset").addEventListener("click", () => {
  pending?.abort();
  pending = null;
  shownFollowUps.clear();
  history = [];
  followLatest = true;
  setQuote(null);
  input.value = "";
  messages.replaceChildren();
  messages.hidden = true;
  welcome.hidden = false;
  updateSend();
  input.focus();
});

chatContent.addEventListener("scroll", () => {
  if (chatContent.clientHeight) followLatest = chatContent.scrollHeight - chatContent.scrollTop - chatContent.clientHeight < 48;
});
document.querySelector("#remove-quote").addEventListener("click", () => { setQuote(null); input.focus(); });
for (const suggestion of suggestions) {
  suggestion.addEventListener("click", () => void ask(suggestion.textContent));
}
form.addEventListener("submit", event => { event.preventDefault(); void ask(input.value); });
input.addEventListener("input", updateSend);
input.addEventListener("keydown", event => {
  if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  void ask(input.value);
});

if (embedded) {
  function closePanel() { window.parent.postMessage({ type: "portfolio-ai:close" }, portfolioOrigin); }
  close.addEventListener("click", closePanel);
  document.addEventListener("keydown", event => { if (event.key === "Escape") closePanel(); });
  window.addEventListener("message", event => {
    if (event.source !== window.parent || event.origin !== portfolioOrigin) return;
    const data = event.data;
    if (data?.type === "portfolio-ai:layout") {
      body.dataset.layout = data.mobile ? "mobile" : "desktop";
      setWelcomeLanguage(data.language);
      if (data.focus) document.querySelector(".panel").focus({ preventScroll: true });
      scrollToLatest();
    }
    if (data?.type === "portfolio-ai:quote" && typeof data.selection?.text === "string") {
      setQuote(data.selection);
      input.focus({ preventScroll: true });
    }
  });
  window.parent.postMessage({ type: "portfolio-ai:ready" }, portfolioOrigin);
} else {
  close.hidden = true;
  if (window.matchMedia("(max-width: 560px)").matches) body.dataset.layout = "mobile";
}
input.disabled = false;
