import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { resolvePrinterCartridge } from '../../src/utils/printerCartridgeLookup.js';
import {
  buildCeoMasterInventoryCsvContent,
  buildCeoMasterInventoryExcelHtml,
  buildCeoMasterInventoryRows,
  buildFleetExcelHtml,
  computeCeoInventoryTotals,
  groupItemsByCity,
} from '../../src/utils/exportUtils.js';
import { BranchAssetStore } from '../../server/repositories/branchAssetStore.js';
import { MemoryAgentRepository } from '../../server/repositories/memoryAgentRepository.js';
import { createTestClient } from './testHelper.js';
import { BranchMonitoringRecord, PrinterMonitoringRecord } from '../../server/repositories/types.js';
import { BranchNetworkRecord } from '../../src/types/branchNetwork.js';
import { EMPTY_BRANCH_ASSET_COUNTS } from '../../src/types/branchAssets.js';
import {
  buildCombinedBranchCpuSummary,
  mergeOsIntoComputerSoftware,
  parseFullPcSpecDump,
  parsePastedSpecText,
} from '../../src/utils/specPresets.js';

test('resolvePrinterCartridge auto-maps USB HP M127-M128, M402, Zebra, and Bixolon models accurately', () => {
  const hpM127 = resolvePrinterCartridge({
    id: 'p-hp-70',
    printer_name: 'HP LaserJet Pro MFP M127-M128 PCLmS',
    manufacturer: 'HP',
    model: 'HP LaserJet Pro MFP M127-M128 PCLmS',
    device_identifier: 'USB_PH70_HP_LaserJet_Pro_MFP_M127-M128_PCLmS',
    printer_type: 'hp',
  });
  assert.equal(hpM127.supplyModel, 'HP 83A (CF283A)');
  assert.equal(hpM127.source, 'auto_model');

  const hpM402 = resolvePrinterCartridge({
    id: 'p-hp-402',
    printer_name: 'HP LaserJet Pro M402dn',
    manufacturer: 'HP',
    model: 'M402dn',
  });
  assert.equal(hpM402.supplyModel, 'HP 26A (CF226A)');

  const zebra = resolvePrinterCartridge({
    id: 'p-zeb-70',
    printer_name: 'ZDesigner GK420t (Copy 1)',
    manufacturer: 'Zebra',
    model: 'ZDesigner GK420t',
    printer_type: 'barcode_label',
  });
  assert.equal(zebra.supplyModel, '100×50mm Direct Thermal Label Roll');

  const bixolon = resolvePrinterCartridge({
    id: 'p-bix-70',
    printer_name: 'BIXOLON SRP-E300',
    manufacturer: 'BIXOLON',
    model: 'BIXOLON SRP-E300',
    printer_type: 'thermal_receipt',
  });
  assert.equal(bixolon.supplyModel, '80mm Thermal Receipt Roll (80×80mm)');
});

test('resolvePrinterCartridge respects manual override and preserves defaultAutoModel', () => {
  const overrides = { 'p-hp-70': 'HP 83X High Yield (CF283X)' };
  const resolved = resolvePrinterCartridge(
    {
      id: 'p-hp-70',
      printer_name: 'HP LaserJet Pro MFP M127-M128 PCLmS',
      manufacturer: 'HP',
      model: 'M127fn',
    },
    overrides
  );

  assert.equal(resolved.source, 'manual');
  assert.equal(resolved.supplyModel, 'HP 83X High Yield (CF283X)');
  assert.equal(resolved.defaultAutoModel, 'HP 83A (CF283A)');
});

test('buildCeoMasterInventoryRows merges live printers, cartridges, network SIMs, and branch IT assets with grand totals', () => {
  const branches: BranchMonitoringRecord[] = [
    {
      id: 'b70',
      customer_id: 'c1',
      branch_code: 'PHA-70',
      name: 'Al Mujtama Leading Pharmacy 70',
      city: 'Makkah',
      is_active: true,
      agent_status: 'online',
      agent_hostname: 'PH70-CASHIER-1',
      last_heartbeat: new Date().toISOString(),
      total_printers: 3,
      connected_printers: 3,
      problem_printers: 0,
      disconnected_printers: 0,
    },
    {
      id: 'b102',
      customer_id: 'c1',
      branch_code: 'PHA-102',
      name: 'Al Mujtama Leading Pharmacy 102',
      city: 'Makkah',
      is_active: true,
      agent_status: 'online',
      agent_hostname: 'PH102-PC1',
      last_heartbeat: new Date().toISOString(),
      total_printers: 2,
      connected_printers: 2,
      problem_printers: 0,
      disconnected_printers: 0,
    },
  ];

  const printers: PrinterMonitoringRecord[] = [
    {
      id: 'p1',
      branch_id: 'b70',
      branch_name: 'Al Mujtama Leading Pharmacy 70',
      branch_code: 'PHA-70',
      monitoring_agent_id: null,
      agent_hostname: 'PH70-CASHIER-1',
      printer_name: 'HP LaserJet Pro MFP M127-M128 PCLmS',
      printer_type: 'hp',
      manufacturer: 'HP',
      model: 'HP LaserJet Pro MFP M127-M128 PCLmS',
      device_identifier: 'USB_PH70_HP',
      is_active: true,
      status: 'connected',
      last_update: null,
      created_at: '',
      updated_at: '',
    },
    {
      id: 'p2',
      branch_id: 'b70',
      branch_name: 'Al Mujtama Leading Pharmacy 70',
      branch_code: 'PHA-70',
      monitoring_agent_id: null,
      agent_hostname: 'PH70-CASHIER-1',
      printer_name: 'ZDesigner GK420t',
      printer_type: 'barcode_label',
      manufacturer: 'Zebra',
      model: 'ZDesigner GK420t',
      device_identifier: 'USB_PH70_ZEBRA',
      is_active: true,
      status: 'connected',
      last_update: null,
      created_at: '',
      updated_at: '',
    },
    {
      id: 'p3',
      branch_id: 'b70',
      branch_name: 'Al Mujtama Leading Pharmacy 70',
      branch_code: 'PHA-70',
      monitoring_agent_id: null,
      agent_hostname: 'PH70-CASHIER-1',
      printer_name: 'BIXOLON SRP-E300',
      printer_type: 'thermal_receipt',
      manufacturer: 'BIXOLON',
      model: 'SRP-E300',
      device_identifier: 'USB_PH70_BIX',
      is_active: true,
      status: 'connected',
      last_update: null,
      created_at: '',
      updated_at: '',
    },
  ];

  const networkRecords: BranchNetworkRecord[] = [
    {
      id: 'net-70',
      branch_code: 'PHA-70',
      name: 'Al Mujtama Pharmacy 70',
      city: 'Makkah',
      district: 'Al Aziziyah',
      address: 'Main St',
      google_maps_url: '',
      sim_number: '0551234570',
      sim_serial: '89966070',
      service_number: 'SVC-70',
      router_model: 'RUTX50',
      operator: 'STC',
      vendor: 'STC',
      status: 'active',
    },
  ];

  const rows = buildCeoMasterInventoryRows({
    branches,
    printers,
    networkRecords,
    branchAssets: [
      {
        branch_code: 'PHA-70',
        branch_name: 'Al Mujtama Leading Pharmacy 70',
        city: 'Makkah',
        pcs_count: 3,
        cpu_ram_spec: 'Core i5 10th / 8GB / 256GB SSD',
        monitors_count: 3,
        keyboards_count: 3,
        mice_count: 3,
        mouse_pads_count: 3,
        geidea_count: 2,
        cameras_count: 8,
        large_camera_screens_count: 1,
        small_camera_screens_count: 0,
        dvr_nvr_spec: 'Hikvision 8CH',
        printer_wires_count: 4,
        mobiles_count: 1,
        telephones_count: 2,
        thermometers_count: 2,
        barcode_scanners_count: 3,
        cash_drawers_count: 2,
        ups_count: 1,
        computer_software: 'Win 11 Pro + Wasfaty + POS v4.2',
        antivirus_program: 'Kaspersky Endpoint v12',
        branch_email: 'ph70@almujtama.com.sa',
        notes: 'Audited OK',
        updated_at: '2026-12-12T10:00:00Z',
        updated_by: 'IT Admin',
      },
    ],
  });

  assert.equal(rows.length, 2);
  // Natural numeric sort puts PHA-70 first
  assert.equal(rows[0].branch_code, 'PHA-70');
  assert.equal(rows[0].pcs_count, 3);
  assert.equal(rows[0].mouse_pads_count, 3);
  assert.equal(rows[0].geidea_count, 2);
  assert.equal(rows[0].cameras_count, 8);
  assert.equal(rows[0].large_camera_screens_count, 1);
  assert.equal(rows[0].small_camera_screens_count, 0);
  assert.equal(rows[0].printer_wires_count, 4);
  assert.equal(rows[0].telephones_count, 2);
  assert.equal(rows[0].thermometers_count, 2);
  assert.equal(rows[0].computer_software, 'Win 11 Pro + Wasfaty + POS v4.2');
  assert.equal(rows[0].antivirus_program, 'Kaspersky Endpoint v12');
  assert.equal(rows[0].branch_email, 'ph70@almujtama.com.sa');
  assert.equal(rows[0].hp_printers_count, 1);
  assert.equal(rows[0].hp_cartridge_models, 'HP 83A (CF283A)');
  assert.equal(rows[0].zebra_printers_count, 1);
  assert.equal(rows[0].bixolon_printers_count, 1);
  assert.equal(rows[0].sim_number, '0551234570');

  const totals = computeCeoInventoryTotals(rows);
  assert.equal(totals.branchesCount, 2);
  assert.equal(totals.pcs, 3);
  assert.equal(totals.mousePads, 3);
  assert.equal(totals.geidea, 2);
  assert.equal(totals.hpPrinters, 1);
  assert.equal(totals.zebraPrinters, 1);
  assert.equal(totals.bixolonPrinters, 1);
  assert.equal(totals.cameras, 8);
  assert.equal(totals.largeCameraScreens, 1);
  assert.equal(totals.smallCameraScreens, 0);
  assert.equal(totals.printerWires, 4);
  assert.equal(totals.telephones, 2);
  assert.equal(totals.thermometers, 2);
  assert.equal(totals.linkedSims, 1);
});

test('/api/branch-assets API enforces admin auth, supports CRUD + CSV import + cartridge overrides, and persists to disk', async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'branch-assets-test-'));
  const dataFilePath = path.join(tempDir, 'branch-assets.json');
  const store = new BranchAssetStore({ persistToDisk: true, dataFilePath });

  const client = await createTestClient(
    {
      nodeEnv: 'test',
      maxRequestBodySize: '1mb',
      adminAuthToken: 'secret-ceo-token',
    },
    {
      agentRepository: new MemoryAgentRepository(),
      branchAssetStore: store,
    }
  );

  try {
    // 1. Unauthenticated access rejected
    const unauth = await client.request('/api/branch-assets');
    assert.equal(unauth.status, 401);

    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: 'Bearer secret-ceo-token',
    };

    // 2. Save PHA-70 asset inventory
    const putRes = await client.request('/api/branch-assets/branches/pha-70', {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({
        branch_name: 'Al Mujtama Leading Pharmacy 70',
        city: 'Makkah',
        pcs_count: 4,
        cpu_ram_spec: 'Dell OptiPlex 7090 (S/N: FCPY613) | 11th Gen Core i5-11500 @ 2.70GHz | 16 GB DDR4',
        pc_profiles: [
          {
            id: 'pc_1',
            label: 'PC-1',
            computer_name: 'DESKTOP-G7419MF',
            manufacturer: 'Dell Inc.',
            model: 'OptiPlex 7090',
            serial_number: 'FCPY613',
            motherboard: 'Dell Inc. 008PGD',
            bios_version: '1.46.0',
            operating_system: 'Microsoft Windows 11 Pro 64-bit',
            os_version: '10.0.26300',
            processor: '11th Gen Intel Core i5-11500 @ 2.70GHz',
            ram_summary: '16 GB DDR4 • 3200 MHz (2/4 Slots)',
            storage_summary: '224 GB SSD SATA + 238 GB SSD NVMe',
            storage_details: ['KINGSTON SA400537240G • 224 GB SSD SATA'],
            raw_summary: 'Dell OptiPlex 7090 (S/N: FCPY613)',
          },
        ],
        monitors_count: 4,
        keyboards_count: 4,
        mice_count: 4,
        mouse_pads_count: 4,
        geidea_count: 2,
        cameras_count: 10,
        large_camera_screens_count: 1,
        small_camera_screens_count: 1,
        printer_wires_count: 5,
        mobiles_count: 2,
        telephones_count: 2,
        thermometers_count: 3,
        computer_software: 'Win 11 Pro + Wasfaty',
        antivirus_program: 'ESET Endpoint Security',
        branch_email: 'ph251@custom.sa',
      }),
    });
    assert.equal(putRes.status, 200);
    const putJson = await putRes.json();
    assert.equal(putJson.data.asset.branch_code, 'PHA-70');
    assert.equal(putJson.data.asset.pcs_count, 4);
    assert.equal(putJson.data.asset.mouse_pads_count, 4);
    assert.equal(putJson.data.asset.large_camera_screens_count, 1);
    assert.equal(putJson.data.asset.small_camera_screens_count, 1);
    assert.equal(putJson.data.asset.printer_wires_count, 5);
    assert.equal(putJson.data.asset.telephones_count, 2);
    assert.equal(putJson.data.asset.thermometers_count, 3);
    assert.equal(putJson.data.asset.computer_software, 'Win 11 Pro + Wasfaty');
    assert.equal(putJson.data.asset.antivirus_program, 'ESET Endpoint Security');
    assert.equal(putJson.data.asset.branch_email, 'ph251@custom.sa');

    // 3. Save manual cartridge override
    const cartRes = await client.request('/api/branch-assets/printer-cartridges/p-hp-70', {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({ supplyModel: 'HP 83X (CF283X)' }),
    });
    assert.equal(cartRes.status, 200);
    const cartJson = await cartRes.json();
    assert.equal(cartJson.data.snapshot.printerCartridgeOverrides['p-hp-70'], 'HP 83X (CF283X)');

    // 4. Bulk import
    const impRes = await client.request('/api/branch-assets/import', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        assets: [
          {
            branch_code: 'PHA-102',
            branch_name: 'Pharmacy 102',
            pcs_count: 2,
            geidea_count: 1,
            branch_email: '',
          },
        ],
      }),
    });
    assert.equal(impRes.status, 200);
    const impJson = await impRes.json();
    assert.equal(impJson.data.imported, 1);

    // 5. Verify disk persistence with fresh store instance
    const reloaded = new BranchAssetStore({ persistToDisk: true, dataFilePath });
    const snapshot = await reloaded.getSnapshot();
    assert.equal(snapshot.assets.length, 2);
    const pha70Reloaded = snapshot.assets.find((a) => a.branch_code === 'PHA-70');
    assert.ok(pha70Reloaded);
    assert.equal(pha70Reloaded.printer_wires_count, 5);
    assert.equal(pha70Reloaded.thermometers_count, 3);
    assert.equal(pha70Reloaded.branch_email, 'ph251@custom.sa');
    assert.equal(snapshot.printerCartridgeOverrides['p-hp-70'], 'HP 83X (CF283X)');
  } finally {
    await client.close();
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test('parsePastedSpecText extracts clean CPU/RAM from Windows About text and supports multi-line preset lists', () => {
  const winAbout = [
    'Device name\tPH70-CASHIER',
    'Processor\tIntel(R) Core(TM) i5-10400 CPU @ 2.90GHz   2.90 GHz',
    'Installed RAM\t8.00 GB (7.86 GB usable)',
    'System type\t64-bit operating system, x64-based processor',
  ].join('\n');

  const parsedWin = parsePastedSpecText(winAbout, 'cpu');
  assert.equal(parsedWin.wasWindowsSystemInfo, true);
  assert.equal(parsedWin.selectedValue, 'Intel Core i5-10400 @ 2.90GHz / 8GB RAM');
  assert.deepEqual(parsedWin.extractedPresets, ['Intel Core i5-10400 @ 2.90GHz / 8GB RAM']);

  const multiLineList = [
    'Core i5 10th / 8GB / 256GB SSD',
    'Core i5 12th / 16GB / 512GB SSD',
    'Core i5 10th / 8GB / 256GB SSD',
    'Core i3 8th / 4GB / 128GB SSD',
  ].join('\n');

  const parsedList = parsePastedSpecText(multiLineList, 'cpu');
  assert.equal(parsedList.wasWindowsSystemInfo, false);
  assert.equal(parsedList.selectedValue, 'Core i5 10th / 8GB / 256GB SSD');
  assert.equal(parsedList.extractedPresets.length, 3);
});

test('parseFullPcSpecDump accurately parses multi-line Dell/Windows/Storage hardware dump with OCR cleanup and OS merge', () => {
  const realUserSample = `
Computer
Computer Name
DESKTOP-G7419MF
Manufacturer
Dell Inc.
Model
OptiPlex 7090
Serial Number
FCPY613
Motherboard
Dell Inc. 008PGD
BIOS Version
1.46.0
Operating System
Microsoft Windows 11 Pro 64-bit
OS Version
10.0.26300
Processor
Processor
11th Gen Intel(R) Core(TM) 15-11500@2.70GHz
Cores/Threads
6 cores/12 threads
2.71 GHz
Memory (RAM)
Total RAM
16 GB
Memory Type
DDRA
Memory Speed (Bus)
3200 MHz
Total RAM Slots
4
Wied RAM Slots
2
Free RAM Slots
2
128GB

Storage
Disk 1
Grape C
DD
KINGSTON SA400537240G
224 GB
SSD SATA
SKHynix HFS256GDE9X081N 238 GB SSD NVMe
106 GB free of 222 GB
226 GB free of 238 GB
  `;

  const profile = parseFullPcSpecDump(realUserSample, 'PC-1');
  assert.ok(profile);
  assert.equal(profile.computer_name, 'DESKTOP-G7419MF');
  assert.equal(profile.manufacturer, 'Dell Inc.');
  assert.equal(profile.model, 'OptiPlex 7090');
  assert.equal(profile.serial_number, 'FCPY613');
  assert.equal(profile.motherboard, 'Dell Inc. 008PGD');
  assert.equal(profile.bios_version, '1.46.0');
  assert.equal(profile.operating_system, 'Microsoft Windows 11 Pro 64-bit');
  assert.equal(profile.os_version, '10.0.26300');
  assert.ok(profile.processor.includes('Core i5-11500'));
  assert.ok(profile.ram_summary.includes('16 GB DDR4'));
  assert.ok(profile.ram_summary.includes('3200 MHz'));
  assert.ok(profile.ram_summary.includes('2/4 Slots'));
  assert.equal(profile.storage_details.length, 2);
  assert.ok(profile.storage_details[0].includes('KINGSTON SA400537240G'));
  assert.ok(profile.storage_details[0].includes('106 GB free of 222 GB'));
  assert.ok(profile.storage_details[1].includes('SKHynix HFS256GDE9X081N'));
  assert.ok(profile.storage_details[1].includes('226 GB free of 238 GB'));
  assert.ok(profile.raw_summary.includes('OptiPlex 7090'));
  assert.ok(profile.raw_summary.includes('FCPY613'));

  const mergedSw = mergeOsIntoComputerSoftware('Wasfaty + ERP POS', profile.operating_system);
  assert.equal(mergedSw, 'Microsoft Windows 11 Pro 64-bit + Wasfaty + ERP POS');

  const multiSummary = buildCombinedBranchCpuSummary([
    profile,
    { ...profile, id: 'pc_2', label: 'PC-2', model: 'OptiPlex 5090', ram_summary: '8 GB DDR4' },
  ]);
  assert.ok(multiSummary.includes('PC-1: OptiPlex 7090'));
  assert.ok(multiSummary.includes('PC-2: OptiPlex 5090'));
});

test('city-wise grouping creates separate Jeddah, Makkah, and Riyadh sections with summary overview and subtotals in CEO & Fleet exports', () => {
  const branches: BranchMonitoringRecord[] = [
    {
      id: 'b-riyadh-1',
      customer_id: 'c1',
      branch_code: 'PHA-201',
      name: 'Riyadh Olaya Branch',
      city: 'Riyadh',
      is_active: true,
      agent_status: 'online',
      agent_hostname: 'PH201-PC1',
      last_heartbeat: new Date().toISOString(),
      total_printers: 1,
      connected_printers: 1,
      problem_printers: 0,
      disconnected_printers: 0,
    },
    {
      id: 'b-jeddah-2',
      customer_id: 'c1',
      branch_code: 'PHA-120',
      name: 'Jeddah Al Rawdah',
      city: 'Jeddah',
      is_active: true,
      agent_status: 'online',
      agent_hostname: 'PH120-PC1',
      last_heartbeat: new Date().toISOString(),
      total_printers: 2,
      connected_printers: 2,
      problem_printers: 0,
      disconnected_printers: 0,
    },
    {
      id: 'b-makkah-1',
      customer_id: 'c1',
      branch_code: 'PHA-70',
      name: 'Makkah Aziziyah',
      city: 'Makkah',
      is_active: true,
      agent_status: 'online',
      agent_hostname: 'PH70-PC1',
      last_heartbeat: new Date().toISOString(),
      total_printers: 1,
      connected_printers: 1,
      problem_printers: 0,
      disconnected_printers: 0,
    },
    {
      id: 'b-jeddah-1',
      customer_id: 'c1',
      branch_code: 'PHA-105',
      name: 'Jeddah Al Hamra',
      city: 'jeddah',
      is_active: true,
      agent_status: 'online',
      agent_hostname: 'PH105-PC1',
      last_heartbeat: new Date().toISOString(),
      total_printers: 1,
      connected_printers: 1,
      problem_printers: 0,
      disconnected_printers: 0,
    },
  ];

  const grouped = groupItemsByCity(
    branches,
    (b) => b.city,
    (b) => b.branch_code
  );
  assert.deepEqual(
    grouped.map((g) => g.cityMeta.nameEn),
    ['Makkah', 'Jeddah', 'Riyadh']
  );
  assert.deepEqual(
    grouped[1].items.map((b) => b.branch_code),
    ['PHA-105', 'PHA-120']
  );

  const printers: PrinterMonitoringRecord[] = [
    {
      id: 'p-j1',
      branch_id: 'b-jeddah-1',
      branch_name: 'Jeddah Al Hamra',
      branch_code: 'PHA-105',
      monitoring_agent_id: null,
      agent_hostname: 'PH105-PC1',
      printer_name: 'HP LaserJet Pro MFP M127fn',
      printer_type: 'hp',
      manufacturer: 'HP',
      model: 'M127fn',
      device_identifier: 'USB_J1',
      is_active: true,
      status: 'connected',
      last_update: null,
      created_at: '',
      updated_at: '',
    },
    {
      id: 'p-r1',
      branch_id: 'b-riyadh-1',
      branch_name: 'Riyadh Olaya Branch',
      branch_code: 'PHA-201',
      monitoring_agent_id: null,
      agent_hostname: 'PH201-PC1',
      printer_name: 'ZDesigner GK420t',
      printer_type: 'barcode_label',
      manufacturer: 'Zebra',
      model: 'GK420t',
      device_identifier: 'USB_R1',
      is_active: true,
      status: 'connected',
      last_update: null,
      created_at: '',
      updated_at: '',
    },
  ];

  const ceoRows = buildCeoMasterInventoryRows({
    branches,
    printers,
    networkRecords: [],
    branchAssets: [
      {
        ...EMPTY_BRANCH_ASSET_COUNTS,
        branch_code: 'PHA-105',
        branch_name: 'Jeddah Al Hamra',
        city: 'Jeddah',
        pcs_count: 2,
        monitors_count: 2,
        geidea_count: 2,
        updated_at: '2026-12-13T10:00:00Z',
        updated_by: 'Test',
      },
      {
        ...EMPTY_BRANCH_ASSET_COUNTS,
        branch_code: 'PHA-120',
        branch_name: 'Jeddah Al Rawdah',
        city: 'Jeddah',
        pcs_count: 3,
        monitors_count: 3,
        geidea_count: 1,
        updated_at: '2026-12-13T10:00:00Z',
        updated_by: 'Test',
      },
      {
        ...EMPTY_BRANCH_ASSET_COUNTS,
        branch_code: 'PHA-201',
        branch_name: 'Riyadh Olaya Branch',
        city: 'Riyadh',
        pcs_count: 4,
        monitors_count: 4,
        geidea_count: 3,
        updated_at: '2026-12-13T10:00:00Z',
        updated_by: 'Test',
      },
    ],
  });

  const ceoExcel = buildCeoMasterInventoryExcelHtml(ceoRows, 'Al Mujtama');
  assert.ok(ceoExcel.includes('1. City-Wise Summary Overview'));
  assert.ok(ceoExcel.includes('ALL CITIES TOTAL'));
  assert.ok(ceoExcel.includes('MAKKAH (مكة المكرمة)\u200E — 1 Branches'));
  assert.ok(ceoExcel.includes('JEDDAH (جدة)\u200E — 2 Branches'));
  assert.ok(ceoExcel.includes('RIYADH (الرياض)\u200E — 1 Branches'));
  assert.ok(ceoExcel.includes('align="left"'));
  assert.ok(ceoExcel.includes('align="right"'));
  assert.equal(ceoExcel.split('JEDDAH (جدة)\u200E — 2 Branches').length - 1, 2);
  assert.ok(ceoExcel.includes('JEDDAH (2 Sites)'));
  assert.ok(ceoExcel.includes('RIYADH (1 Sites)'));
  assert.ok(ceoExcel.includes('GRAND TOTAL'));

  const jeddahPos = ceoExcel.indexOf('JEDDAH (جدة)\u200E — 2 Branches');
  const jeddahSubtotalPos = ceoExcel.indexOf('JEDDAH (2 Sites)');
  const riyadhPos = ceoExcel.indexOf('RIYADH (الرياض)\u200E — 1 Branches');
  assert.ok(jeddahPos !== -1 && jeddahSubtotalPos > jeddahPos && riyadhPos > jeddahSubtotalPos);

  const ceoCsv = buildCeoMasterInventoryCsvContent(ceoRows, 'Al Mujtama');
  assert.ok(ceoCsv.includes('[CITY SECTION] MAKKAH'));
  assert.ok(ceoCsv.includes('[CITY SECTION] JEDDAH'));
  assert.ok(ceoCsv.includes('SUBTOTAL — JEDDAH'));
  assert.ok(ceoCsv.includes('[CITY SECTION] RIYADH'));
  assert.ok(ceoCsv.includes('SUBTOTAL — RIYADH'));
  assert.ok(ceoCsv.includes('GRAND TOTAL'));

  const fleetExcel = buildFleetExcelHtml(printers, branches, 'Al Mujtama');
  assert.ok(fleetExcel.includes('1. City-Wise Summary Overview'));
  assert.ok(fleetExcel.includes('JEDDAH (جدة)\u200E — 2 Branches'));
  assert.ok(fleetExcel.includes('RIYADH (الرياض)\u200E — 1 Branches'));
  assert.equal(fleetExcel.split('JEDDAH (جدة)\u200E — 2 Branches').length - 1, 2);
  assert.ok(fleetExcel.includes('SUBTOTAL — JEDDAH'));
  assert.ok(fleetExcel.includes('SUBTOTAL — RIYADH'));
});


