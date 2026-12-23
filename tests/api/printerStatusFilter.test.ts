import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BranchMonitoringItem,
  PrinterMonitoringItem,
  getPrinterHealthGroup,
  groupPrintersByBranch,
  matchesPrinterStatusFilter,
} from '../../src/types/monitoring.js';

test('getPrinterHealthGroup maps all hardware statuses into online, offline, and warning groups', () => {
  assert.equal(getPrinterHealthGroup('connected'), 'online');
  assert.equal(getPrinterHealthGroup('CONNECTED'), 'online');
  assert.equal(getPrinterHealthGroup('printing'), 'online');
  assert.equal(getPrinterHealthGroup('PRINTING'), 'online');
  assert.equal(getPrinterHealthGroup('busy'), 'online');
  assert.equal(getPrinterHealthGroup('BUSY'), 'online');

  assert.equal(getPrinterHealthGroup('disconnected'), 'offline');
  assert.equal(getPrinterHealthGroup('DISCONNECTED'), 'offline');
  assert.equal(getPrinterHealthGroup(null), 'offline');
  assert.equal(getPrinterHealthGroup(undefined), 'offline');

  assert.equal(getPrinterHealthGroup('paper_jam'), 'warning');
  assert.equal(getPrinterHealthGroup('PAPER_JAM'), 'warning');
  assert.equal(getPrinterHealthGroup('paper_out'), 'warning');
  assert.equal(getPrinterHealthGroup('door_open'), 'warning');
  assert.equal(getPrinterHealthGroup('toner_low'), 'warning');
  assert.equal(getPrinterHealthGroup('paused'), 'warning');
});

test('matchesPrinterStatusFilter supports all, online/offline/warning groups, and specific hardware statuses', () => {
  const sampleStatuses = [
    'connected',
    'printing',
    'busy',
    'disconnected',
    'paper_jam',
    'paper_out',
    'door_open',
    'toner_low',
    'paused',
  ];

  // 'all' includes every status
  assert.equal(
    sampleStatuses.filter((s) => matchesPrinterStatusFilter(s, 'all')).length,
    sampleStatuses.length
  );

  // 'online' group matches connected, printing, busy
  assert.deepEqual(
    sampleStatuses.filter((s) => matchesPrinterStatusFilter(s, 'online')),
    ['connected', 'printing', 'busy']
  );

  // 'offline' group matches disconnected
  assert.deepEqual(
    sampleStatuses.filter((s) => matchesPrinterStatusFilter(s, 'offline')),
    ['disconnected']
  );

  // 'warning' group matches problem/paused states
  assert.deepEqual(
    sampleStatuses.filter((s) => matchesPrinterStatusFilter(s, 'warning')),
    ['paper_jam', 'paper_out', 'door_open', 'toner_low', 'paused']
  );

  // Specific hardware status filtering still works cleanly (case-insensitive)
  assert.equal(matchesPrinterStatusFilter('PAPER_JAM', 'paper_jam'), true);
  assert.equal(matchesPrinterStatusFilter('toner_low', 'paper_jam'), false);
  assert.equal(matchesPrinterStatusFilter('CONNECTED', 'connected'), true);
});

test('groupPrintersByBranch merges interleaved printers into naturally sorted branch panels with accurate health counts', () => {
  const branches: BranchMonitoringItem[] = [
    {
      id: 'b102',
      customer_id: 'c1',
      branch_code: 'PHA-102',
      name: 'Al Mujtama Leading Pharmacy 102',
      city: 'Makkah',
      is_active: true,
      agent_status: 'online',
      total_printers: 2,
      connected_printers: 1,
      disconnected_printers: 1,
      problem_printers: 0,
    },
    {
      id: 'b70',
      customer_id: 'c1',
      branch_code: 'PHA-70',
      name: 'Al Mujtama Leading Pharmacy 70',
      city: 'Makkah',
      is_active: true,
      agent_status: 'online',
      total_printers: 3,
      connected_printers: 2,
      disconnected_printers: 0,
      problem_printers: 1,
    },
  ];

  const makePrinter = (
    id: string,
    branch_id: string,
    branch_code: string,
    branch_name: string,
    printer_name: string,
    status: string
  ): PrinterMonitoringItem => ({
    id,
    branch_id,
    branch_name,
    branch_code,
    monitoring_agent_id: null,
    agent_hostname: null,
    printer_name,
    printer_type: 'thermal_receipt',
    manufacturer: 'BIXOLON',
    model: 'SRP-E300',
    device_identifier: null,
    is_active: true,
    status,
    last_update: null,
    created_at: '',
    updated_at: '',
  });

  // Intentionally interleaved just like the user's screenshot
  const printers: PrinterMonitoringItem[] = [
    makePrinter('p1', 'b102', 'PHA-102', 'Al Mujtama Leading Pharmacy 102', 'BIXOLON SRP-350III', 'connected'),
    makePrinter('p2', 'b70', 'PHA-70', 'Al Mujtama Leading Pharmacy 70', 'ZDesigner GK420t', 'paper_out'),
    makePrinter('p3', 'b70', 'PHA-70', 'Al Mujtama Leading Pharmacy 70', 'BIXOLON SRP-E300', 'connected'),
    makePrinter('p4', 'b70', 'PHA-70', 'Al Mujtama Leading Pharmacy 70', 'HP LaserJet Pro MFP', 'connected'),
    makePrinter('p5', 'b102', 'PHA-102', 'Al Mujtama Leading Pharmacy 102', 'ZDesigner GK420t (Copy 2)', 'disconnected'),
  ];

  const groups = groupPrintersByBranch(printers, branches);
  assert.equal(groups.length, 2);

  // Natural numeric sort: PHA-70 comes before PHA-102
  assert.equal(groups[0].branchCode, 'PHA-70');
  assert.equal(groups[0].printers.length, 3);
  assert.equal(groups[0].onlineCount, 2);
  assert.equal(groups[0].warningCount, 1);
  assert.equal(groups[0].offlineCount, 0);

  assert.equal(groups[1].branchCode, 'PHA-102');
  assert.equal(groups[1].printers.length, 2);
  assert.equal(groups[1].onlineCount, 1);
  assert.equal(groups[1].warningCount, 0);
  assert.equal(groups[1].offlineCount, 1);
});
