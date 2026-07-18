"""
QR Yönlendirme (Redirect) Modeli

Dahili QR kodları artık ham hedef URL yerine köprü (bridge) URL üretir:
  ekipmaniz.com/api/qr/{qr_id}

Bu koleksiyon qr_id → hedef_tipi + hedef_id eşleşmesini tutar.
Eşleşme daha sonra "Mevcut QR'ı bu veriye bağla" akışıyla güncellenebilir.
"""

from pydantic import BaseModel, Field, ConfigDict
from typing import Optional, Literal
from datetime import datetime, timezone
import uuid


HedefTipi = Literal["rapor", "iskele", "makine", "operator", "gdraft", "cephe_iskelesi"]


class QRYonlendirme(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    qr_id: str = Field(default_factory=lambda: uuid.uuid4().hex[:12])  # kısa, tarayıcıda okunabilir
    hedef_tipi: str  # rapor / iskele / makine / operator / gdraft
    hedef_id: str
    created_by: Optional[str] = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class QRYonlendirmeCreate(BaseModel):
    hedef_tipi: str
    hedef_id: str


class QRYonlendirmeRebind(BaseModel):
    """Mevcut bir qr_id'yi yeni bir hedefe bağlamak için."""
    qr_id: str
    hedef_tipi: str
    hedef_id: str
