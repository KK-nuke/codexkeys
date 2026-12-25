const sampleSyllabus = [
  {
    title: "Page 1: How a 2-Stroke Engine Works (Upstroke & Intake)",
    text: "A two stroke engine completes a full power cycle in just two strokes of the piston during one revolution of the crankshaft. As the piston moves upward toward top dead center, it creates a vacuum inside the crankcase below it. This vacuum pulls a fresh mixture of air, fuel, and oil through the intake port into the crankcase. At the same time, the top of the piston compresses the fuel mixture already trapped inside the combustion chamber.",
    takeaways: [
      "A 2-stroke engine finishes one power cycle in 1 crankshaft revolution (2 piston strokes).",
      "Moving up creates a crankcase vacuum that pulls in air, fuel, and oil.",
      "Simultaneously, the piston top compresses the mixture in the combustion chamber."
    ]
  },
  {
    title: "Page 2: Ignition, Power Stroke, and Exhaust",
    text: "When the piston reaches the top of its stroke, the spark plug fires and ignites the compressed air and fuel mixture. The sudden expansion forces the piston downward, spinning the crankshaft and producing power. As the piston moves down, it uncovers the exhaust port so spent gases can escape, while also compressing the fresh mixture in the crankcase. That fresh charge then flows through the transfer port into the cylinder, pushing out the remaining exhaust.",
    takeaways: [
      "Spark ignition drives the piston down to turn the crankshaft and generate power.",
      "The downward stroke uncovers the exhaust port and pressurizes the crankcase.",
      "Fresh charge enters via the transfer port and pushes out remaining exhaust."
    ]
  }
];

const GEMINI_MODELS = [
  "gemini-3.5-flash",
  "gemini-3.5-flash-lite",
  "gemini-3.6-flash"
];
const SYLLABUS_CACHE_PREFIX = "codexkey_syllabus_v1_";

let syllabus = [...sampleSyllabus];
let currentPage = 0;
let currentIndex = 0;
let errors = 0;
let totalTyped = 0;
let startTime = null;
let pageFinished = false;
let statsTimer = null;

const typingArea = document.getElementById("typing-area");
const chapterTitle = document.getElementById("chapter-title");
const timerEl = document.getElementById("timer");
const wpmEl = document.getElementById("wpm");
const accuracyEl = document.getElementById("accuracy");
const pageIndicatorEl = document.getElementById("page-indicator");
const statusHint = document.getElementById("status-hint");
const recapCard = document.getElementById("recap-card");
const recapList = document.getElementById("recap-list");
const apiKeyInput = document.getElementById("api-key-input");
const topicInput = document.getElementById("topic-input");
const pagesSelect = document.getElementById("pages-select");
const generateBtn = document.getElementById("generate-btn");

if (apiKeyInput) {
  apiKeyInput.value = localStorage.getItem("codexkey_gemini_key") || "";
}

function getCachedSyllabus(topic, pages) {
  const key = `${SYLLABUS_CACHE_PREFIX}${topic.toLowerCase().trim()}_${pages}`;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length ? parsed : null;
  } catch {
    return null;
  }
}

function setCachedSyllabus(topic, pages, data) {
  const key = `${SYLLABUS_CACHE_PREFIX}${topic.toLowerCase().trim()}_${pages}`;
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

function extractJsonArray(rawText) {
  if (!rawText) return null;
  const cleaned = rawText
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```$/i, "")
    .trim();

  const parsed = JSON.parse(cleaned);
  if (Array.isArray(parsed)) return parsed;
  if (parsed && Array.isArray(parsed.pages)) return parsed.pages;
  if (parsed && Array.isArray(parsed.syllabus)) return parsed.syllabus;
  return null;
}

function triggerAnim(el, className, duration = 160) {
  if (!el) return;
  el.classList.remove(className);
  void el.offsetWidth;
  el.classList.add(className);
  setTimeout(() => el.classList.remove(className), duration);
}

function setHint(message, isError = false) {
  if (!statusHint) return;
  statusHint.textContent = message;
  statusHint.classList.toggle("error-hint", isError);
}

function formatTime(ms) {
  const totalSec = Math.floor(ms / 1000);
  const mins = String(Math.floor(totalSec / 60)).padStart(2, "0");
  const secs = String(totalSec % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

function stopStatsTimer() {
  if (statsTimer) {
    clearInterval(statsTimer);
    statsTimer = null;
  }
}

function updateStats() {
  if (!startTime) {
    timerEl.textContent = "00:00";
    wpmEl.textContent = "0";
    accuracyEl.textContent = "100";
    return;
  }

  const elapsedMs = Date.now() - startTime;
  const elapsedMinutes = Math.max(elapsedMs / 60000, 0.005);
  const rawWpm = (currentIndex / 5) / elapsedMinutes;
  const wpm = rawWpm < 10 ? rawWpm.toFixed(1) : Math.round(rawWpm);
  const accuracy = totalTyped > 0
    ? Math.round(((totalTyped - errors) / totalTyped) * 100)
    : 100;

  timerEl.textContent = formatTime(elapsedMs);
  wpmEl.textContent = wpm;
  accuracyEl.textContent = Math.max(0, accuracy);
}

function showRecap(page) {
  stopStatsTimer();
  updateStats();

  const items = Array.isArray(page.takeaways) && page.takeaways.length > 0
    ? page.takeaways
    : ["Nice work completing this page!"];

  recapList.innerHTML = "";
  items.forEach((point) => {
    const li = document.createElement("li");
    li.textContent = point;
    recapList.appendChild(li);
  });

  recapCard.classList.remove("hidden");
  setHint("Page complete! Review your Key Takeaways below, then press Enter for the next page.");
}

function loadPage(index) {
  stopStatsTimer();
  currentPage = index;
  currentIndex = 0;
  errors = 0;
  totalTyped = 0;
  startTime = null;
  pageFinished = false;

  recapCard.classList.add("hidden");
  recapList.innerHTML = "";
  setHint("Click the text area above and start typing. Mistakes lock on the letter until fixed.");

  const page = syllabus[currentPage];
  chapterTitle.textContent = page.title;
  pageIndicatorEl.textContent = `${currentPage + 1} / ${syllabus.length}`;
  timerEl.textContent = "00:00";
  wpmEl.textContent = "0";
  accuracyEl.textContent = "100";

  typingArea.innerHTML = "";
  let wordSpan = document.createElement("span");
  wordSpan.className = "word";

  for (let i = 0; i < page.text.length; i++) {
    const ch = page.text[i];
    const span = document.createElement("span");
    span.classList.add("char");
    if (ch === " ") span.classList.add("space");
    if (i === 0) span.classList.add("current");
    span.textContent = ch;

    if (ch === " ") {
      typingArea.appendChild(wordSpan);
      typingArea.appendChild(span);
      wordSpan = document.createElement("span");
      wordSpan.className = "word";
    } else {
      wordSpan.appendChild(span);
    }
  }
  if (wordSpan.childNodes.length > 0) {
    typingArea.appendChild(wordSpan);
  }

  typingArea.focus();
}

typingArea.addEventListener("keydown", (e) => {
  const chars = typingArea.querySelectorAll(".char");

  if (pageFinished && e.key === "Enter") {
    if (currentPage < syllabus.length - 1) {
      loadPage(currentPage + 1);
    }
    return;
  }

  if (e.key.length > 1 && e.key !== "Backspace") return;
  e.preventDefault();

  if (!startTime) {
    startTime = Date.now();
    statsTimer = setInterval(() => {
      if (!pageFinished) updateStats();
    }, 250);
  }

  if (e.key === "Backspace") {
    if (currentIndex > 0) {
      chars[currentIndex]?.classList.remove("current", "incorrect");
      currentIndex--;
      chars[currentIndex].classList.remove("correct", "incorrect");
      chars[currentIndex].classList.add("current");
      triggerAnim(chars[currentIndex], "pop", 120);
      setHint("Stepped back one character.");
    }
    return;
  }

  if (currentIndex >= chars.length) return;

  const currentChar = chars[currentIndex];
  const expected = currentChar.textContent;
  totalTyped++;

  if (e.key === expected) {
    currentChar.classList.remove("current", "incorrect");
    currentChar.classList.add("correct");
    triggerAnim(currentChar, "pop", 140);
    setHint("Clean stroke — keep going.");

    currentIndex++;
    if (currentIndex < chars.length) {
      chars[currentIndex].classList.add("current");
    } else {
      pageFinished = true;
      showRecap(syllabus[currentPage]);
    }
  } else {
    errors++;
    currentChar.classList.remove("correct");
    currentChar.classList.add("incorrect", "current");
    triggerAnim(currentChar, "shake", 160);
    triggerAnim(typingArea, "error-shake", 160);

    const expectedLabel = expected === " " ? "SPACE" : `'${expected}'`;
    const typedLabel = e.key === " " ? "SPACE" : `'${e.key}'`;
    setHint(
      `Wrong key (${typedLabel}) — expected ${expectedLabel}. Fix this spot to continue.`,
      true
    );
  }

  updateStats();
});

document.getElementById("reset-btn").addEventListener("click", () => loadPage(currentPage));
document.getElementById("prev-btn").addEventListener("click", () => {
  if (currentPage > 0) loadPage(currentPage - 1);
});
document.getElementById("next-btn").addEventListener("click", () => {
  if (currentPage < syllabus.length - 1) loadPage(currentPage + 1);
});

async function generateSyllabusFromGemini(topic, pages, apiKey) {
  const prompt = `Create a ${pages}-page typing practice syllabus about "${topic}".
Rules:
- Each page must teach accurate, concrete facts about the topic so typing it builds real understanding.
- Use plain ASCII-friendly text only. No markdown (#, *, backticks), no bullet symbols, no line breaks inside "text".
- Each page should be ~80 to 110 words so it fits a typing screen cleanly.
Return strictly a JSON array of objects with "title", "text", and "takeaways" (an array of 3 short bullet strings summarizing the key facts on that page).`;

  let lastError = null;

  for (const model of GEMINI_MODELS) {
    const endpoint =
  "https://generativelanguage.googleapis.com/v1beta/models/" +
  encodeURIComponent(model) +
  ":generateContent";
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.4
        }
      })
    });

    if (res.status === 404 || res.status === 405) {
      const errText = await res.text();
      lastError = new Error(`${model} returned (${res.status}): ${errText}`);
      continue;
    }

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gemini API error (${res.status}): ${errText}`);
    }

    const data = await res.json();
    const candidate = data?.candidates?.[0];
    const parts = candidate?.content?.parts || [];
    const rawText = parts.map((p) => p.text || "").join("");

    const items = extractJsonArray(rawText);
    if (!Array.isArray(items) || items.length === 0) {
      const reason = candidate?.finishReason || "UNKNOWN";
      throw new Error(`Unexpected syllabus format (finishReason: ${reason}).`);
    }

    return items.map((item, idx) => ({
      title: item.title || `Page ${idx + 1}: ${topic}`,
      text: String(item.text || "").replace(/\s+/g, " ").trim(),
      takeaways: Array.isArray(item.takeaways)
        ? item.takeaways.map((t) => String(t).trim()).filter(Boolean)
        : []
    }));
  }

  throw lastError || new Error("No supported Gemini model responded.");
}

generateBtn.addEventListener("click", async () => {
  const apiKey = apiKeyInput.value.trim();
  const topic = topicInput.value.trim() || "2 stroke engine";
  const pages = Number(pagesSelect.value) || 2;

  const cached = getCachedSyllabus(topic, pages);
  if (cached) {
    syllabus = cached;
    loadPage(0);
    setHint("Loaded from local cache (instant).");
    return;
  }

  if (!apiKey) {
    alert("Paste your Gemini API key first.");
    return;
  }

  localStorage.setItem("codexkey_gemini_key", apiKey);
  generateBtn.disabled = true;
  generateBtn.textContent = "Generating...";
  chapterTitle.textContent = `Building ${pages}-page syllabus for "${topic}"...`;

  try {
    syllabus = await generateSyllabusFromGemini(topic, pages, apiKey);
    setCachedSyllabus(topic, pages, syllabus);
    loadPage(0);
  } catch (err) {
    console.error(err);
    chapterTitle.textContent = "Generation failed — check console or API key.";
    alert(err.message);
  } finally {
    generateBtn.disabled = false;
    generateBtn.textContent = "Load Syllabus";
  }
});

loadPage(0);