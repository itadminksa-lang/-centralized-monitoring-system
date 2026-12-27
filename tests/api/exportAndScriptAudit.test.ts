import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildFleetCsvContent,
  buildFleetExcelHtml,
  buildFleetJsonPayload,
  escapeCsv,
  resolveBranchExportNetworkInfo,
} from '../../src/utils/exportUtils.js';
import {
  buildNetworkFleetCsvContent,
  buildNetworkFleetExcelHtml,
  escapeNetworkCsvCell,
  parseCsvRowFields,
  parseNetworkFleetCsv,
} from '../../src/utils/networkCsvUtils.js';
import { drawWrappedText, formatPdfTimestamp } from '../../src/utils/gatePassPdf.js';
import { generatePrintableHtml } from '../../src/utils/gatePassHtml.js';
import {
  generateZebraCartonPrintHtml,
  generateZebraCartonZpl,
} from '../../src/utils/zebraCartonLabel.js';
import {
  buildBranchPingBatchScript,
  buildBranchPingPowerShellScript,
  buildSilentOneFileVbsLauncher,
} from '../../src/utils/branchPingScripts.js';
import type { BranchMonitoringRecord, PrinterMonitoringRecord } from '../../server/repositories/types.js';
import type { BranchNetworkRecord, CustomColumnDefinition } from '../../src/types/branchNetwork.js';
import type { DispatchVoucher } from '../../src/types/warehouse.js';

const sampleBranchOffline: BranchMonitoringRecord = {
  id: 'br-off-1',
  customer_id: 'cust-343',
  branch_code: 'S105',
  name: 'Branch S105 Offline',
  city: 'Jeddah',
  country: 'SA',
  agent_status: 'offline',
  agent_hostname: 'WS-S105-01',
  agent_version: '1.0.0',
  last_heartbeat: '2026-12-21T10:00:00.000Z',
  is_active: true,
  total_printers: 0,
  connected_printers: 0,
  disconnected_printers: 0,
  problem_printers: 0,
};

const sampleBranchOnline: BranchMonitoringRecord = {
  id: 'br-on-1',
  customer_id: 'cust-343',
  branch_code: 'S212',
  name: 'Branch S212 Active',
  city: 'Makkah',
  country: 'SA',
  agent_status: 'online',
  agent_hostname: 'WS-S212-01',
  agent_version: '1.0.0',
  last_heartbeat: '2026-12-21T10:05:00.000Z',
  is_active: true,
  total_printers: 1,
  connected_printers: 1,
  disconnected_printers: 0,
  problem_printers: 0,
};

const sampleBranchClosed: BranchMonitoringRecord = {
  id: 'br-cls-1',
  customer_id: 'cust-343',
  branch_code: 'S003',
  name: 'Branch S003 Closed',
  city: 'Riyadh',
  country: 'SA',
  agent_status: 'offline',
  agent_hostname: null,
  agent_version: null,
  last_heartbeat: null,
  is_active: false,
  total_printers: 0,
  connected_printers: 0,
  disconnected_printers: 0,
  problem_printers: 0,
};

const samplePrinters: PrinterMonitoringRecord[] = [
  {
    id: 'prt-1',
    branch_id: 'br-on-1',
    branch_name: 'Branch S212 Active',
    branch_code: 'S212',
    monitoring_agent_id: 'agt-1',
    agent_hostname: 'WS-S212-01',
    printer_name: 'HP LaserJet Pro',
    printer_type: 'Network',
    manufacturer: 'HP',
    model: 'M404dn',
    device_identifier: '192.168.10.25',
    status: 'connected',
    is_active: true,
    last_update: '2026-12-21T10:05:00.000Z',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-12-21T10:05:00.000Z',
  },
];

const sampleColumns: CustomColumnDefinition[] = [
  { id: 'branch_code', label: 'Branch Code', type: 'text', visible: true, isCustom: false },
  { id: 'city', label: 'City', type: 'text', visible: true, isCustom: false },
  { id: 'address', label: 'Address', type: 'text', visible: true, isCustom: false },
  { id: 'sim_number', label: 'SIM Number', type: 'text', visible: true, isCustom: false },
  { id: 'operator', label: 'Operator', type: 'text', visible: true, isCustom: false },
  { id: 'status', label: 'Status', type: 'badge', visible: true, isCustom: false },
  { id: 'notes_col', label: 'Custom Notes', type: 'text', visible: true, isCustom: true },
];

test('fleet exports do not fabricate fake 212.118.x.x IPs or mark offline/unprobed branches as ONLINE (Excellent)', () => {
  const fleetRecords: BranchNetworkRecord[] = [
    {
      id: 'net-212',
      branch_code: 'S212',
      name: 'Makkah Aziziyah',
      city: 'Makkah',
      district: 'Aziziyah',
      address: 'Aziziyah Main St',
      google_maps_url: 'https://maps.example.com/?q=S212',
      sim_number: '0551234567',
      sim_serial: '8996601',
      service_number: 'SVC-212',
      router_model: 'RUTX50',
      operator: 'STC',
      vendor: 'STC',
      status: 'active',
    },
  ];

  const offlineInfo = resolveBranchExportNetworkInfo(sampleBranchOffline, undefined, undefined);
  assert.equal(offlineInfo.status, 'OFFLINE (Agent Down)');
  assert.equal(offlineInfo.pingLatencyMs, null);
  assert.equal(offlineInfo.publicIp, 'WS-S105-01');
  assert.ok(!offlineInfo.publicIp.includes('212.118.'));

  const closedInfo = resolveBranchExportNetworkInfo(sampleBranchClosed, undefined, undefined);
  assert.equal(closedInfo.status, 'CLOSED');
  assert.equal(closedInfo.publicIp, 'Pending Agent');

  const liveInfo = resolveBranchExportNetworkInfo(sampleBranchOnline, fleetRecords[0], {
    branch_code: 'S212',
    latency_ms: 23.44,
    packet_loss: 0,
    hostname: 'WS-S212-LIVE',
  });
  assert.equal(liveInfo.status, 'ONLINE (Verified)');
  assert.equal(liveInfo.pingLatencyMs, 23.4);
  assert.equal(liveInfo.isp, 'STC');
  assert.equal(liveInfo.gateway, 'RUTX50 • 0551234567');
  assert.equal(liveInfo.publicIp, 'WS-S212-LIVE');

  const csv = buildFleetCsvContent(
    samplePrinters,
    [sampleBranchOffline, sampleBranchOnline, sampleBranchClosed],
    'Al-Mujtama',
    {
      networkRecords: fleetRecords,
      speedRecords: [{ branch_code: 'S212', latency_ms: 23.4, packet_loss: 0 }],
    }
  );
  assert.ok(!csv.includes('212.118.'));
  assert.ok(!csv.includes('ONLINE (Excellent)'));
  assert.ok(csv.includes('OFFLINE (Agent Down)'));
  assert.ok(csv.includes('CLOSED'));
  assert.ok(csv.includes('ONLINE (Verified)'));

  const excel = buildFleetExcelHtml(
    samplePrinters,
    [sampleBranchOffline, sampleBranchOnline, sampleBranchClosed],
    'Al-Mujtama',
    { networkRecords: fleetRecords }
  );
  assert.ok(!excel.includes('212.118.'));
  assert.ok(!excel.includes('ONLINE (Excellent)'));
  assert.ok(excel.includes('OFFLINE (Agent Down)'));

  const json = buildFleetJsonPayload(
    samplePrinters,
    [sampleBranchOffline, sampleBranchOnline],
    'Al-Mujtama',
    {
      networkRecords: fleetRecords,
      speedRecords: [{ branch_code: 'S212', latency_ms: 19.2, packet_loss: 0 }],
    }
  );
  assert.equal(json.branches[0].network.status, 'OFFLINE (Agent Down)');
  assert.equal(json.branches[1].network.pingLatencyMs, 19.2);
});

test('CSV and Excel helpers neutralize formula injection payloads and escape quotes/HTML', () => {
  assert.equal(escapeCsv('=CMD()'), "'=CMD()");
  assert.equal(escapeCsv('+1+1'), "'+1+1");
  assert.equal(escapeCsv('-2+3'), "'-2+3");
  assert.equal(escapeCsv('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(escapeCsv('He said "Hello", Ok'), '"He said ""Hello"", Ok"');

  assert.equal(escapeNetworkCsvCell('=1+1'), "'=1+1");
  assert.equal(escapeNetworkCsvCell('A, "B"'), '"A, ""B"""');

  const maliciousBranches: BranchNetworkRecord[] = [
    {
      id: 'evil-1',
      branch_code: 'S999',
      name: '=HYPERLINK("http://bad","Click")',
      city: 'Jeddah',
      district: 'Central',
      address: '<script>alert(1)</script> & "Main St"',
      google_maps_url: '',
      sim_number: '=1+2',
      sim_serial: '',
      service_number: '',
      router_model: 'RUTX50',
      operator: 'STC',
      vendor: 'STC',
      status: 'active',
      custom_fields: { notes_col: '@CMD|calc' },
    },
  ];

  const networkCsv = buildNetworkFleetCsvContent(maliciousBranches, sampleColumns);
  assert.ok(networkCsv.startsWith('\uFEFF'));
  assert.ok(networkCsv.includes("'=1+2"));
  assert.ok(networkCsv.includes("'@CMD|calc"));

  const networkExcel = buildNetworkFleetExcelHtml(maliciousBranches, sampleColumns);
  assert.ok(!networkExcel.includes('<script>alert(1)</script>'));
  assert.ok(networkExcel.includes('&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;Main St&quot;'));
});

test('parseNetworkFleetCsv parses RFC-4180 quoted quotes, strips BOM, and avoids fabricated ping_ms', () => {
  const fields = parseCsvRowFields('S301,Jeddah,"Al-Salam, ""North"" District",0500000001');
  assert.deepEqual(fields, ['S301', 'Jeddah', 'Al-Salam, "North" District', '0500000001']);

  const csvWithBom =
    '\uFEFFBranch Code,City,District,Address,SIM Number,Operator,Serial,Service,Router,Vendor,Status\r\n' +
    'S301,Jeddah,Salam,"North ""Gate"", Bldg 4",0501112233,STC,8996609,SVC-9,RUTX50,STC,Active';

  const parsed = parseNetworkFleetCsv(csvWithBom, sampleColumns);
  assert.equal(parsed.error, undefined);
  assert.equal(parsed.branches.length, 1);
  assert.equal(parsed.branches[0].branch_code, 'S301');
  assert.equal(parsed.branches[0].address, 'North "Gate", Bldg 4');
  assert.equal(parsed.branches[0].ping_ms, undefined);
});

test('PDF timestamp formatting, word/token wrapping, HTML print, and Zebra carton label clamping work safely', () => {
  const formatted = formatPdfTimestamp('2026-12-21T10:15:30.000Z');
  assert.match(formatted, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  assert.equal(formatPdfTimestamp(null), '—');

  const drawnLines: string[] = [];
  const fakeCtx = {
    measureText: (text: string) => ({ width: text.length * 10 }),
    fillText: (text: string) => {
      drawnLines.push(text);
    },
  } as unknown as CanvasRenderingContext2D;

  const count = drawWrappedText(
    fakeCtx,
    'VERYLONGSERIALNUMBERWITHOUTSPACES1234567890',
    0,
    0,
    120,
    20,
    4
  );
  assert.ok(count >= 2 && count <= 4);
  for (const line of drawnLines) {
    assert.ok(line.length * 10 <= 130, `line too wide: ${line}`);
  }

  const voucher: DispatchVoucher = {
    id: 'dsp-test-42',
    voucher_number: 'VCH-2026-0042',
    destination_branch_id: 'br-on-1',
    destination_branch_name: 'Makkah Branch',
    destination_branch_city: 'Makkah',
    equipment_id: 'wh-9001',
    equipment_code: 'ASSET-9001',
    equipment_name: 'Zebra Printer',
    equipment_category: 'printer',
    equipment_brand: 'Zebra',
    equipment_serial: 'ZBR-99999',
    requested_by: 'Branch Manager',
    dispatched_by: 'IT Store',
    dispatched_at: '2026-12-21T08:30:00.000Z',
    courier_or_driver: 'Fleet Courier',
    urgency: 'urgent',
    status: 'in_transit',
    reason_or_ticket: 'POS Label Replacement',
    notes: 'Handle with care',
  };

  const printableHtml = generatePrintableHtml(voucher, {
    qrDataUrl: 'data:image/png;base64,AAAA',
    signOffUrl: 'https://example.com/sign',
  });
  assert.ok(!printableHtml.includes('2026-12-21T08:30:00.000Z'));
  assert.ok(printableHtml.includes('overflow-wrap: anywhere'));

  const badCartons = [
    {
      id: 'c-bad',
      destination: 'S212',
      cartonNumber: Number.NaN,
      totalCartons: -3,
      cartonCode: 'CTN-BAD-01',
      contents: [{ id: '1', name: 'Scanner', qty: 1 }],
      approxWeightKg: '2.0',
      noteOrBin: 'BIN-1',
      preparedBy: 'IT',
    },
  ];
  const zpl = generateZebraCartonZpl(badCartons);
  assert.ok(zpl.includes('CARTON 1 / 1'));
  assert.ok(!zpl.includes('NaN'));

  const labelHtml = generateZebraCartonPrintHtml(badCartons);
  assert.ok(labelHtml.includes('CARTON 1 / 1'));
  assert.ok(!labelHtml.includes('NaN'));
});

test('agent script and onboarding installer do not contain hardcoded tokens or dev preview URLs', () => {
  const batScript = fs.readFileSync(path.resolve('agent/run_on_it_backup.bat'), 'utf8');
  assert.ok(!batScript.includes('ais-dev-'));
  assert.ok(!batScript.includes('CPM_AGENT_7f9K2m'));
  assert.ok(batScript.includes('AGENT_AUTH_TOKEN='));

  const addBranchModal = fs.readFileSync(path.resolve('src/components/AddBranchModal.tsx'), 'utf8');
  assert.ok(!addBranchModal.includes('CPM_AGENT_SECRET_TOKEN'));
  assert.ok(!addBranchModal.includes('CPM_AGENT_7f9K2m'));

  const psScript = buildBranchPingPowerShellScript({
    branchCode: 'S212',
    branchName: 'Makkah Branch',
    apiBaseUrl: 'https://ops.example.com/',
    silentByDefault: true,
  });
  assert.ok(psScript.includes('$SILENT_DEFAULT = $true'));
  assert.ok(psScript.includes('-WindowStyle Hidden'));
  assert.ok(psScript.includes('WScript.Shell'));
  assert.ok(psScript.includes('System.Threading.Mutex'));
  assert.ok(psScript.includes('Tls12'));
  assert.ok(psScript.includes('DefaultConnectionLimit = 16'));
  assert.ok(psScript.includes('Expect100Continue = $false'));
  assert.ok(psScript.includes('scriptblock]::Create'));
  assert.ok(!psScript.includes('\\${CHUNK_URL}'));
  assert.ok(psScript.includes('Dispose()'));
  assert.ok(psScript.includes('AGENT_AUTH_TOKEN'));
  assert.ok(psScript.includes('https://ops.example.com/api/speedtest/telemetry'));

  const vbsScript = buildSilentOneFileVbsLauncher({
    branchCode: 'S212',
    branchName: 'Makkah "Main"',
    apiBaseUrl: 'https://ops.example.com',
  });
  assert.ok(vbsScript.includes('CreateObject("WScript.Shell")'));
  assert.ok(vbsScript.includes('-SilentWorker'));
  assert.ok(vbsScript.includes(', 0, False'));
  assert.ok(vbsScript.includes('branch-ping-s212.ps1'));
  assert.ok(vbsScript.includes('scriptblock]::Create'));

  const batRunner = buildBranchPingBatchScript({
    branchCode: 'S212',
    branchName: 'Makkah',
    apiBaseUrl: 'https://ops.example.com',
  });
  assert.ok(batRunner.includes('-Foreground'));
  assert.ok(batRunner.includes('scriptblock]::Create'));
  assert.ok(batRunner.includes('https://ops.example.com/api/speedtest/telemetry'));
});

test('unified per-branch Windows agent endpoint serves all-in-one ps1, silent vbs, and bat scripts', async () => {
  const { createTestClient } = await import('./testHelper.js');
  const client = await createTestClient({ nodeEnv: 'test', maxRequestBodySize: '1mb' });
  try {
    const psRes = await client.request(
      '/api/agent/download-windows-agent?branch_code=S107&customer_code=343&format=ps1'
    );
    assert.equal(psRes.status, 200);
    assert.match(
      psRes.headers.get('content-disposition') ?? '',
      /almujtama_agent_S107\.ps1/
    );
    const psBody = await psRes.text();
    assert.ok(psBody.includes('$branchCode      = "S107"'));
    assert.ok(psBody.includes('/api/agent/register'));
    assert.ok(psBody.includes('/api/agent/printers/snapshot'));
    assert.ok(psBody.includes('/api/agent/heartbeat'));
    assert.ok(psBody.includes('/api/speedtest/telemetry'));
    assert.ok(psBody.includes('${controlPlaneUrl}/api/speedtest/chunk'));
    assert.ok(!psBody.includes('\\${controlPlaneUrl}'));
    assert.ok(psBody.includes('/api/agent/commands/pending'));
    assert.ok(psBody.includes('Restart-Service -Name Spooler -Force'));
    assert.ok(psBody.includes('-WindowStyle Hidden'));
    assert.ok(psBody.includes('Local\\AlMujtamaUnified_'));
    assert.ok(psBody.includes('Get-WorkstationSpecs'));
    assert.ok(psBody.includes('Win32_ComputerSystem'));
    assert.ok(psBody.includes('NumberOfCores'));
    assert.ok(psBody.includes('Win32_PhysicalMemory'));
    assert.ok(psBody.includes('Get-PhysicalDisk'));
    assert.ok(psBody.includes('/api/agent/system-specs'));
    assert.ok(psBody.includes('DefaultConnectionLimit = 16'));
    assert.ok(psBody.includes('Expect100Continue = $false'));
    assert.ok(psBody.includes('$effectiveAgentToken'));

    const specsRes = await client.request('/api/agent/system-specs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branch_code: 'S107',
        system_specs: {
          computer_name: 'POS-S107-01',
          manufacturer: 'Dell Inc.',
          model: 'OptiPlex 7090',
          serial_number: 'DL-7090-XYZ',
          motherboard: 'Dell 0K240Y',
          bios_version: '1.21.0',
          operating_system: 'Microsoft Windows 11 Pro',
          os_version: '10.0.22631 (Build 22631)',
          processor: '11th Gen Intel Core i5-11500 (6 Cores / 12 Threads)',
          ram_summary: '16 GB DDR4 • 3200 MHz (2/4 Slots)',
          storage_summary: 'NVMe SSD 512 GB + HDD 1 TB',
          storage_details: ['Samsung PM9A1 (NVMe SSD, 512 GB)', 'Volume C: 310/475 GB Free'],
        },
      }),
    });
    assert.equal(specsRes.status, 200);
    const specsJson = await specsRes.json();
    assert.equal(specsJson.branch_code, 'S107');
    assert.equal(specsJson.pcs_count, 1);
    assert.equal(specsJson.profile.model, 'OptiPlex 7090');

    const assetsRes = await client.request('/api/branch-assets');
    assert.equal(assetsRes.status, 200);
    const assetsJson = await assetsRes.json();
    const s107 = assetsJson.data.assets.find((a: any) => a.branch_code === 'S107');
    assert.ok(s107);
    assert.equal(s107.pc_profiles.length, 1);
    assert.equal(s107.pc_profiles[0].ram_summary, '16 GB DDR4 • 3200 MHz (2/4 Slots)');
    assert.ok(s107.cpu_ram_spec.includes('OptiPlex 7090'));
    assert.ok(s107.computer_software.includes('Windows 11 Pro'));

    const vbsRes = await client.request(
      '/api/agent/download-windows-agent?branch_code=S107&customer_code=343&format=vbs'
    );
    assert.equal(vbsRes.status, 200);
    assert.match(
      vbsRes.headers.get('content-disposition') ?? '',
      /almujtama_silent_S107\.vbs/
    );
    const vbsBody = await vbsRes.text();
    assert.ok(vbsBody.includes('almujtama_agent_s107.ps1'));
    assert.ok(vbsBody.includes('scriptblock]::Create'));
    assert.ok(vbsBody.includes(', 0, False'));
    assert.ok(vbsBody.includes('/api/speedtest/telemetry'));

    const batRes = await client.request(
      '/api/agent/download-windows-agent?branch_code=S107&customer_code=343'
    );
    assert.equal(batRes.status, 200);
    assert.match(
      batRes.headers.get('content-disposition') ?? '',
      /run_bixolon_agent_S107\.bat/
    );
    const batBody = await batRes.text();
    assert.ok(batBody.includes('/api/agent/register'));
    assert.ok(batBody.includes('/api/speedtest/telemetry'));
  } finally {
    await client.close();
  }
});

test('cityUtils prevents Unknown (Unknown), detects name/city mismatches, and resolves natural city names', async () => {
  const {
    normalizeCityName,
    getCityMetadata,
    detectBranchMetadataIssue,
  } = await import('../../src/utils/cityUtils.js');

  assert.equal(normalizeCityName(null), 'Unknown');
  assert.equal(normalizeCityName('unknown'), 'Unknown');
  assert.equal(normalizeCityName('jazan'), 'Jazan');
  assert.equal(normalizeCityName('m'), 'M'); // short string must not falsely match Makkah

  const unknownMeta = getCityMetadata(null);
  assert.equal(unknownMeta.nameEn, 'City Not Set');
  assert.notEqual(unknownMeta.nameAr, 'Unknown');

  const pha40Issue = detectBranchMetadataIssue({
    name: 'Al Mujtama Jeddah Pharmacy 6',
    city: 'Makkah',
  });
  assert.equal(pha40Issue?.suggestedCity, 'Jeddah');

  const pha133Issue = detectBranchMetadataIssue({
    name: 'Al Mujtama Jeddah Pharmacy 7',
    city: 'Riyadh',
  });
  assert.equal(pha133Issue?.suggestedCity, 'Jeddah');

  const pha254Issue = detectBranchMetadataIssue({
    name: 'Al Mujtama Leading 254',
    city: null,
  });
  assert.equal(pha254Issue?.suggestedName, 'Al Mujtama Leading Pharmacy 254');

  const sortedNames = [
    'Al Mujtama Jeddah Pharmacy 37',
    'Al Mujtama Jeddah Pharmacy 6',
    'Al Mujtama Jeddah Pharmacy 7',
  ].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  assert.deepEqual(sortedNames, [
    'Al Mujtama Jeddah Pharmacy 6',
    'Al Mujtama Jeddah Pharmacy 7',
    'Al Mujtama Jeddah Pharmacy 37',
  ]);
});

test('UnifiedBranchSyncService.reconcileBranchMetadata repairs mismatched/missing cities and incomplete Leading names', async () => {
  const { MemoryAgentRepository } = await import('../../server/repositories/memoryAgentRepository.js');
  const { BranchNetworkStore } = await import('../../server/repositories/branchNetworkStore.js');
  const { BranchAssetStore } = await import('../../server/repositories/branchAssetStore.js');
  const { UnifiedBranchSyncService } = await import('../../server/services/unifiedBranchSync.js');
  const { createTestClient } = await import('./testHelper.js');

  const repo = new MemoryAgentRepository({ seedDefaults: false, persistToDisk: false });
  const networkStore = new BranchNetworkStore({ persistToDisk: false, seedDefaults: false });
  const assetStore = new BranchAssetStore({ persistToDisk: false });

  const customer = await repo.createCustomer({ name: 'Al-Mujtama', code: '343' });
  const b40 = await repo.createBranch({
    customer_id: customer.id,
    branch_code: 'PHA-40',
    name: 'Al Mujtama Jeddah Pharmacy 6',
    city: 'Makkah',
    country: 'SA',
    is_active: true,
  });
  const b133 = await repo.createBranch({
    customer_id: customer.id,
    branch_code: 'PHA-133',
    name: 'Al Mujtama Jeddah Pharmacy 7',
    city: 'Riyadh',
    country: 'SA',
    is_active: true,
  });
  const b254 = await repo.createBranch({
    customer_id: customer.id,
    branch_code: 'PHA-254',
    name: 'Al Mujtama Leading 254',
    city: null,
    country: 'SA',
    is_active: true,
  });
  const bCustom = await repo.createBranch({
    customer_id: customer.id,
    branch_code: 'PHA-999',
    name: 'Al Mujtama Central Flagship',
    city: 'Taif',
    country: 'SA',
    is_active: true,
  });

  await networkStore.saveBranch({
    id: 'net_pha254',
    branch_code: 'PHA-254',
    name: 'Al Mujtama Leading 254',
    city: 'Jeddah',
    district: 'Salamah',
    address: 'Jeddah',
    google_maps_url: '',
    sim_number: '0500000254',
    sim_serial: '89966',
    service_number: 'SVC-254',
    router_model: 'RUTX50',
    operator: 'STC',
    vendor: 'STC',
    status: 'active',
  });

  const sync = new UnifiedBranchSyncService(repo, networkStore, assetStore);
  const summary = await sync.reconcileBranchMetadata();

  assert.equal(summary.scanned, 4);
  assert.equal(summary.updatedBranches, 3);

  const fixed40 = await repo.findBranchById(b40.id);
  const fixed133 = await repo.findBranchById(b133.id);
  const fixed254 = await repo.findBranchById(b254.id);
  const untouchedCustom = await repo.findBranchById(bCustom.id);

  assert.equal(fixed40?.city, 'Jeddah');
  assert.equal(fixed133?.city, 'Jeddah');
  assert.equal(fixed254?.name, 'Al Mujtama Leading Pharmacy 254');
  assert.equal(fixed254?.city, 'Jeddah');
  assert.equal(untouchedCustom?.city, 'Taif');
  assert.equal(untouchedCustom?.name, 'Al Mujtama Central Flagship');

  const assetsSnapshot = await assetStore.getSnapshot();
  const asset254 = assetsSnapshot.assets.find((a) => a.branch_code === 'PHA-254');
  assert.equal(asset254?.branch_name, 'Al Mujtama Leading Pharmacy 254');
  assert.equal(asset254?.city, 'Jeddah');

  // Verify idempotency + admin HTTP endpoint
  const client = await createTestClient(
    { nodeEnv: 'test', maxRequestBodySize: '1mb' },
    { agentRepository: repo, branchNetworkStore: networkStore, branchAssetStore: assetStore }
  );
  try {
    const res = await client.request('/api/admin/branches/reconcile', { method: 'POST' });
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.data.updatedBranches, 0);
  } finally {
    await client.close();
  }
});

test('admin-authenticated unified agent download embeds agentAuthToken and resolves KAEC/Al-Kharj/Sabbar cities', async () => {
  const { createTestClient } = await import('./testHelper.js');
  const { getCityMetadata, normalizeCityName } = await import('../../src/utils/cityUtils.js');

  assert.equal(normalizeCityName('Kaec'), 'KAEC');
  assert.equal(getCityMetadata('Kaec').nameAr, 'مدينة الملك عبدالله الاقتصادية');
  assert.equal(normalizeCityName('Al Kharj'), 'Al-Kharj');
  assert.equal(getCityMetadata('Al Kharj').nameAr, 'الخرج');
  assert.equal(normalizeCityName('Sabbar'), 'Sabbar');
  assert.equal(getCityMetadata('Sabbar').nameAr, 'صعبر');

  const client = await createTestClient({
    nodeEnv: 'test',
    adminAuthToken: 'ops-admin-token',
    agentAuthToken: 'branch-agent-secret-token',
  });
  try {
    const unauth = await client.request('/api/agent/download-windows-agent?branch_code=PHA-01&format=ps1');
    assert.equal(unauth.status, 401);

    const authed = await client.request('/api/agent/download-windows-agent?branch_code=PHA-01&format=ps1', {
      headers: { Authorization: 'Bearer ops-admin-token' },
    });
    assert.equal(authed.status, 200);
    const body = await authed.text();
    assert.ok(body.includes('$embeddedAgentToken = "branch-agent-secret-token"'));

    const proxied = await client.request(
      '/api/agent/download-windows-agent?branch_code=PHA-96&format=ps1&base_url=https%3A%2F%2Fops.almujtama.sa',
      {
        headers: {
          Authorization: 'Bearer ops-admin-token',
          Host: 'localhost:3000',
        },
      }
    );
    assert.equal(proxied.status, 200);
    const proxiedBody = await proxied.text();
    assert.ok(proxiedBody.includes('$controlPlaneUrl = "https://ops.almujtama.sa"'));
    assert.ok(!proxiedBody.includes('https://localhost:3000'));
    assert.ok(proxiedBody.includes('scriptblock]::Create'));
  } finally {
    await client.close();
  }

  const { loadServerConfig } = await import('../../server/config/index.js');
  const renderCfg = loadServerConfig({
    NODE_ENV: 'production',
    RENDER_EXTERNAL_URL: 'https://almujtama-noc.onrender.com/dashboard',
  });
  assert.ok(renderCfg.corsAllowedOrigins.includes('https://almujtama-noc.onrender.com'));
});
