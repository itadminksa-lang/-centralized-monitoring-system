"""Hardened Windows printer discovery, PnP device enumeration, and status polling.

Integrates Windows Print Spooler APIs (win32print) and Windows Management Instrumentation
(WMI Win32_Printer and Win32_PnPEntity) to reliably identify physical printers (BIXOLON, ZEBRA, HP),
extract USB VID/PID metadata, generate stable hardware identifiers, and normalize connectivity states.
"""

from dataclasses import dataclass, replace
import logging
import platform
import time
from typing import Dict, List, Optional, Tuple

from .base import BasePrinterMonitor
from .correlator import (
    PnpDeviceRecord,
    PrinterPnpCorrelator,
    generate_stable_device_identifier,
)
from .models import (
    PrinterDevice,
    PrinterStatus,
    WindowsPrinterMetadata,
    classify_printer_type,
    extract_printer_model,
)
from .pnp import parse_hardware_id, extract_best_hardware_identity
from .status_normalizer import normalize_printer_status
from .topology import (
    ConnectionType,
    EvidenceLevel,
    UsbControllerRecord,
    UsbHubRecord,
    UsbTopologyInfo,
    build_usb_topology,
)
from .hp_consumables import (
    ConsumableAvailability,
    ConsumableSource,
    HpConsumablesMonitor,
    HpConsumablesReport,
    PrinterConsumableInfo,
)

logger = logging.getLogger("printer_agent.printers.windows")


class WindowsPrinterMonitor(BasePrinterMonitor):
    """Production-hardened printer monitor for Windows operating systems."""

    def __init__(
        self,
        discovery_interval_seconds: float = 60.0,
        consumable_poll_interval_seconds: float = 300.0,
        hp_snmp_community: str = "public",
        hp_snmp_timeout_seconds: float = 2.0,
        hp_snmp_enabled: bool = True,
    ) -> None:
        self._is_windows = platform.system() == "Windows"
        self._discovery_interval_seconds = discovery_interval_seconds
        self._last_discovery_time: float = 0.0
        # Internal cache of discovered devices, diagnostic metadata, and USB topology
        self._device_cache: Dict[str, PrinterDevice] = {}
        self._metadata_cache: Dict[str, WindowsPrinterMetadata] = {}
        self._topology_cache: Dict[str, UsbTopologyInfo] = {}

        self._consumables_monitor = HpConsumablesMonitor(
            is_windows=self._is_windows,
            poll_interval_seconds=consumable_poll_interval_seconds,
            snmp_community=hp_snmp_community,
            snmp_timeout_seconds=hp_snmp_timeout_seconds,
            snmp_enabled=hp_snmp_enabled,
        )

        if not self._is_windows:
            logger.info(
                "WindowsPrinterMonitor initialized in non-Windows environment (%s). "
                "Hardware discovery will remain unavailable.",
                platform.system(),
            )

    def is_available(self) -> bool:
        """Confirm host operating system is Windows."""
        return self._is_windows

    def _query_wmi_printers(self) -> List[dict]:
        """Safely query WMI Win32_Printer instances."""
        if not self._is_windows:
            return []

        results = []
        try:
            import win32com.client  # type: ignore

            wmi = win32com.client.GetObject("winmgmts:")
            wmi_printers = wmi.InstancesOf("Win32_Printer")

            for p in wmi_printers:
                name = getattr(p, "Name", None) or getattr(p, "DeviceID", None)
                if not name:
                    continue

                results.append({
                    "name": str(name).strip(),
                    "driver_name": str(getattr(p, "DriverName", "") or "").strip(),
                    "port_name": str(getattr(p, "PortName", "") or "").strip(),
                    "share_name": str(getattr(p, "ShareName", "") or "").strip(),
                    "work_offline": bool(getattr(p, "WorkOffline", False)),
                    "printer_status": int(getattr(p, "PrinterStatus", 0) or 0),
                    "extended_status": int(getattr(p, "ExtendedPrinterStatus", 0) or 0),
                    "attributes": int(getattr(p, "Attributes", 0) or 0),
                    "is_default": bool(getattr(p, "Default", False)),
                })
        except ImportError:
            logger.error("pywin32 / win32com is not installed on this Windows workstation.")
        except Exception as exc:
            logger.warning("WMI Win32_Printer query encountered an issue: %s", exc)

        return results

    def _query_wmi_pnp_entities(self) -> List[PnpDeviceRecord]:
        """Safely query WMI Win32_PnPEntity for printer and USB devices."""
        if not self._is_windows:
            return []

        records: List[PnpDeviceRecord] = []
        try:
            import win32com.client  # type: ignore

            wmi = win32com.client.GetObject("winmgmts:")
            # Filter query to printer, print queue, and USB devices to maintain low overhead
            query = (
                "SELECT DeviceID, Name, Description, PNPClass, Manufacturer, "
                "HardwareID, CompatibleID, Status, ConfigManagerErrorCode, "
                "LocationInformation, Service "
                "FROM Win32_PnPEntity "
                "WHERE PNPClass = 'Printer' OR PNPClass = 'PrintQueue' "
                "OR DeviceID LIKE 'USBPRINT%' OR DeviceID LIKE 'USB%'"
            )
            entities = wmi.ExecQuery(query)

            for e in entities:
                device_id = str(getattr(e, "DeviceID", "") or "").strip()
                name = str(getattr(e, "Name", "") or "").strip()
                if not device_id:
                    continue

                raw_hw_ids = getattr(e, "HardwareID", None)
                hw_ids = []
                if raw_hw_ids:
                    try:
                        hw_ids = [str(hw).strip() for hw in raw_hw_ids if hw]
                    except Exception:
                        hw_ids = [str(raw_hw_ids).strip()]

                raw_compat_ids = getattr(e, "CompatibleID", None)
                compat_ids = []
                if raw_compat_ids:
                    try:
                        compat_ids = [str(c).strip() for c in raw_compat_ids if c]
                    except Exception:
                        compat_ids = [str(raw_compat_ids).strip()]

                loc_info = str(getattr(e, "LocationInformation", "") or "").strip() or None
                service = str(getattr(e, "Service", "") or "").strip() or None

                records.append(PnpDeviceRecord(
                    device_id=device_id,
                    name=name or device_id,
                    description=str(getattr(e, "Description", "") or "").strip() or None,
                    pnp_class=str(getattr(e, "PNPClass", "") or "").strip() or None,
                    manufacturer=str(getattr(e, "Manufacturer", "") or "").strip() or None,
                    hardware_ids=hw_ids,
                    status=str(getattr(e, "Status", "OK") or "OK").strip(),
                    config_error_code=int(getattr(e, "ConfigManagerErrorCode", 0) or 0),
                    location_information=loc_info,
                    location_paths=[],
                    parent_device_id=None,
                    service=service,
                    compatible_ids=compat_ids,
                ))
        except Exception as exc:
            logger.warning("WMI Win32_PnPEntity query encountered an issue: %s", exc)

        return records

    def _query_wmi_usb_controllers(self) -> List[UsbControllerRecord]:
        """Safely query WMI Win32_USBController."""
        if not self._is_windows:
            return []

        controllers: List[UsbControllerRecord] = []
        try:
            import win32com.client  # type: ignore

            wmi = win32com.client.GetObject("winmgmts:")
            entities = wmi.ExecQuery("SELECT DeviceID, Name, Manufacturer, Service FROM Win32_USBController")
            for c in entities:
                dev_id = str(getattr(c, "DeviceID", "") or "").strip()
                name = str(getattr(c, "Name", "") or "").strip()
                if not dev_id and not name:
                    continue
                controllers.append(UsbControllerRecord(
                    device_id=dev_id,
                    name=name or dev_id,
                    manufacturer=str(getattr(c, "Manufacturer", "") or "").strip() or None,
                    service=str(getattr(c, "Service", "") or "").strip() or None,
                ))
        except Exception as exc:
            logger.debug("WMI Win32_USBController query encountered an issue: %s", exc)

        return controllers

    def _query_wmi_usb_hubs(self) -> List[UsbHubRecord]:
        """Safely query WMI Win32_USBHub."""
        if not self._is_windows:
            return []

        hubs: List[UsbHubRecord] = []
        try:
            import win32com.client  # type: ignore

            wmi = win32com.client.GetObject("winmgmts:")
            entities = wmi.ExecQuery("SELECT DeviceID, Name, Description, PNPDeviceID FROM Win32_USBHub")
            for h in entities:
                dev_id = str(getattr(h, "DeviceID", "") or "").strip()
                name = str(getattr(h, "Name", "") or "").strip()
                if not dev_id and not name:
                    continue
                hubs.append(UsbHubRecord(
                    device_id=dev_id,
                    name=name or dev_id,
                    description=str(getattr(h, "Description", "") or "").strip() or None,
                    pnp_device_id=str(getattr(h, "PNPDeviceID", "") or "").strip() or None,
                ))
        except Exception as exc:
            logger.debug("WMI Win32_USBHub query encountered an issue: %s", exc)

        return hubs

    def _query_spooler_printers(self) -> List[dict]:
        """Query local Print Spooler directly via win32print."""
        if not self._is_windows:
            return []

        results = []
        try:
            import win32print  # type: ignore

            # PRINTER_ENUM_LOCAL (2) | PRINTER_ENUM_CONNECTIONS (4)
            flags = win32print.PRINTER_ENUM_LOCAL | win32print.PRINTER_ENUM_CONNECTIONS
            printers = win32print.EnumPrinters(flags, None, 2)

            for p in printers:
                name = p.get("pPrinterName", "")
                if not name:
                    continue

                attributes = int(p.get("Attributes", 0))
                work_offline = bool(attributes & 0x00000400)  # PRINTER_ATTRIBUTE_WORK_OFFLINE

                results.append({
                    "name": str(name).strip(),
                    "driver_name": str(p.get("pDriverName", "") or "").strip(),
                    "port_name": str(p.get("pPortName", "") or "").strip(),
                    "share_name": str(p.get("pShareName", "") or "").strip(),
                    "work_offline": work_offline,
                    "printer_status": int(p.get("Status", 0)),
                    "extended_status": 0,
                    "attributes": attributes,
                    "is_default": False,
                })
        except ImportError:
            logger.debug("win32print module not available.")
        except Exception as exc:
            logger.warning("Print Spooler EnumPrinters query failed: %s", exc)

        return results

    def discover_printers(self) -> List[PrinterDevice]:
        """Perform full discovery of printers and underlying PnP devices on Windows.

        Deduplicates records across WMI and Print Spooler, correlates physical PnP hardware,
        extracts USB VID/PID metadata, generates stable identifiers, and normalizes status.
        """
        if not self._is_windows:
            logger.warning(
                "Cannot perform Windows printer discovery: Operating system is '%s' (Windows required). "
                "Returning 0 devices (no fake data generated).",
                platform.system(),
            )
            return []

        start_time = time.time()
        logger.debug("Beginning Windows printer discovery sweep...")

        # 1. Enumerate queues from WMI and/or Spooler
        wmi_queues = []
        try:
            wmi_queues = self._query_wmi_printers()
        except Exception as exc:
            logger.warning("Failed to query WMI printers: %s", exc)

        spooler_queues = []
        try:
            spooler_queues = self._query_spooler_printers()
        except Exception as exc:
            logger.warning("Failed to query Spooler printers: %s", exc)

        # Combine and deduplicate by normalized printer name
        combined_queues: Dict[str, dict] = {}
        for q in wmi_queues:
            key = q["name"].upper().strip()
            combined_queues[key] = q

        for q in spooler_queues:
            key = q["name"].upper().strip()
            if key not in combined_queues:
                combined_queues[key] = q
            else:
                # Merge richer attributes if available
                existing = combined_queues[key]
                if not existing.get("driver_name") and q.get("driver_name"):
                    existing["driver_name"] = q["driver_name"]
                if not existing.get("port_name") and q.get("port_name"):
                    existing["port_name"] = q["port_name"]

        # 2. Enumerate PnP entities, USB controllers, and USB hubs for correlation and topology
        pnp_records = []
        try:
            pnp_records = self._query_wmi_pnp_entities()
        except Exception as exc:
            logger.warning("Failed to query WMI PnP entities: %s", exc)

        controllers = []
        try:
            controllers = self._query_wmi_usb_controllers()
        except Exception as exc:
            logger.debug("Failed to query WMI USB controllers: %s", exc)

        hubs = []
        try:
            hubs = self._query_wmi_usb_hubs()
        except Exception as exc:
            logger.debug("Failed to query WMI USB hubs: %s", exc)

        correlator = PrinterPnpCorrelator(pnp_records)

        discovered_devices: List[PrinterDevice] = []
        new_metadata_cache: Dict[str, WindowsPrinterMetadata] = {}
        new_topology_cache: Dict[str, UsbTopologyInfo] = {}

        for queue_key, q in combined_queues.items():
            name = q["name"]
            driver = q.get("driver_name")
            port = q.get("port_name")

            # Correlate with physical PnP entity
            corr_result = correlator.correlate(
                printer_name=name,
                port_name=port,
                driver_name=driver,
            )

            matched_pnp = corr_result.matched_pnp
            parent_usb = corr_result.parent_usb_pnp

            pnp_id = matched_pnp.device_id if matched_pnp else None
            pnp_name = matched_pnp.name if matched_pnp else None
            pnp_status = matched_pnp.status if matched_pnp else None
            pnp_error = matched_pnp.config_error_code if matched_pnp else None

            hw_info = corr_result.hardware_info
            vid = hw_info.vid
            pid = hw_info.pid
            serial = hw_info.serial_number

            # Determine stable device identifier
            device_id = generate_stable_device_identifier(
                printer_name=name,
                port_name=port,
                driver_name=driver,
                pnp_device_id=pnp_id,
                usb_vid=vid,
                usb_pid=pid,
                usb_serial=serial,
            )

            # Classify manufacturer / brand
            pnp_mfg = matched_pnp.manufacturer if matched_pnp else None
            printer_type = classify_printer_type(
                name=name,
                manufacturer=driver or pnp_mfg,
                model=driver,
                vid=vid,
            )

            # Extract model
            model = extract_printer_model(name=name, driver=driver, pnp_name=pnp_name)

            # Normalize connectivity status
            status = normalize_printer_status(
                work_offline=q.get("work_offline", False),
                printer_status=q.get("printer_status", 0),
                extended_status=q.get("extended_status", 0),
                attributes=q.get("attributes", 0),
                pnp_present=matched_pnp.present if matched_pnp else None,
                pnp_status=pnp_status,
                pnp_error_code=pnp_error,
            )

            # Location and parent topology extraction
            loc_info = None
            loc_paths = []
            parent_dev_id = None
            parent_dev_name = None

            if matched_pnp:
                loc_info = matched_pnp.location_information
                loc_paths = list(matched_pnp.location_paths or [])
                parent_dev_id = matched_pnp.parent_device_id

            if parent_usb:
                if not loc_info:
                    loc_info = parent_usb.location_information
                if not loc_paths and parent_usb.location_paths:
                    loc_paths = list(parent_usb.location_paths)
                parent_dev_id = parent_usb.device_id
                parent_dev_name = parent_usb.name

            # Associate USB hub and controller where available
            matched_hub = hubs[0] if hubs else None
            matched_controller = controllers[0] if controllers else None

            # Build USB/PnP topology info with explicit evidence classification
            combined_hw_ids = (matched_pnp.hardware_ids if matched_pnp else []) + (parent_usb.hardware_ids if parent_usb else [])
            topology = build_usb_topology(
                device_identifier=device_id,
                printer_name=name,
                port_name=port,
                driver_name=driver,
                pnp_device_id=pnp_id,
                hardware_ids=combined_hw_ids,
                usb_vid=vid,
                usb_pid=pid,
                usb_serial=serial,
                location_info=loc_info,
                location_paths=loc_paths,
                parent_device_id=parent_dev_id,
                parent_device_name=parent_dev_name,
                parent_hub_id=matched_hub.device_id if matched_hub else None,
                hub_name=matched_hub.name if matched_hub else None,
                controller_id=matched_controller.device_id if matched_controller else None,
                controller_name=matched_controller.name if matched_controller else None,
            )

            device = PrinterDevice(
                name=name,
                printer_type=printer_type,
                manufacturer=pnp_mfg or driver or None,
                model=model,
                device_identifier=device_id,
                status=status,
                is_active=True,
                connection_type=topology.connection_type.value,
            )
            discovered_devices.append(device)

            # Save internal diagnostic metadata with attached topology and consumables
            metadata = WindowsPrinterMetadata(
                printer_name=name,
                driver_name=driver,
                port_name=port,
                share_name=q.get("share_name"),
                is_default=q.get("is_default", False),
                work_offline=q.get("work_offline", False),
                raw_printer_status=q.get("printer_status", 0),
                raw_extended_status=q.get("extended_status", 0),
                raw_attributes=q.get("attributes", 0),
                pnp_device_id=pnp_id,
                hardware_ids=matched_pnp.hardware_ids if matched_pnp else [],
                usb_vid=vid,
                usb_pid=pid,
                usb_serial=serial,
                discovery_source="WMI_PnP" if pnp_id else "SPOOLER",
                correlation_confidence=corr_result.confidence,
                correlated_pnp_name=pnp_name,
                topology=topology,
                connection_type=topology.connection_type.value,
            )

            # Query / attach authentic HP consumables (cached at slow interval, default 300s)
            consumables = self._consumables_monitor.get_consumables(
                device=device,
                metadata=metadata,
                force_refresh=False,
            )
            metadata = replace(metadata, consumables=consumables)

            new_metadata_cache[device_id] = metadata
            new_topology_cache[device_id] = topology

        # Update cache
        self._device_cache = {d.device_identifier: d for d in discovered_devices}
        self._metadata_cache = new_metadata_cache
        self._topology_cache = new_topology_cache
        self._last_discovery_time = time.time()

        elapsed = time.time() - start_time
        logger.info(
            "Windows printer discovery completed in %.2fs: Discovered %d printer(s).",
            elapsed,
            len(discovered_devices),
        )

        return discovered_devices

    def check_printer_status(self, device_identifier: str) -> PrinterStatus:
        """Fast status polling for an established printer identifier."""
        if not self._is_windows:
            return PrinterStatus.DISCONNECTED

        # If device is cached, query spooler for quick status
        device = self._device_cache.get(device_identifier)
        if not device:
            # Fallback to full discovery if not in cache
            self.discover_printers()
            device = self._device_cache.get(device_identifier)
            if not device:
                return PrinterStatus.DISCONNECTED

        try:
            import win32print  # type: ignore

            # Query spooler directly for low-overhead check
            h_printer = win32print.OpenPrinter(device.name)
            try:
                info = win32print.GetPrinter(h_printer, 2)
                attributes = int(info.get("Attributes", 0))
                work_offline = bool(attributes & 0x00000400)
                raw_status = int(info.get("Status", 0))

                return normalize_printer_status(
                    work_offline=work_offline,
                    printer_status=raw_status,
                    attributes=attributes,
                )
            finally:
                win32print.ClosePrinter(h_printer)
        except Exception as exc:
            logger.debug("Fast status check via win32print failed for '%s': %s", device.name, exc)

        # Fallback to cached status
        return device.status

    def get_metadata(self, device_identifier: str) -> Optional[WindowsPrinterMetadata]:
        """Retrieve rich internal Windows metadata for a specific printer (for diagnostics)."""
        return self._metadata_cache.get(device_identifier)

    def get_topology(self, device_identifier: str) -> Optional[UsbTopologyInfo]:
        """Retrieve rich USB/PnP connection topology mapping for a specific printer."""
        return self._topology_cache.get(device_identifier)

    def get_hp_consumables(
        self, device_identifier: str, force_refresh: bool = False
    ) -> Optional[HpConsumablesReport]:
        """Retrieve authentic HP consumable information for a specific printer."""
        device = self._device_cache.get(device_identifier)
        if not device:
            return None
        metadata = self._metadata_cache.get(device_identifier)
        report = self._consumables_monitor.get_consumables(
            device=device,
            metadata=metadata,
            force_refresh=force_refresh,
        )
        if metadata:
            self._metadata_cache[device_identifier] = replace(metadata, consumables=report)
        return report

    def get_all_hp_consumables(
        self, force_refresh: bool = False
    ) -> Dict[str, HpConsumablesReport]:
        """Retrieve authentic consumable reports for all discovered printers."""
        reports: Dict[str, HpConsumablesReport] = {}
        for dev_id in list(self._device_cache.keys()):
            rep = self.get_hp_consumables(dev_id, force_refresh=force_refresh)
            if rep is not None:
                reports[dev_id] = rep
        return reports
