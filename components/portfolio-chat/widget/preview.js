const body = document.body;
const portfolioOrigin = body.dataset.portfolioOrigin;
const close = document.querySelector("#close");
const form = document.querySelector("form");
const input = document.querySelector("#question");
const send = form.querySelector("button");
const welcome = document.querySelector("#welcome");
const messages = document.querySelector("#messages");
const asked = document.querySelector("#asked");
const askedQuote = document.querySelector("#asked-quote");
const askedQuoteText = document.querySelector("#asked-quote-text");
const output = document.querySelector("#output");
const quotePreview = document.querySelector("#quote");
const quoteText = document.querySelector("#quote-text");
const embedded = window.parent !== window;
const shownFollowUps = new Set();
const serviceUnavailable = "The assistant is temporarily unavailable. Try again in a moment.";
let quote = null;
let pending = null;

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

function showQuestion(content, selection) {
  const text = selection?.text ?? "";
  asked.textContent = content;
  askedQuote.hidden = !text;
  askedQuoteText.textContent = text;
  askedQuoteText.title = text;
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

function showAnswer(answer, sources = [], questions = [], parts = [answer], excerptFallback = false, followUpSourceIds = []) {
  const reply = document.createElement("div");
  reply.className = "assistant";
  if (excerptFallback) {
    const notice = document.createElement("p");
    notice.className = "excerptNotice";
    notice.textContent = "Showing a portfolio excerpt because the model reply could not be used.";
    reply.append(notice);
  }
  const text = document.createElement("p");
  text.className = "answer";
  for (const part of parts) {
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
  const citations = viewSources(sources);
  if (citations) reply.append(citations);
  if (questions.length) {
    const followups = document.createElement("div");
    followups.className = "followups";
    followups.setAttribute("aria-label", "Suggested follow-up questions");
    for (const [index, question] of questions.slice(0, 2).entries()) {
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
  output.replaceChildren(reply);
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
  showQuestion(content, selectionContext);
  welcome.hidden = true;
  messages.hidden = false;
  document.querySelector("#chat-content").scrollTop = 0;
  const status = document.createElement("p");
  status.className = "thinking";
  status.textContent = "Thinking...";
  output.replaceChildren(status);
  let receivedReply = false;
  try {
    const pageContext = selectionContext ? undefined : await currentPage();
    if (pending !== request) return;
    const response = await fetch("/api/preview", {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: request.signal,
      credentials: "same-origin", mode: "same-origin", redirect: "error", referrerPolicy: "strict-origin",
      body: JSON.stringify({ messages: [{ role: "user", content }], selectionContext, pageContext, followUpSourceId }),
    });
    receivedReply = true;
    if (pending !== request) return;
    if (!response.ok) {
      showAnswer(response.status === 400 && followUpSourceId ? "This follow-up is no longer available. Try entering a new question." :
        response.status === 400 && selectionContext ? "This selection could not be verified. Select a shorter passage on the current page." :
        response.status === 400 ? "Enter a question of up to 2,000 characters." :
        response.status === 401 || response.status === 403 ? "Chat access was refused. Reopen the chat from the connected portfolio and try again." :
        response.status === 429 ? "Too many requests. Please try again later." : serviceUnavailable);
      return;
    }
    const result = await response.json();
    if (pending !== request) return;
    if (typeof result.answer !== "string" || !result.answer.trim()) throw new Error("Invalid reply");
    showAnswer(result.answer, result.sources, result.followUpQuestions, result.answerParts, result.excerptFallback, result.followUpSourceIds);
  } catch {
    if (pending === request) showAnswer(receivedReply ? serviceUnavailable : "The chat could not reach the server. Check your connection and try again.");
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
  setQuote(null);
  input.value = "";
  showQuestion("");
  output.replaceChildren();
  messages.hidden = true;
  welcome.hidden = false;
  updateSend();
  input.focus();
});

document.querySelector("#remove-quote").addEventListener("click", () => { setQuote(null); input.focus(); });
for (const suggestion of document.querySelectorAll(".suggestions button")) {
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
      if (data.focus) document.querySelector(".panel").focus({ preventScroll: true });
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
