"""
Duyuru Model - Blogger tarzı duyuru modülü
"""
from pydantic import BaseModel, Field, ConfigDict
from typing import Optional, List
from datetime import datetime, timezone
import uuid


class Duyuru(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    baslik: str
    metin: str
    link: Optional[str] = None  # Duyuruya iliştirilen bağlantı (URL)
    medya: List[str] = Field(default_factory=list)  # base64 data URL veya url listesi
    created_by: Optional[str] = None
    created_by_username: Optional[str] = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class DuyuruCreate(BaseModel):
    baslik: str
    metin: str
    link: Optional[str] = None
    medya: List[str] = Field(default_factory=list)


class DuyuruUpdate(DuyuruCreate):
    pass
