from typing import Literal

from pydantic import BaseModel, ConfigDict, field_validator, model_validator


class GuessJudgment(BaseModel):
    model_config = ConfigDict(extra="forbid")

    verdict: Literal["misspelling", "alternate_name", "no_match"]
    matched_name: str | None
    confidence: Literal["low", "medium", "high"]
    reasoning: str

    @field_validator("reasoning")
    @classmethod
    def strip_and_truncate_reasoning(cls, value: str) -> str:
        return value.strip()[:200]

    @model_validator(mode="after")
    def validate_match(self):
        if self.verdict == "no_match":
            self.matched_name = None
        elif self.matched_name is None or not self.matched_name.strip():
            raise ValueError("matched_name is required for a match verdict")
        else:
            self.matched_name = self.matched_name.strip()
        return self
