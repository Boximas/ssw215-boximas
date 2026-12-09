import json
import logging
import random
from datetime import datetime, timezone
from pathlib import Path

from flask import Flask, abort, jsonify, request, send_from_directory
from dotenv import load_dotenv

import db
from matcher import evaluate_guess, normalize
from schemas.guess_outcome import GuessSuggestion
from services.ai_service import AIServiceError


FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"
app = Flask(__name__, static_folder=None)
app.logger.setLevel(logging.INFO)
load_dotenv(Path(__file__).resolve().parent.parent / ".env")
db.init_db()


def error_response(code: str, message: str, status: int, field=None):
    return jsonify(
        {"error": {"code": code, "message": message, "field": field}}
    ), status


def timestamp() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_round_record(round_id: int):
    with db.connect() as connection:
        row = connection.execute(
            "SELECT * FROM rounds WHERE id = ?", (round_id,)
        ).fetchone()
        if row is None:
            return None
        round_data = db.round_from_row(row)
        figure_row = connection.execute(
            "SELECT * FROM figures WHERE id = ?", (round_data["figure_id"],)
        ).fetchone()
    round_data["figure"] = db.figure_from_row(figure_row)
    return round_data


def public_round(round_data: dict) -> dict:
    playing = round_data["status"] == "playing"
    figure = round_data["figure"]
    clues = figure["clues"][: round_data["clues_revealed"]]
    if not playing:
        clues = figure["clues"]
    pending_suggestion = None
    if playing and round_data.get("pending_suggestion"):
        pending_suggestion = GuessSuggestion.model_validate(
            round_data["pending_suggestion"]
        ).model_dump()
    return {
        "id": round_data["id"],
        "status": round_data["status"],
        "difficulty": figure["difficulty"],
        "clues_revealed": round_data["clues_revealed"],
        "total_clues": len(figure["clues"]),
        "clues": clues,
        "guesses": round_data["guesses"],
        "score": round_data["score"],
        "correct": None if playing else round_data["status"] == "won",
        "ai_assisted": bool(round_data["ai_assisted"]) if not playing else False,
        "pending_suggestion": pending_suggestion,
        "figure": (
            None
            if playing
            else {
                "slug": figure["slug"],
                "name": figure["name"],
                "reveal": figure["reveal"],
            }
        ),
        "created_at": round_data["created_at"],
        "finished_at": round_data["finished_at"],
    }


def stats_and_history():
    with db.connect() as connection:
        rows = connection.execute(
            "SELECT * FROM rounds WHERE status != 'playing' ORDER BY id DESC"
        ).fetchall()
    rounds = [get_round_record(row["id"]) for row in rows]
    stats = {
        "played": len(rounds),
        "correct": sum(round_data["status"] == "won" for round_data in rounds),
        "streak": 0,
    }
    for round_data in rounds:
        if round_data["streak_neutral"]:
            continue
        if round_data["status"] != "won":
            break
        stats["streak"] += 1
    return [public_round(round_data) for round_data in rounds], stats


def find_round(round_id: int):
    round_data = get_round_record(round_id)
    if round_data is None:
        return None, error_response(
            "round_not_found", "That round does not exist.", 404
        )
    return round_data, None


@app.get("/")
def index():
    return send_from_directory(FRONTEND_DIR, "index.html")


@app.get("/api/rounds")
def rounds():
    finished_rounds, stats = stats_and_history()
    return jsonify({"rounds": finished_rounds, "stats": stats}), 200


@app.post("/api/figures")
def figures():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return error_response("invalid_body", "A JSON object is required.", 400)
    confirm_end_round = body.get("confirm_end_round")
    if not isinstance(confirm_end_round, bool):
        return error_response(
            "invalid_confirmation",
            "Confirm end round must be a boolean.",
            400,
            "confirm_end_round",
        )

    now = timestamp()
    with db.connect() as connection:
        active_round = connection.execute(
            "SELECT id FROM rounds WHERE status = 'playing' LIMIT 1"
        ).fetchone()
        if active_round and not confirm_end_round:
            return error_response(
                "active_round_confirmation_required",
                "Confirm ending the active round before viewing the figure list.",
                409,
            )
        connection.execute(
            """
            UPDATE rounds
            SET status = 'lost', score = 0, finished_at = ?,
                pending_guess = NULL, pending_json = NULL, ai_assisted = 0
            WHERE status = 'playing'
            """,
            (now,),
        )
        rows = connection.execute(
            "SELECT name, difficulty FROM figures ORDER BY name"
        ).fetchall()
    return jsonify(
        {
            "figures": [
                {"name": row["name"], "difficulty": row["difficulty"]}
                for row in rows
            ]
        }
    ), 200


@app.get("/api/rounds/current")
def current_round():
    with db.connect() as connection:
        row = connection.execute(
            "SELECT id FROM rounds WHERE status = 'playing' ORDER BY id DESC LIMIT 1"
        ).fetchone()
    round_data = get_round_record(row["id"]) if row else None
    return jsonify({"round": public_round(round_data) if round_data else None}), 200


@app.get("/api/rounds/<int:round_id>")
def round_detail(round_id: int):
    round_data, error = find_round(round_id)
    if error:
        return error
    return jsonify(public_round(round_data)), 200


@app.post("/api/rounds")
def create_round():
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return error_response("invalid_body", "A JSON object is required.", 400)
    difficulty = body.get("difficulty")
    if not isinstance(difficulty, str):
        return error_response(
            "invalid_difficulty",
            "Choose Easy, Normal, or Hard.",
            400,
            "difficulty",
        )
    difficulty = difficulty.strip()
    if difficulty not in {"Easy", "Normal", "Hard"}:
        return error_response(
            "invalid_difficulty",
            "Choose Easy, Normal, or Hard.",
            400,
            "difficulty",
        )
    confirm_end_round = body.get("confirm_end_round")
    if not isinstance(confirm_end_round, bool):
        return error_response(
            "invalid_confirmation",
            "Confirm end round must be a boolean.",
            400,
            "confirm_end_round",
        )

    now = timestamp()
    with db.connect() as connection:
        active_round = connection.execute(
            "SELECT id FROM rounds WHERE status = 'playing' LIMIT 1"
        ).fetchone()
        if active_round and not confirm_end_round:
            return error_response(
                "active_round_confirmation_required",
                "Confirm ending the active round before starting a new one.",
                409,
            )
        figures = connection.execute(
            """
            SELECT figures.*, COUNT(rounds.id) AS played_count
            FROM figures
            LEFT JOIN rounds ON rounds.figure_id = figures.id
            WHERE figures.difficulty = ?
            GROUP BY figures.id
            """,
            (difficulty,),
        ).fetchall()
        if not figures:
            return error_response(
                "no_figures_for_difficulty",
                "No figures are available at that difficulty.",
                400,
                "difficulty",
            )
        connection.execute(
            """
            UPDATE rounds
            SET status = 'lost', score = 0, finished_at = ?,
                pending_guess = NULL, pending_json = NULL, ai_assisted = 0,
                streak_neutral = 1
            WHERE status = 'playing'
            """,
            (now,),
        )
        least_played = min(figure["played_count"] for figure in figures)
        candidates = [
            db.figure_from_row(figure)
            for figure in figures
            if figure["played_count"] == least_played
        ]
        figure = random.choice(candidates)
        cursor = connection.execute(
            """
            INSERT INTO rounds (figure_id, status, clues_revealed, guesses_json,
                                score, created_at, finished_at)
            VALUES (?, 'playing', 1, '[]', NULL, ?, NULL)
            """,
            (figure["id"], now),
        )
        round_id = cursor.lastrowid
    return jsonify(public_round(get_round_record(round_id))), 201


@app.post("/api/rounds/<int:round_id>/guesses")
def submit_guess(round_id: int):
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return error_response("invalid_body", "A JSON object is required.", 400)
    guess = body.get("guess")
    if not isinstance(guess, str):
        return error_response(
            "invalid_guess", "Guess must be a string.", 400, "guess"
        )
    guess = guess.strip()
    if not guess:
        return error_response("empty_guess", "Enter a name first.", 400, "guess")
    if len(guess) > 60:
        return error_response(
            "guess_too_long", "Guess must be 60 characters or fewer.", 400, "guess"
        )
    use_ai = body.get("ai", True)
    if not isinstance(use_ai, bool):
        return error_response(
            "invalid_ai_flag", "AI flag must be a boolean.", 400, "ai"
        )

    round_data, error = find_round(round_id)
    if error:
        return error
    if round_data["status"] != "playing":
        return error_response("round_finished", "This round is already finished.", 400)
    if round_data["pending_suggestion"] is not None:
        return error_response(
            "confirmation_pending",
            "Confirm or decline the pending suggestion first.",
            409,
        )
    normalized_guess = normalize(guess)
    if any(
        normalize(existing) == normalized_guess
        for existing in round_data["guesses"]
    ):
        return error_response(
            "duplicate_guess", "You already guessed that.", 400, "guess"
        )

    outcome = evaluate_guess(
        guess,
        round_data["figure"],
        use_ai,
        round_id,
    )

    if outcome.result == "suggestion":
        with db.connect() as connection:
            connection.execute(
                "UPDATE rounds SET pending_guess = ?, pending_json = ? WHERE id = ?",
                (
                    guess,
                    json.dumps(outcome.suggestion.model_dump(), ensure_ascii=False),
                    round_id,
                ),
            )
        updated_round = get_round_record(round_id)
        return jsonify(
            {
                "outcome": "suggestion",
                "match": None,
                "round": public_round(updated_round),
            }
        ), 200

    guesses = [*round_data["guesses"], guess]
    new_status = round_data["status"]
    clues_revealed = round_data["clues_revealed"]
    score = round_data["score"]
    finished_at = round_data["finished_at"]
    if outcome.result == "correct":
        new_status = "won"
        score = 7 - clues_revealed
        finished_at = timestamp()
    elif clues_revealed == 6:
        new_status = "lost"
        score = 0
        finished_at = timestamp()
    else:
        clues_revealed += 1

    with db.connect() as connection:
        connection.execute(
            """
            UPDATE rounds
            SET status = ?, clues_revealed = ?, guesses_json = ?, score = ?,
                finished_at = ?, ai_assisted = 0,
                pending_guess = NULL, pending_json = NULL
            WHERE id = ?
            """,
            (
                new_status,
                clues_revealed,
                json.dumps(guesses, ensure_ascii=False),
                score,
                finished_at,
                round_id,
            ),
        )
    updated_round = get_round_record(round_id)
    return jsonify(
        {
            "outcome": outcome.result,
            "match": outcome.result == "correct",
            "round": public_round(updated_round),
        }
    ), 200


@app.post("/api/rounds/<int:round_id>/confirmation")
def confirm_guess(round_id: int):
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        return error_response("invalid_body", "A JSON object is required.", 400)
    accept = body.get("accept")
    if not isinstance(accept, bool):
        return error_response(
            "invalid_accept", "Accept must be a boolean.", 400, "accept"
        )

    round_data, error = find_round(round_id)
    if error:
        return error
    if round_data["status"] != "playing":
        return error_response("round_finished", "This round is already finished.", 400)
    if round_data["pending_suggestion"] is None:
        return error_response(
            "no_pending_confirmation",
            "There is no pending suggestion to confirm.",
            409,
        )

    pending_guess = round_data["pending_guess"]
    if accept:
        guesses = [*round_data["guesses"], pending_guess]
        score = 7 - round_data["clues_revealed"]
        with db.connect() as connection:
            connection.execute(
                """
                UPDATE rounds
                SET status = 'won', guesses_json = ?, score = ?, finished_at = ?,
                    pending_guess = NULL, pending_json = NULL, ai_assisted = 1
                WHERE id = ?
                """,
                (
                    json.dumps(guesses, ensure_ascii=False),
                    score,
                    timestamp(),
                    round_id,
                ),
            )
        updated_round = get_round_record(round_id)
        return jsonify(
            {"outcome": "correct", "match": True, "round": public_round(updated_round)}
        ), 200

    guesses = [*round_data["guesses"], pending_guess]
    clues_revealed = round_data["clues_revealed"]
    if clues_revealed == 6:
        status = "lost"
        score = 0
        finished_at = timestamp()
    else:
        status = "playing"
        score = None
        clues_revealed += 1
        finished_at = None
    with db.connect() as connection:
        connection.execute(
            """
            UPDATE rounds
            SET status = ?, clues_revealed = ?, guesses_json = ?, score = ?,
                finished_at = ?, pending_guess = NULL, pending_json = NULL,
                ai_assisted = 0
            WHERE id = ?
            """,
            (
                status,
                clues_revealed,
                json.dumps(guesses, ensure_ascii=False),
                score,
                finished_at,
                round_id,
            ),
        )
    updated_round = get_round_record(round_id)
    return jsonify(
        {"outcome": "wrong", "match": False, "round": public_round(updated_round)}
    ), 200


@app.post("/api/rounds/<int:round_id>/skip")
def skip_clue(round_id: int):
    round_data, error = find_round(round_id)
    if error:
        return error
    if round_data["status"] != "playing":
        return error_response("round_finished", "This round is already finished.", 400)
    if round_data["pending_suggestion"] is not None:
        return error_response(
            "confirmation_pending",
            "Confirm or decline the pending suggestion first.",
            409,
        )
    if round_data["clues_revealed"] >= 6:
        return error_response("no_more_clues", "No more clues are available.", 400)
    with db.connect() as connection:
        connection.execute(
            "UPDATE rounds SET clues_revealed = clues_revealed + 1 WHERE id = ?",
            (round_id,),
        )
    return jsonify(public_round(get_round_record(round_id))), 200


@app.post("/api/rounds/<int:round_id>/giveup")
def give_up_round(round_id: int):
    round_data, error = find_round(round_id)
    if error:
        return error
    if round_data["status"] != "playing":
        return error_response("round_finished", "This round is already finished.", 400)
    if round_data["pending_suggestion"] is not None:
        return error_response(
            "confirmation_pending",
            "Confirm or decline the pending suggestion first.",
            409,
        )
    if round_data["clues_revealed"] < 6:
        return error_response(
            "give_up_too_early",
            "Give up is available after all 6 clues are revealed.",
            400,
        )
    with db.connect() as connection:
        connection.execute(
            """
            UPDATE rounds
            SET status = 'lost', score = 0, finished_at = ?,
                pending_guess = NULL, pending_json = NULL, ai_assisted = 0
            WHERE id = ?
            """,
            (timestamp(), round_id),
        )
    return jsonify(public_round(get_round_record(round_id))), 200


@app.delete("/api/rounds/<int:round_id>")
def delete_round(round_id: int):
    round_data, error = find_round(round_id)
    if error:
        return error
    if round_data["status"] == "playing":
        return error_response(
            "round_in_progress", "A round in progress cannot be removed.", 400
        )
    with db.connect() as connection:
        connection.execute("DELETE FROM rounds WHERE id = ?", (round_id,))
    return "", 204


@app.get("/favicon.ico")
def favicon():
    return "", 204


@app.route("/<path:filename>")
def frontend_file(filename: str):
    if filename.startswith("api/"):
        abort(404)
    return send_from_directory(FRONTEND_DIR, filename)


@app.errorhandler(404)
def handle_not_found(_error):
    return error_response("not_found", "The requested resource was not found.", 404)


@app.errorhandler(405)
def handle_method_not_allowed(_error):
    return error_response(
        "method_not_allowed", "This method is not allowed for this resource.", 405
    )


@app.errorhandler(AIServiceError)
def handle_ai_service_error(error):
    return error_response(error.code, error.message, error.http_status)


@app.errorhandler(Exception)
def handle_unexpected_error(error):
    app.logger.exception("Unhandled server error: %s", error)
    return error_response(
        "internal_server_error",
        "Something went wrong on the server. Please try again.",
        500,
    )


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=False)
