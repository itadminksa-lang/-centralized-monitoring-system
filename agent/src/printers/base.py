"""Abstract base class for local printer monitoring subsystems."""

from abc import ABC, abstractmethod
from typing import List

from .models import PrinterDevice, PrinterStatus


class BasePrinterMonitor(ABC):
    """Interface for local printer discovery and status polling."""

    @abstractmethod
    def is_available(self) -> bool:
        """Return True if the underlying OS and device APIs are available in this environment."""
        pass

    @abstractmethod
    def discover_printers(self) -> List[PrinterDevice]:
        """Enumerate locally connected printers on this workstation."""
        pass

    @abstractmethod
    def check_printer_status(self, device_identifier: str) -> PrinterStatus:
        """Query the current connectivity state for a specific printer identifier."""
        pass
