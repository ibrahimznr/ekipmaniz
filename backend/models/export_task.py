"""
ExportTask Model - İskele Bileşenleri Toplu Dışa Aktarım Görev Takibi
Büyük ZIP işlemlerinde arka plan görev (BackgroundTasks) durumu için kullanılır.
"""
from pydantic import BaseModel, Field
from typing import Optional, List, Dict, Any
from datetime import datetime, timezone
import uuid


class ExportTask(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    status: str = "pending"  # pending | processing | completed | failed
    progress: int = 0  # 0-100
    total_items: int = 0
    processed_items: int = 0
    media_count: int = 0
    file_path: Optional[str] = None
    file_size_bytes: Optional[int] = None
    error: Optional[str] = None
    errors: List[Dict[str, Any]] = Field(default_factory=list)
    filter: Dict[str, Any] = Field(default_factory=dict)
    created_by: Optional[str] = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    completed_at: Optional[datetime] = None
