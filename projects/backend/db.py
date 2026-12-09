import json
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from typing import Iterator


BACKEND_DIR = Path(__file__).resolve().parent
DATABASE_PATH = BACKEND_DIR / "mystery_figure.db"
SEED_PATH = BACKEND_DIR / "seed_figures.json"
SCHEMA_PATH = BACKEND_DIR / "schema.sql"


@contextmanager
def connect() -> Iterator[sqlite3.Connection]:
    connection = sqlite3.connect(DATABASE_PATH)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    try:
        with connection:
            yield connection
    finally:
        connection.close()


def init_db() -> None:
    with connect() as connection:
        connection.executescript(SCHEMA_PATH.read_text(encoding="utf-8"))
        figure_columns = {
            row["name"]
            for row in connection.execute("PRAGMA table_info(figures)").fetchall()
        }
        if "difficulty" not in figure_columns:
            connection.execute(
                "ALTER TABLE figures ADD COLUMN difficulty TEXT NOT NULL DEFAULT 'Normal' "
                "CHECK (difficulty IN ('Easy', 'Normal', 'Hard'))"
            )
        round_columns = {
            row["name"]
            for row in connection.execute("PRAGMA table_info(rounds)").fetchall()
        }
        migrations = (
            ("pending_guess", "ALTER TABLE rounds ADD COLUMN pending_guess TEXT"),
            ("pending_json", "ALTER TABLE rounds ADD COLUMN pending_json TEXT"),
            (
                "ai_assisted",
                "ALTER TABLE rounds ADD COLUMN ai_assisted INTEGER NOT NULL DEFAULT 0 "
                "CHECK (ai_assisted IN (0,1))",
            ),
            (
                "streak_neutral",
                "ALTER TABLE rounds ADD COLUMN streak_neutral INTEGER NOT NULL DEFAULT 0 "
                "CHECK (streak_neutral IN (0,1))",
            ),
        )
        for column_name, statement in migrations:
            if column_name not in round_columns:
                connection.execute(statement)
        figures = json.loads(SEED_PATH.read_text(encoding="utf-8"))
        connection.executemany(
            """
            INSERT OR IGNORE INTO figures
                (id, slug, name, difficulty, clues_json, reveal, aliases_json)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            [
                (
                    figure["id"],
                    figure["slug"],
                    figure["name"],
                    figure["difficulty"],
                    json.dumps(figure["clues"], ensure_ascii=False),
                    figure["reveal"],
                    json.dumps(figure["aliases"], ensure_ascii=False),
                )
                for figure in figures
            ],
        )
        connection.executemany(
            "UPDATE figures SET difficulty = ? WHERE slug = ?",
            [(figure["difficulty"], figure["slug"]) for figure in figures],
        )


def figure_from_row(row: sqlite3.Row) -> dict:
    figure = dict(row)
    figure["clues"] = json.loads(figure.pop("clues_json"))
    figure["aliases"] = json.loads(figure.pop("aliases_json"))
    return figure


def round_from_row(row: sqlite3.Row) -> dict:
    round_data = dict(row)
    round_data["guesses"] = json.loads(round_data.pop("guesses_json"))
    pending_json = round_data.get("pending_json")
    if pending_json:
        round_data["pending_suggestion"] = json.loads(pending_json)
    else:
        round_data["pending_suggestion"] = None
    return round_data
