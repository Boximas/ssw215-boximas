from typing import Literal

from pydantic import BaseModel, Field, model_validator


class GuessSuggestion(BaseModel):
    kind: Literal["misspelling", "alternate_name"]
    original_guess: str = Field(min_length=1, max_length=60)
    suggested_name: str
    explanation: str = Field(max_length=200)


class GuessOutcome(BaseModel):
    result: Literal["correct", "wrong", "suggestion"]
    source: Literal["rules", "ai"]
    suggestion: GuessSuggestion | None = None

    @model_validator(mode="after")
    def validate_suggestion(self):
        if self.result == "suggestion" and self.suggestion is None:
            raise ValueError("suggestion is required for a suggestion result")
        if self.result != "suggestion" and self.suggestion is not None:
            raise ValueError("suggestion is only allowed for suggestion results")
        return self
