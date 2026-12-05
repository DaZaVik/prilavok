from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from cryptography.fernet import Fernet
from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore", hide_input_in_errors=True)

    app_name: str = "Prilavok"
    app_env: Literal["development", "test", "production"] = "development"
    database_url: str = Field(default="postgresql+asyncpg://postgres:postgres@localhost:5432/prilavok", repr=False)
    jwt_secret_key: SecretStr
    jwt_algorithm: Literal["HS256"] = "HS256"
    access_token_expire_minutes: int = Field(default=1440, gt=0)
    internal_api_key: SecretStr
    payment_config_encryption_key: SecretStr
    default_timezone: str = "Europe/Moscow"
    reservation_expire_minutes: int = Field(default=15, gt=0)
    frontend_url: str = "http://localhost:3000"
    public_base_url: str = "http://localhost:8000"
    max_bot_url: str = ""
    mcp_base_url: str = ""

    @field_validator("default_timezone")
    @classmethod
    def validate_timezone(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except (ValueError, ZoneInfoNotFoundError):
            raise ValueError("Invalid IANA timezone") from None
        return value

    @model_validator(mode="after")
    def validate_secrets(self):
        keys = {
            self.jwt_secret_key.get_secret_value(),
            self.internal_api_key.get_secret_value(),
        }
        if len(keys) != 2 or any(len(key.encode()) < 32 for key in keys):
            raise ValueError("JWT and internal keys must be distinct and at least 32 bytes")
        self.cipher()
        return self

    def cipher(self) -> Fernet:
        return Fernet(self.payment_config_encryption_key.get_secret_value().encode())
