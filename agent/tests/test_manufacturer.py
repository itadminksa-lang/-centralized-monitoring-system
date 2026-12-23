"""Unit tests for manufacturer classification and model extraction logic."""

import unittest

from agent.src.printers.models import (
    classify_printer_type,
    extract_printer_model,
)


class TestManufacturerAndModel(unittest.TestCase):
    """Test suite verifying accurate brand identification and model extraction."""

    def test_classify_by_usb_vid(self) -> None:
        self.assertEqual(classify_printer_type(name="Generic Thermal", vid="1504"), "BIXOLON")
        self.assertEqual(classify_printer_type(name="Barcode Device", vid="0A5F"), "ZEBRA")
        self.assertEqual(classify_printer_type(name="Document Printer", vid="03F0"), "HP")
        self.assertEqual(classify_printer_type(name="Receipt Station", vid="04B8"), "EPSON")

    def test_classify_bixolon_by_name_and_driver(self) -> None:
        self.assertEqual(classify_printer_type(name="Bixolon Thermal Receipt"), "BIXOLON")
        self.assertEqual(classify_printer_type(name="Receipt-01", manufacturer="Samsung Electro-Mechanics"), "BIXOLON")
        self.assertEqual(classify_printer_type(name="Kitchen", model="SRP-350plus"), "BIXOLON")
        self.assertEqual(classify_printer_type(name="Label", model="SLP-TX400"), "BIXOLON")
        self.assertEqual(classify_printer_type(name="Tag", model="XD3-40d"), "BIXOLON")

    def test_classify_zebra_by_name_and_driver(self) -> None:
        self.assertEqual(classify_printer_type(name="Zebra Technologies Barcode"), "ZEBRA")
        self.assertEqual(classify_printer_type(name="Shipping-Label", model="ZDesigner ZD421-203dpi"), "ZEBRA")
        self.assertEqual(classify_printer_type(name="Warehouse", model="ZT411"), "ZEBRA")
        self.assertEqual(classify_printer_type(name="Packing", model="GK420d"), "ZEBRA")

    def test_classify_hp_by_name_and_driver(self) -> None:
        self.assertEqual(classify_printer_type(name="HP LaserJet Pro M404"), "HP")
        self.assertEqual(classify_printer_type(name="Accounting", manufacturer="Hewlett-Packard"), "HP")
        self.assertEqual(classify_printer_type(name="FrontOffice", model="PageWide Color 556"), "HP")

    def test_classify_generic_when_evidence_insufficient(self) -> None:
        self.assertEqual(classify_printer_type(name="Microsoft Print to PDF"), "GENERIC")
        self.assertEqual(classify_printer_type(name="Generic / Text Only"), "GENERIC")
        self.assertEqual(classify_printer_type(name=""), "GENERIC")

    def test_extract_model_bixolon(self) -> None:
        model1 = extract_printer_model(
            name="Counter Receipt",
            driver="BIXOLON SRP-350plus III Driver",
        )
        self.assertEqual(model1, "SRP-350plus")

        model2 = extract_printer_model(
            name="SLP-TX400 Label Printer",
            driver="BIXOLON SLP-TX400",
        )
        self.assertEqual(model2, "SLP-TX400")

    def test_extract_model_zebra(self) -> None:
        model = extract_printer_model(
            name="Zebra Dispatch",
            driver="ZDesigner ZD421-203dpi ZPL",
        )
        self.assertEqual(model, "ZD421")

        model_gk = extract_printer_model(
            name="Packing Table",
            driver="ZDesigner GK420d",
        )
        self.assertEqual(model_gk, "GK420d")

    def test_extract_model_hp(self) -> None:
        model = extract_printer_model(
            name="Admin Office",
            driver="HP LaserJet Pro M404dn",
        )
        self.assertEqual(model, "LaserJet Pro M404dn")

    def test_extract_model_returns_none_for_generic(self) -> None:
        # Must NOT manufacture fake model like 'Bixolon Printer'
        model = extract_printer_model(
            name="Generic Virtual Printer",
            driver="Generic / Text Only",
        )
        self.assertIsNone(model)


if __name__ == "__main__":
    unittest.main()
