import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractNumericBranchKey,
  matchBranchNetworkRecord,
} from '../../src/utils/branchMatching.js';
import {
  INITIAL_BRANCH_NETWORK_DATA,
  normalizeBranchNetworkSeedRecords,
} from '../../src/data/branchNetworkSeed.js';
import { BranchNetworkRecord } from '../../src/types/branchNetwork.js';

const SAMPLE_RECORDS: BranchNetworkRecord[] = [
  {
    id: 's0100',
    branch_code: 'S0100',
    name: 'حي الجال (البيعه) - الشارع العام',
    city: 'Taif',
    district: 'ذبيعة 1',
    address: 'حي الجال (البيعه) - الشارع العام',
    google_maps_url: 'https://maps.app.goo.gl/fSuW',
    sim_number: '0592897842',
    sim_serial: '899660-342224-2516063',
    service_number: '—',
    router_model: 'ZTE',
    operator: 'Mobily',
    vendor: 'Mobily',
    status: 'active',
    ping_ms: 17.9,
    custom_fields: {},
  },
  {
    id: 's0101',
    branch_code: 'S0101',
    name: 'حي القيم - طريق سليمان الراجحي (الحلقة الغربية)',
    city: 'Taif',
    district: 'الحلقة 4',
    address: 'حي القيم - طريق سليمان الراجحي (الحلقة الغربية)',
    google_maps_url: 'https://maps.app.goo.gl/ISnvT',
    sim_number: '0581739187',
    sim_serial: '899660-161003-741661',
    service_number: '831040812040',
    router_model: 'ZTE',
    operator: 'STC',
    vendor: 'STC',
    status: 'active',
    ping_ms: 16.8,
    custom_fields: {},
  },
  {
    id: 's0047b',
    branch_code: 'S0047B',
    name: 'حي النهضة - شارع حراء',
    city: 'Jeddah',
    district: 'النهضة',
    address: 'حي النهضة - شارع حراء',
    google_maps_url: '',
    sim_number: '0551112233',
    sim_serial: '899660-111',
    service_number: '123456',
    router_model: 'RUTX50',
    operator: 'GLOBAL IT',
    vendor: 'Global IT',
    status: 'active',
    custom_fields: {},
  },
  {
    id: 'pha205',
    branch_code: 'PHA-205',
    name: 'Al Mujtama Leading Pharmacy - 205',
    city: 'Makkah',
    district: 'Aziziyah',
    address: 'Makkah',
    google_maps_url: '',
    sim_number: '0559998877',
    sim_serial: '899660-205',
    service_number: '555205',
    router_model: 'FIBER',
    operator: 'FIBER',
    vendor: 'STC',
    status: 'active',
    custom_fields: {
      linked_branch_code: 'PHA-999',
    },
  },
];

test('extractNumericBranchKey extracts normalized branch numbers with optional letter suffix', () => {
  assert.equal(extractNumericBranchKey('PHA-101'), '101');
  assert.equal(extractNumericBranchKey('S0101'), '101');
  assert.equal(extractNumericBranchKey('S0047B'), '47B');
  assert.equal(extractNumericBranchKey('PHA-047b'), '47B');
  assert.equal(extractNumericBranchKey('01'), '1');
});

test('matchBranchNetworkRecord bridges PHA-101 to S0101 and PHA-100 to S0100', () => {
  const m101 = matchBranchNetworkRecord(
    { branch_code: 'PHA-101', name: 'Al Mujtama Leading Pharmacy 101', city: 'Taif' },
    SAMPLE_RECORDS,
    {}
  );
  assert.equal(m101.record?.id, 's0101');
  assert.equal(m101.reason, 'numeric_code');

  const m47b = matchBranchNetworkRecord(
    { branch_code: 'PHA-047B', name: 'Al Mujtama 47B', city: 'Jeddah' },
    SAMPLE_RECORDS,
    {}
  );
  assert.equal(m47b.record?.id, 's0047b');
  assert.equal(m47b.reason, 'numeric_code');
});

test('matchBranchNetworkRecord respects exact, punctuation-normalized, server-linked, and manual overrides', () => {
  const exact = matchBranchNetworkRecord(
    { branch_code: 'PHA-205', name: 'Other', city: 'Makkah' },
    SAMPLE_RECORDS,
    {}
  );
  assert.equal(exact.record?.id, 'pha205');
  assert.equal(exact.reason, 'exact_code');

  const serverLinked = matchBranchNetworkRecord(
    { branch_code: 'PHA-999', name: 'Custom Site', city: 'Riyadh' },
    SAMPLE_RECORDS,
    {}
  );
  assert.equal(serverLinked.record?.id, 'pha205');
  assert.equal(serverLinked.reason, 'manual');

  const unlinked = matchBranchNetworkRecord(
    { branch_code: 'PHA-101', name: 'Al Mujtama 101', city: 'Taif' },
    SAMPLE_RECORDS,
    { 'PHA-101': '__UNLINKED__' }
  );
  assert.equal(unlinked.record, null);
});

test('INITIAL_BRANCH_NETWORK_DATA and normalizeBranchNetworkSeedRecords enforce unified PHA-xxx format', () => {
  assert.ok(INITIAL_BRANCH_NETWORK_DATA.length >= 40);
  for (const rec of INITIAL_BRANCH_NETWORK_DATA) {
    assert.match(rec.branch_code, /^PHA-\d+[A-Z]?$/);
    assert.ok(rec.name.startsWith('Al Mujtama'));
  }

  const upgraded = normalizeBranchNetworkSeedRecords([
    { ...SAMPLE_RECORDS[1], sim_number: '0599999999' },
    { ...SAMPLE_RECORDS[0], id: 's0001', branch_code: 'S0001111111111' },
  ]);
  assert.equal(upgraded[0].branch_code, 'PHA-101');
  assert.equal(upgraded[0].name, 'Al Mujtama Leading Pharmacy 101');
  assert.equal(upgraded[0].sim_number, '0599999999');
  assert.equal(upgraded[1].branch_code, 'PHA-01');
  assert.equal(upgraded[1].name, 'Al Mujtama Pharmacy');

  const ph107Match = matchBranchNetworkRecord(
    { branch_code: 'PH-107', name: 'Pharmacy 107', city: 'Jeddah' },
    INITIAL_BRANCH_NETWORK_DATA,
    {}
  );
  assert.equal(ph107Match.record?.branch_code, 'PHA-107');
});
