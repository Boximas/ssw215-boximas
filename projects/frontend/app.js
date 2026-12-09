const game = document.getElementById("game");
const startPanel = document.getElementById("start-panel");
const figuresPanel = document.getElementById("figures-panel");
const figuresList = document.getElementById("figures-list");
const figuresNote = document.getElementById("figures-note");
const difficultySelect = document.getElementById("difficulty-select");
const roundContent = document.getElementById("round-content");
const revealPanel = document.getElementById("reveal-panel");
const revealName = document.getElementById("reveal-name");
const revealText = document.getElementById("reveal-text");
const revealScore = document.getElementById("reveal-score");
const revealAiBadge = revealPanel.querySelector(".badge--ai");
const progress = document.getElementById("progress");
const clueList = document.getElementById("clue-list");
const guessList = document.getElementById("guess-list");
const guessForm = document.getElementById("guess-form");
const guessInput = document.getElementById("guess-input");
const guessBtn = document.getElementById("guess-btn");
const skipBtn = document.getElementById("skip-btn");
const giveUpBtn = document.getElementById("give-up-btn");
const startBtn = document.getElementById("start-btn");
const resumeBtn = document.getElementById("resume-btn");
const newGameBtn = document.getElementById("new-game-btn");
const figuresBtn = document.getElementById("figures-btn");
const figuresHomeBtn = document.getElementById("figures-home-btn");
const homeBtn = document.getElementById("home-btn");
const newRoundBtn = document.getElementById("new-round-btn");
const statusMsg = document.getElementById("status-msg");
const statPlayed = document.getElementById("stat-played");
const statCorrect = document.getElementById("stat-correct");
const statStreak = document.getElementById("stat-streak");
const historyList = document.getElementById("history-list");
const aiSpinner = document.getElementById("ai-spinner");
const aiFallbackBtn = document.getElementById("ai-fallback-btn");
const suggestionPanel = document.getElementById("suggestion-panel");
const suggestionName = document.getElementById("suggestion-name");
const suggestionKind = document.getElementById("suggestion-kind");
const suggestionOriginal = document.getElementById("suggestion-original");
const suggestionExplanation = document.getElementById("suggestion-explanation");
const confirmYesBtn = document.getElementById("confirm-yes-btn");
const confirmNoBtn = document.getElementById("confirm-no-btn");

let currentRound = null;
let fallbackGuess = null;
const storedDifficulty = localStorage.getItem("mysteryFigureDifficulty");
if (["Easy", "Normal", "Hard"].includes(storedDifficulty)) {
  difficultySelect.value = storedDifficulty;
}

async function apiRequest(method, path, body) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);
  const options = {
    method,
    headers: { Accept: "application/json" },
    signal: controller.signal,
  };
  if (body !== undefined) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  try {
    const response = await fetch(path, options);
    const data =
      response.status === 204
        ? null
        : await response.json().catch(() => null);
    return { status: response.status, data };
  } catch {
    return { status: 0, data: null };
  } finally {
    clearTimeout(timeout);
  }
}

function setStatus(message, isError = false) {
  statusMsg.textContent = message;
  statusMsg.classList.toggle("is-error", isError);
}

function updateControls() {
  const status = game.dataset.status;
  const isPlaying = status === "playing";
  const isChecking = status === "checking";
  const isConfirming = status === "confirming";
  const canResume = currentRound?.status === "playing";
  const difficultyChanged =
    canResume && difficultySelect.value !== currentRound.difficulty;

  guessInput.disabled = !isPlaying;
  guessBtn.disabled =
    !isPlaying ||
    isChecking ||
    guessInput.value.trim().length === 0;
  skipBtn.disabled =
    !isPlaying ||
    isConfirming ||
    !currentRound ||
    currentRound.clues_revealed >= currentRound.total_clues;
  giveUpBtn.disabled =
    !isPlaying ||
    isChecking ||
    isConfirming ||
    !currentRound ||
    currentRound.clues_revealed < currentRound.total_clues;
  giveUpBtn.classList.toggle(
    "hidden",
    !isPlaying ||
      isConfirming ||
      !currentRound ||
      currentRound.clues_revealed < currentRound.total_clues
  );
  startBtn.disabled = isChecking;
  startBtn.classList.toggle("hidden", canResume);
  resumeBtn.disabled = isChecking;
  resumeBtn.classList.toggle("hidden", !canResume);
  newGameBtn.disabled = isChecking;
  newGameBtn.classList.toggle("hidden", !difficultyChanged);
  figuresBtn.disabled = isChecking;
  figuresHomeBtn.disabled = isChecking;
  difficultySelect.disabled = isChecking;
  homeBtn.disabled = isChecking;
  homeBtn.classList.toggle("hidden", status === "idle");
  newRoundBtn.disabled = isChecking;
  aiFallbackBtn.disabled = !isPlaying || isChecking;
  confirmYesBtn.disabled = isChecking;
  confirmNoBtn.disabled = isChecking;
  guessForm.setAttribute(
    "aria-busy",
    status === "checking" ? "true" : "false"
  );
  aiSpinner.classList.toggle("hidden", status !== "checking");
}

function renderStats(stats) {
  statPlayed.textContent = String(stats.played);
  statCorrect.textContent = String(stats.correct);
  statStreak.textContent = String(stats.streak);
}

function renderHistory(rounds) {
  historyList.replaceChildren();
  rounds.forEach((round) => {
    const item = document.createElement("li");
    item.className = "history-card";
    item.dataset.roundId = String(round.id);
    item.dataset.figureId = String(round.figure.slug);
    item.dataset.result = round.correct ? "correct" : "incorrect";
    item.dataset.aiAssisted = String(Boolean(round.ai_assisted));

    const heading = document.createElement("div");
    heading.className = "history-card__heading";
    const figureName = document.createElement("span");
    figureName.className = "history-card__figure";
    figureName.textContent = round.figure.name;
    const score = document.createElement("span");
    score.className = "history-card__score";
    score.textContent = `Score ${round.score}`;
    heading.append(figureName, score);

    const meta = document.createElement("div");
    meta.className = "history-card__meta";
    meta.textContent = `${round.correct ? "Correct" : "Incorrect"} · ${round.clues_revealed} clues used`;
    if (round.ai_assisted) {
      const aiBadge = document.createElement("span");
      aiBadge.className = "badge badge--ai";
      aiBadge.textContent = "Spellcheck assist";
      meta.append(document.createTextNode(" · "), aiBadge);
    }

    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.className = "btn btn--secondary history-card__remove";
    removeButton.dataset.removeRound = String(round.id);
    removeButton.textContent = "Remove";
    removeButton.setAttribute("aria-label", `Remove round for ${round.figure.name}`);
    item.append(heading, meta, removeButton);
    historyList.appendChild(item);
  });
}

async function refreshHistory() {
  const response = await apiRequest("GET", "/api/rounds");
  if (response.status !== 200 || !response.data) {
    handleRequestError(response);
    return false;
  }
  renderStats(response.data.stats);
  renderHistory(response.data.rounds);
  return true;
}

function clearSuggestion() {
  suggestionPanel.classList.add("hidden");
  guessInput.removeAttribute("readonly");
  guessInput.classList.remove("input--suggested");
}

function renderSuggestion(pending) {
  suggestionName.textContent = pending.suggested_name;
  suggestionKind.textContent =
    pending.kind === "misspelling" ? "Spelling fix" : "Also known as";
  suggestionOriginal.textContent = `You typed: ${pending.original_guess}`;
  suggestionExplanation.textContent = pending.explanation;
  suggestionPanel.classList.remove("hidden");
  guessInput.value = pending.suggested_name;
  guessInput.setAttribute("readonly", "");
  guessInput.classList.add("input--suggested");
  confirmYesBtn.disabled = false;
  confirmNoBtn.disabled = false;
  confirmYesBtn.focus();
}

function renderRound(round) {
  currentRound = round;
  if (!round) {
    setIdle();
    return;
  }

  if (round.pending_suggestion) {
    game.dataset.status = "confirming";
  } else {
    game.dataset.status = round.status === "playing" ? "playing" : round.status;
  }

  startPanel.classList.add("hidden");
  figuresPanel.classList.add("hidden");
  roundContent.classList.remove("hidden");
  aiFallbackBtn.classList.add("hidden");
  fallbackGuess = null;
  progress.dataset.total = String(round.total_clues);
  progress.dataset.revealed = String(round.clues_revealed);
  progress.style.setProperty(
    "--progress",
    `${(round.clues_revealed / round.total_clues) * 100}%`
  );
  progress.querySelector(".progress__label").textContent =
    `Clue ${round.clues_revealed} of ${round.total_clues}`;
  progress.querySelectorAll(".progress__dot").forEach((dot, index) => {
    dot.classList.toggle("is-active", index < round.clues_revealed);
  });

  clueList.replaceChildren();
  round.clues.forEach((clue) => {
    const item = document.createElement("li");
    item.className = "clue-card";
    item.textContent = clue;
    clueList.appendChild(item);
  });

  guessList.replaceChildren();
  const wrongGuesses =
    round.correct === true ? round.guesses.slice(0, -1) : round.guesses;
  wrongGuesses.forEach((guess) => {
    const chip = document.createElement("li");
    chip.className = "chip chip--wrong";
    chip.textContent = guess;
    guessList.appendChild(chip);
  });

  if (round.status === "playing" && round.pending_suggestion) {
    revealPanel.classList.add("hidden");
    renderSuggestion(round.pending_suggestion);
  } else if (round.status === "playing") {
    clearSuggestion();
    revealPanel.classList.add("hidden");
  } else {
    clearSuggestion();
    revealName.textContent = round.figure.name;
    revealText.textContent = round.figure.reveal;
    revealScore.textContent = `Round score: ${round.score}`;
    revealAiBadge.classList.toggle("hidden", !round.ai_assisted);
    revealPanel.classList.remove("reveal-panel--won", "reveal-panel--lost");
    revealPanel.classList.add(
      round.status === "won" ? "reveal-panel--won" : "reveal-panel--lost"
    );
    revealPanel.classList.remove("hidden");
  }

  if (!round.pending_suggestion && round.status === "playing") {
    guessInput.value = "";
  }
  updateControls();
}

function setIdle() {
  currentRound = null;
  game.dataset.status = "idle";
  startPanel.classList.remove("hidden");
  figuresPanel.classList.add("hidden");
  roundContent.classList.add("hidden");
  revealPanel.classList.add("hidden");
  clearSuggestion();
  aiFallbackBtn.classList.add("hidden");
  aiSpinner.classList.add("hidden");
  guessInput.value = "";
  clueList.replaceChildren();
  guessList.replaceChildren();
  progress.dataset.revealed = "0";
  progress.style.setProperty("--progress", "0%");
  progress.querySelector(".progress__label").textContent = "Clue 0 of 6";
  progress.querySelectorAll(".progress__dot").forEach((dot) => {
    dot.classList.remove("is-active");
  });
  updateControls();
}

function showHome() {
  game.dataset.status = "idle";
  startPanel.classList.remove("hidden");
  figuresPanel.classList.add("hidden");
  roundContent.classList.add("hidden");
  revealPanel.classList.add("hidden");
  suggestionPanel.classList.add("hidden");
  aiFallbackBtn.classList.add("hidden");
  aiSpinner.classList.add("hidden");
  updateControls();
}

async function showFigures() {
  const activeResponse = await apiRequest("GET", "/api/rounds/current");
  if (activeResponse.status !== 200 || !activeResponse.data) {
    setStatus("The active round could not be checked. Please try again.", true);
    return;
  }
  currentRound = activeResponse.data.round;
  let confirmedActiveRound = currentRound?.status === "playing";

  if (
    confirmedActiveRound &&
    !window.confirm(
      "Looking at the list will end your round and count it as a loss. Are you sure?"
    )
  ) {
    updateControls();
    return;
  }

  game.dataset.status = "checking";
  if (confirmedActiveRound) setStatus("Ending your round…");
  updateControls();

  let response = await apiRequest("POST", "/api/figures", {
    confirm_end_round: confirmedActiveRound,
  });
  if (
    response.status === 409 &&
    response.data?.error?.code === "active_round_confirmation_required"
  ) {
    const latest = await apiRequest("GET", "/api/rounds/current");
    if (latest.status !== 200 || !latest.data) {
      game.dataset.status = "idle";
      updateControls();
      setStatus("The active round could not be checked. Please try again.", true);
      return;
    }
    currentRound = latest.data.round;
    confirmedActiveRound = currentRound?.status === "playing";
    game.dataset.status = "idle";
    updateControls();
    if (
      confirmedActiveRound &&
      !window.confirm(
        "Looking at the list will end your round and count it as a loss. Are you sure?"
      )
    ) {
      return;
    }
    game.dataset.status = "checking";
    if (confirmedActiveRound) setStatus("Ending your round…");
    updateControls();
    response = await apiRequest("POST", "/api/figures", {
      confirm_end_round: confirmedActiveRound,
    });
  }

  if (response.status !== 200 || !response.data) {
    game.dataset.status = "idle";
    updateControls();
    if (currentRound?.status === "playing") {
      setStatus(response.data?.error?.message || "The figure list could not be loaded. Please try again.", true);
      return;
    }
    setStatus("The figure list could not be loaded. Please try again.", true);
    return;
  }
  if (confirmedActiveRound) {
    currentRound = null;
  }
  game.dataset.status = "idle";
  updateControls();

  let historyRefreshed = true;
  if (confirmedActiveRound) {
    historyRefreshed = await refreshHistory();
  }
  figuresList.replaceChildren();
  response.data.figures.forEach((figure) => {
    const item = document.createElement("li");
    item.className = "figure-card";
    const name = document.createElement("span");
    name.textContent = figure.name;
    const difficulty = document.createElement("span");
    difficulty.className = "badge";
    difficulty.textContent = figure.difficulty;
    item.append(name, difficulty);
    figuresList.appendChild(item);
  });
  figuresNote.textContent = "";
  startPanel.classList.add("hidden");
  figuresPanel.classList.remove("hidden");
  updateControls();
  if (historyRefreshed) {
    setStatus("");
  } else {
    setStatus("The figure list loaded, but session history could not be refreshed.", true);
  }
}

async function resumeRound() {
  const response = await apiRequest("GET", "/api/rounds/current");
  if (response.status !== 200 || !response.data) {
    await handleRequestError(response);
    return;
  }
  if (!response.data.round) {
    setIdle();
    setStatus("There is no active round to resume.", true);
    return;
  }
  renderRound(response.data.round);
  setStatus(
    response.data.round.pending_suggestion
      ? "Close! Confirm your answer below."
      : "Your round has been resumed."
  );
}

async function handleRequestError(response) {
  aiFallbackBtn.classList.add("hidden");
  if (response.status === 400 && response.data?.error) {
    setStatus(response.data.error.message, true);
    if (response.data.error.field === "guess") {
      guessInput.classList.add("input--invalid");
    }
  } else if (response.status === 404) {
    setIdle();
    setStatus("That round no longer exists. Start a new one.", true);
  } else if (
    response.status === 409 &&
    response.data?.error?.code === "confirmation_pending"
  ) {
    const current = await apiRequest("GET", "/api/rounds/current");
    if (current.status === 200 && current.data.round) {
      renderRound(current.data.round);
      setStatus("Close! Confirm your answer below.");
      return;
    }
  } else if (
    response.status === 409 &&
    response.data?.error?.code === "no_pending_confirmation"
  ) {
    const current = await apiRequest("GET", "/api/rounds/current");
    if (current.status === 200) {
      renderRound(current.data.round);
      setStatus("The pending suggestion is no longer available.", true);
      return;
    }
  } else if (
    [502, 503, 504].includes(response.status) &&
    response.data?.error
  ) {
    setStatus(response.data.error.message, true);
    aiFallbackBtn.classList.remove("hidden");
  } else if (response.status === 0) {
    setStatus("Something went wrong on the server. Please try again.", true);
  } else if (response.status === 500) {
    setStatus("Something went wrong on the server. Please try again.", true);
  } else {
    setStatus("Something went wrong on the server. Please try again.", true);
  }

  if (currentRound) {
    if (currentRound.pending_suggestion) {
      game.dataset.status = "confirming";
    } else {
      game.dataset.status = currentRound.status;
    }
  } else {
    setIdle();
  }
  updateControls();
}

async function startRound() {
  const isAbandoningRound = currentRound?.status === "playing";
  if (
    isAbandoningRound &&
    !window.confirm(
      "Starting a new game will end your current round and count it as a loss. Are you sure?"
    )
  ) {
    return;
  }

  game.dataset.status = "checking";
  startPanel.classList.add("hidden");
  figuresPanel.classList.add("hidden");
  setStatus(
    isAbandoningRound ? "Ending your round…" : "Starting a new round…"
  );
  updateControls();
  let response = await apiRequest("POST", "/api/rounds", {
    difficulty: difficultySelect.value,
    confirm_end_round: isAbandoningRound,
  });
  if (
    response.status === 409 &&
    response.data?.error?.code === "active_round_confirmation_required"
  ) {
    const activeResponse = await apiRequest("GET", "/api/rounds/current");
    if (activeResponse.status !== 200 || !activeResponse.data) {
      game.dataset.status = "idle";
      startPanel.classList.remove("hidden");
      updateControls();
      setStatus("The active round could not be checked. Please try again.", true);
      return;
    }
    currentRound = activeResponse.data.round;
    if (
      currentRound &&
      !window.confirm(
        "Starting a new game will end your current round and count it as a loss. Are you sure?"
      )
    ) {
      game.dataset.status = "idle";
      startPanel.classList.remove("hidden");
      updateControls();
      return;
    }
    game.dataset.status = "checking";
    setStatus(
      currentRound ? "Ending your round…" : "Starting a new round…"
    );
    updateControls();
    response = await apiRequest("POST", "/api/rounds", {
      difficulty: difficultySelect.value,
      confirm_end_round: Boolean(currentRound),
    });
  }
  if (response.status !== 201 || !response.data) {
    game.dataset.status = "idle";
    if (currentRound?.status === "playing") {
      startPanel.classList.remove("hidden");
      updateControls();
      setStatus(
        response.data?.error?.message ||
          "Something went wrong on the server. Please try again.",
        true
      );
    } else {
      await handleRequestError(response);
    }
    return;
  }
  renderRound(response.data);
  setStatus("Make your guess.");
  await refreshHistory();
}

async function submitGuess(event, useAi = true) {
  if (event) event.preventDefault();
  const guess = guessInput.value.trim();
  if (!guess) {
    setStatus("Enter a name first.", true);
    return;
  }
  if (!currentRound || game.dataset.status !== "playing") return;

  fallbackGuess = guess;
  game.dataset.status = "checking";
  setStatus(useAi ? "AI is checking your spelling…" : "Checking…");
  aiFallbackBtn.classList.add("hidden");
  guessInput.disabled = true;
  guessBtn.disabled = true;
  skipBtn.disabled = true;
  aiSpinner.classList.remove("hidden");
  confirmYesBtn.disabled = true;
  confirmNoBtn.disabled = true;
  guessForm.setAttribute("aria-busy", "true");

  const response = await apiRequest(
    "POST",
    `/api/rounds/${currentRound.id}/guesses`,
    useAi ? { guess, ai: true } : { guess, ai: false }
  );
  aiSpinner.classList.add("hidden");
  guessForm.setAttribute("aria-busy", "false");
  if (response.status !== 200 || !response.data) {
    await handleRequestError(response);
    return;
  }

  renderRound(response.data.round);
  if (response.data.outcome === "suggestion") {
    setStatus("Close! Confirm your answer below.");
  } else if (response.data.match) {
    setStatus("Correct! You solved it.");
    await refreshHistory();
  } else if (response.data.round.status === "lost") {
    setStatus("No more clues remain.");
    await refreshHistory();
  } else {
    setStatus("Not quite! Here's another clue.");
  }
}

async function confirmSuggestion(accept) {
  if (!currentRound || game.dataset.status !== "confirming") return;
  game.dataset.status = "checking";
  confirmYesBtn.disabled = true;
  confirmNoBtn.disabled = true;
  guessInput.disabled = true;
  guessBtn.disabled = true;
  skipBtn.disabled = true;
  setStatus("Checking…");
  updateControls();

  const response = await apiRequest(
    "POST",
    `/api/rounds/${currentRound.id}/confirmation`,
    { accept }
  );
  if (response.status !== 200 || !response.data) {
    await handleRequestError(response);
    return;
  }

  clearSuggestion();
  renderRound(response.data.round);
  if (response.data.outcome === "correct") {
    setStatus("Correct! You solved it.");
    await refreshHistory();
  } else if (response.data.round.status === "lost") {
    setStatus("Counted as typed. No more clues remain.");
    await refreshHistory();
  } else {
    setStatus("Counted as typed. Here's another clue.");
  }
}

async function skipClue() {
  if (!currentRound || game.dataset.status !== "playing") return;
  game.dataset.status = "checking";
  setStatus("Loading the next clue…");
  updateControls();
  const response = await apiRequest(
    "POST",
    `/api/rounds/${currentRound.id}/skip`
  );
  if (response.status !== 200 || !response.data) {
    await handleRequestError(response);
    return;
  }
  renderRound(response.data);
  setStatus("Another clue has appeared.");
}

async function giveUp() {
  if (!currentRound || game.dataset.status !== "playing") return;
  game.dataset.status = "checking";
  setStatus("Revealing the answer…");
  updateControls();
  const response = await apiRequest(
    "POST",
    `/api/rounds/${currentRound.id}/giveup`
  );
  if (response.status !== 200 || !response.data) {
    await handleRequestError(response);
    return;
  }
  renderRound(response.data);
  setStatus("Round ended. The figure has been revealed.");
  await refreshHistory();
}

async function removeHistoryRound(roundId, button) {
  button.disabled = true;
  const response = await apiRequest("DELETE", `/api/rounds/${roundId}`);
  if (response.status !== 204) {
    button.disabled = false;
    await handleRequestError(response);
    return;
  }
  await refreshHistory();
}

startBtn.addEventListener("click", startRound);
difficultySelect.addEventListener("change", () => {
  localStorage.setItem("mysteryFigureDifficulty", difficultySelect.value);
  updateControls();
});
resumeBtn.addEventListener("click", resumeRound);
newGameBtn.addEventListener("click", startRound);
figuresBtn.addEventListener("click", showFigures);
figuresHomeBtn.addEventListener("click", () => {
  showHome();
  setStatus(
    currentRound?.status === "playing"
      ? "Your round is saved. Resume when you are ready."
      : "Choose a figure to begin."
  );
});
homeBtn.addEventListener("click", () => {
  showHome();
  setStatus(
    currentRound?.status === "playing"
      ? "Your round is saved. Resume when you are ready."
      : "Choose a figure to begin."
  );
});
newRoundBtn.addEventListener("click", startRound);
guessForm.addEventListener("submit", submitGuess);
guessInput.addEventListener("input", () => {
  guessInput.classList.remove("input--invalid");
  aiFallbackBtn.classList.add("hidden");
  statusMsg.classList.remove("is-error");
  fallbackGuess = null;
  updateControls();
});
guessInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && guessInput.value.trim().length === 0) {
    event.preventDefault();
    setStatus("Enter a name first.", true);
  }
});
skipBtn.addEventListener("click", skipClue);
giveUpBtn.addEventListener("click", giveUp);
confirmYesBtn.addEventListener("click", () => confirmSuggestion(true));
confirmNoBtn.addEventListener("click", () => confirmSuggestion(false));
aiFallbackBtn.addEventListener("click", () => {
  if (fallbackGuess) guessInput.value = fallbackGuess;
  submitGuess(null, false);
});
historyList.addEventListener("click", (event) => {
  const button = event.target.closest?.("[data-remove-round]");
  if (button) removeHistoryRound(button.dataset.removeRound, button);
});

async function initialize() {
  if (!(await refreshHistory())) {
    setIdle();
    return;
  }
  const response = await apiRequest("GET", "/api/rounds/current");
  if (response.status !== 200 || !response.data) {
    await handleRequestError(response);
    return;
  }
  if (response.data.round) {
    currentRound = response.data.round;
    showHome();
    setStatus("Your round is saved. Resume when you are ready.");
  } else {
    setIdle();
    setStatus("Choose a figure to begin.");
  }
}

updateControls();
initialize();
