Mystery Figure Final Report

Charles Avery, Individual Software Engineering, December 2026

Repository: https://github.com/Boximas/ssw215-boximas


1. Project Overview

Mystery Figure is a single-player history trivia game for history fans that want a quick solo challenge. Most trivia sites are either geography based or text heavy, and few offer quick rounds focused on history. Each of the 67 historical figures have six clues revealed from hardest to easiest, and the less clues a player needs, the higher the score. A single-turn AI spellcheck accepts typos and real nicknames, so knowing the answer counts more than spelling it perfectly.


2. System Architecture and Tech Stack

The browser loads the frontend from Flask and sends every request through one fetch() helper. Flask validates input, enforces the game rules, and reads and writes the SQLite database. When a guess fails the exact match rules, Flask makes one OpenAI call and parses the response into a Pydantic model.

Frontend: index.html, style.css and app.js. Every request goes through apiRequest(), which never throws and times out after 25 seconds. The page renders only what the server returns.

Backend: Flask serves both the page and the REST API on localhost:5000. It owns every game rule, including clue limits, scoring, duplicate guesses, win and loss, and figure rotation.

Database: SQLite with two tables. The figures table stores id, slug, name, difficulty, clues_json, reveal and aliases_json. The rounds table stores id, figure_id, status, clues_revealed, guesses_json, score, created_at, finished_at, pending_guess, pending_json, ai_assisted and streak_neutral. On startup init_db() creates the tables, adds any missing columns and seeds the figures.

AI service: A guess that fails the exact match rules triggers one OpenAI call. The response is parsed into the Pydantic model GuessJudgment, which has a verdict of misspelling, alternate_name or no_match, a matched_name, a confidence of low, medium or high, and a short reasoning string. The server returns a GuessSuggestion only if the matched name is the figure's real name or an alias, the confidence is high enough, and for typos the similarity score is at least 0.70.


3. Key Features and API Summary

Core workflows

The player chooses Easy, Normal or Hard and starts a round, which shows clue 1.

A correct guess ends the round with a score of 7 minus the clues used. A wrong guess reveals the next clue. A close match shows a Did you mean card that the player must confirm.

The player can skip to the next clue, or give up after all 6 clues to see the answer.

The player can view the full figure list. This ends an active round after a confirm prompt.

Session history shows played, correct and streak stats, and past rounds can be removed.

A saved round can be resumed later. All data survives page refreshes and server restarts.

REST endpoints

GET / serves the game page and returns 200.

GET /api/rounds returns finished rounds, newest first, with stats and returns 200.

GET /api/rounds/current returns the round in progress or null and returns 200.

GET /api/rounds/{id} returns one round with 200, or 404 if it does not exist.

POST /api/rounds starts a round from difficulty and confirm_end_round and returns 201.

POST /api/rounds/{id}/guesses submits a guess and returns 200. This is the only route that calls the AI.

POST /api/rounds/{id}/confirmation accepts or declines an AI suggestion and returns 200.

POST /api/rounds/{id}/skip reveals the next clue and returns 200.

POST /api/rounds/{id}/giveup ends the round after clue 6 and returns 200.

DELETE /api/rounds/{id} removes a finished round and returns 204.

POST /api/figures lists all figures and ends an active round if confirmed. It returns 200.

Error handling

Every error response uses the same JSON shape with a code, a message and a field. The API returns 400 for invalid input, 404 for a missing round, and 409 for a pending suggestion or an unconfirmed active round. AI failures, a missing key or a timeout return 502, 503 or 504, and the page offers a Submit without spellcheck button. Unexpected errors return 500 with no stack trace.


4. How to Run Locally

Step 1. Clone the repository and create a virtual environment.

git clone https://github.com/Boximas/ssw215-boximas.git

cd ssw215-boximas

python -m venv .venv

source .venv/bin/activate

On Windows, run .venv\Scripts\activate instead.

Step 2. Install the dependencies, which are Flask, openai, pydantic and python-dotenv.

pip install -r backend/requirements.txt

Step 3. Copy .env.example to .env at the repository root and set OPENAI_API_KEY to your key. The .env file is listed in .gitignore.

Step 4. Start the server. This also initializes the database.

cd backend

python app.py

On the first run this creates backend/mystery_figure.db and seeds the 67 figures.

Step 5. Open http://localhost:5000 in a browser.

Without a key the game still runs and exact guesses still work. Near-miss guesses return a clear AI error with a fallback button.


5. AI-Assisted Engineering Reflection

What worked well

AI coding assistants sped up the repetitive work most. This included scaffolding Flask routes and JSON error handlers, writing the SQLite migration code, drafting the system prompt and Pydantic schemas, and wiring fetch() calls, loading states and the CSS spinner. Writing a detailed spec first kept the generated code consistant with my rules.

What AI got wrong and how I caught it

Hallucinated API key setup. Copilot wrote its own API key handling instead of reading the key from .env, so the spellcheck failed when I tested it. I caught this in manual testing, and changed the code to load the key with os.getenv("OPENAI_API_KEY") from a git-ignored .env file. I also added .env.example and a stricter missing key check, so the game falls back cleanly when no key is set.

Guardrails too strict. In manual testing the spellcheck acted like a plain spelling checker. It caught typos but rejected legitimate nicknames and alternate names. I loosened the guardrails and lowered the typo similarity threshold to 0.70, while still requiring the match to be the real figure.

Figure list failed to load. My new View Figures page showed the message The figure list could not be loaded. Looking at the code myself, I still couldn't figure out the issue. After a back and forth with Copilot, trying a couple fixes, it eventually worked.  

Inaccurate AI-generated figure data. Clues and reveals drafted with AI was often inaccurate or misleading. I fact-checked them by hand and rewrote the ones that were wrong. 

Evolution from Sprint 1

Sprint 1 was a single static page with the figures and matching hardcoded in JavaScript. Sprint 2 moved the data and rules into a Flask API with SQLite. Sprint 3 added the AI spellcheck.

Beyond the templates, the design never takes the AI output at face value. The model text is never shown or saved directly. The server verifies it and displays the name from the database. The normal rules run first, so the AI only sees near-misses. An AI-assisted win is saved only after the player confirms it. The answer also never reaches the browser during a round. The game adds difficulty levels, a figure list, resume and give up.

Future improvements

Future versions could add a larger list of figures. Difficulty could come from the hints themselves, with easier or harder clues for the same figure, rather than only from which figures are included. Hints could also be more varied and include images or maps instead of only text.