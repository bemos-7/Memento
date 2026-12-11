"""Request models and input normalisation."""

from __future__ import annotations

import re
import unicodedata

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .config import ALLOWED_COLORS, ALLOWED_DURATIONS, DEFAULT_COLOR, settings

# Zero-width and bidi-control characters are invisible and only ever useful
# for spoofing a message. Keep newlines/tabs, drop the rest of the control set.
_INVISIBLE = re.compile(
    "[\u200b\u200c\u200d\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]"
)
_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def clean_recipient(value: str) -> str:
    text = unicodedata.normalize("NFC", value)
    text = _INVISIBLE.sub("", text)
    text = _CONTROL.sub("", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def clean_message(value: str) -> str:
    text = value.replace("\r\n", "\n").replace("\r", "\n")
    text = unicodedata.normalize("NFC", text)
    text = _INVISIBLE.sub("", text)
    text = _CONTROL.sub("", text)
    # trim blank lines at both ends but keep the internal formatting
    return text.strip("\n \t")


class GiftCreate(BaseModel):
    """Payload of ``POST /api/gifts``."""

    model_config = ConfigDict(populate_by_name=True, extra="forbid")

    recipient: str = Field(alias="recipient")
    sender: str = Field(default="", alias="sender")
    message: str = Field(alias="message")
    duration_seconds: int = Field(alias="durationSeconds")
    color: str = Field(default=DEFAULT_COLOR, alias="color")

    @field_validator("recipient")
    @classmethod
    def _recipient(cls, value: str) -> str:
        text = clean_recipient(value)
        if not text:
            raise ValueError("recipient must not be empty")
        if len(text) > settings.max_recipient_length:
            raise ValueError(
                f"recipient must be at most {settings.max_recipient_length} characters"
            )
        return text

    @field_validator("sender", mode="before")
    @classmethod
    def _sender(cls, value) -> str:
        # "from whom" is optional: an empty or missing value simply means no signature
        if value is None:
            return ""
        if not isinstance(value, str):
            raise ValueError("sender must be a string")
        text = clean_recipient(value)
        if len(text) > settings.max_recipient_length:
            raise ValueError(
                f"sender must be at most {settings.max_recipient_length} characters"
            )
        return text

    @field_validator("message")
    @classmethod
    def _message(cls, value: str) -> str:
        text = clean_message(value)
        if not text:
            raise ValueError("message must not be empty")
        if len(text) > settings.max_message_length:
            raise ValueError(
                f"message must be at most {settings.max_message_length} characters"
            )
        return text

    @field_validator("duration_seconds")
    @classmethod
    def _duration(cls, value: int) -> int:
        if value not in ALLOWED_DURATIONS:
            raise ValueError("unsupported lifetime")
        return value

    @field_validator("color", mode="before")
    @classmethod
    def _color(cls, value) -> str:
        # A missing/empty colour means the original red rose.
        if value is None or (isinstance(value, str) and not value.strip()):
            return DEFAULT_COLOR
        if not isinstance(value, str):
            raise ValueError("unsupported color")
        key = value.strip().lower()
        if key not in ALLOWED_COLORS:
            raise ValueError("unsupported color")
        return key

    @model_validator(mode="before")
    @classmethod
    def _accept_snake_case(cls, data):  # pragma: no cover - trivial alias shim
        if isinstance(data, dict):
            data = dict(data)
            if "duration_seconds" in data and "durationSeconds" not in data:
                data["durationSeconds"] = data.get("duration_seconds")
        return data
