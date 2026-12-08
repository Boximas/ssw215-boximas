import unicodedata
import difflib
import time
from flask import current_app

from schemas.guess_outcome import GuessOutcome, GuessSuggestion
from services.ai_service import AIServiceError, judge_guess


MISSPELLING_MIN_SIMILARITY = 0.70


def normalize(value: str) -> str:
    decomposed = unicodedata.normalize("NFD", value.strip().lower())
    without_accents = "".join(
        character
        for character in decomposed
        if unicodedata.category(character) != "Mn"
    )
    without_punctuation = "".join(
        " " if unicodedata.category(character).startswith("P") else character
        for character in without_accents
    )
    return " ".join(without_punctuation.split())


def check_guess(guess: str, figure: dict) -> bool:
    normalized_guess = normalize(guess)
    normalized_name = normalize(figure["name"])
    surname = normalized_name.split()[-1]
    aliases = [normalize(alias) for alias in figure["aliases"]]
    return normalized_guess in {normalized_name, surname, *aliases}


def evaluate_guess(
    guess: str,
    figure: dict,
    use_ai: bool,
    round_id: int,
) -> GuessOutcome:
    started = time.perf_counter()
    rules_result = check_guess(guess, figure)
    ai_verdict = "skipped"
    ai_confidence = "skipped"
    similarity = "-"

    if rules_result:
        elapsed = round((time.perf_counter() - started) * 1000)
        current_app.logger.info(
            '[round %s] guess="%s" rules=True ai=skipped sim=- -> correct (%d ms)',
            round_id,
            guess,
            elapsed,
        )
        return GuessOutcome(result="correct", source="rules")

    normalized_guess = normalize(guess)
    letter_count = sum(character.isalpha() for character in normalized_guess)
    word_count = len(normalized_guess.split())
    if not use_ai:
        elapsed = round((time.perf_counter() - started) * 1000)
        current_app.logger.info(
            '[round %s] guess="%s" rules=False ai=skipped sim=- -> wrong (%d ms)',
            round_id,
            guess,
            elapsed,
        )
        return GuessOutcome(result="wrong", source="rules")
    if letter_count < 3 or word_count > 5:
        elapsed = round((time.perf_counter() - started) * 1000)
        current_app.logger.info(
            '[round %s] guess="%s" rules=False ai=skipped sim=- -> wrong (%d ms)',
            round_id,
            guess,
            elapsed,
        )
        return GuessOutcome(result="wrong", source="rules")

    try:
        judgment = judge_guess(guess, figure)
    except AIServiceError as error:
        elapsed = round((time.perf_counter() - started) * 1000)
        current_app.logger.info(
            '[round %s] guess="%s" rules=False ai=%s sim=- -> error (%d ms)',
            round_id,
            guess,
            error.code,
            elapsed,
        )
        raise

    ai_verdict = judgment.verdict
    ai_confidence = judgment.confidence
    valid_targets = [normalize(figure["name"]), *[
        normalize(alias) for alias in figure["aliases"]
    ]]
    normalized_matched = (
        normalize(judgment.matched_name)
        if judgment.matched_name is not None
        else ""
    )
    matched_database_target = normalized_matched in valid_targets

    candidates = [
        normalize(figure["name"]),
        normalize(figure["name"]).split()[-1],
        *[normalize(alias) for alias in figure["aliases"]],
    ]
    best_similarity = max(
        difflib.SequenceMatcher(None, normalized_guess, candidate).ratio()
        for candidate in candidates
    )
    similarity = f"{best_similarity:.2f}"

    allowed_verdict = judgment.verdict in {"misspelling", "alternate_name"}
    confidence_allowed = (
        judgment.verdict == "misspelling"
        and judgment.confidence in {"medium", "high"}
    ) or (
        judgment.verdict == "alternate_name"
        and judgment.confidence == "high"
    )
    similarity_allowed = (
        judgment.verdict != "misspelling"
        or best_similarity >= MISSPELLING_MIN_SIMILARITY
    )

    if (
        allowed_verdict
        and matched_database_target
        and confidence_allowed
        and similarity_allowed
    ):
        suggestion = GuessSuggestion(
            kind=judgment.verdict,
            original_guess=guess,
            suggested_name=figure["name"],
            explanation=judgment.reasoning.strip()[:200],
        )
        outcome = GuessOutcome(
            result="suggestion",
            source="ai",
            suggestion=suggestion,
        )
        final_result = "suggestion"
    else:
        outcome = GuessOutcome(result="wrong", source="ai")
        final_result = "wrong"

    elapsed = round((time.perf_counter() - started) * 1000)
    current_app.logger.info(
        '[round %s] guess="%s" rules=False ai=%s/%s sim=%s -> %s (%d ms)',
        round_id,
        guess,
        ai_verdict,
        ai_confidence,
        similarity,
        final_result,
        elapsed,
    )
    return outcome
