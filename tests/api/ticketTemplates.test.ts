import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SUPPORT_TICKET_ISSUES,
  buildCompactSupportTicket,
} from '../../src/utils/ticketTemplates.js';
import { DEFAULT_CUSTOM_COLUMNS } from '../../src/data/branchNetworkSeed.js';
import { BranchNetworkRecord, CustomColumnDefinition } from '../../src/types/branchNetwork.js';

const SAMPLE_BRANCH: BranchNetworkRecord = {
  id: 'pha107',
  branch_code: 'PHA-107',
  name: 'Al Mujtama Leading Pharmacy 107',
  city: 'Jeddah',
  district: 'Al Salama',
  address: 'Quraish Street, Al Salama',
  google_maps_url: 'https://maps.app.goo.gl/test107',
  sim_number: '0592897842',
  sim_serial: '899660-342224-2516063',
  service_number: '831040812040',
  router_model: 'ZTE',
  operator: 'FIBER',
  vendor: 'STC',
  status: 'active',
  ping_ms: 19,
  custom_fields: {
    col_router_ip: '192.168.107.1',
  },
};

test('buildCompactSupportTicket renders all Branch Network columns in exact table order for all issue types', () => {
  for (const issueDef of SUPPORT_TICKET_ISSUES) {
    const bundle = buildCompactSupportTicket(
      SAMPLE_BRANCH,
      issueDef.id,
      'Router power cycled twice',
      DEFAULT_CUSTOM_COLUMNS
    );

    const arLines = bundle.arabicText.split('\n');
    const enLines = bundle.englishText.split('\n');

    assert.equal(arLines[0], `بلاغ دعم فني — ${issueDef.ar}`);
    assert.equal(enLines[0], `Support Ticket — ${issueDef.en}`);

    // Must match the 12 data columns of DEFAULT_CUSTOM_COLUMNS (excluding 'actions') + header + note = 14 lines
    assert.equal(arLines.length, 14);
    assert.equal(enLines.length, 14);

    assert.ok(enLines[1].includes('Code: PHA-107 (Al Mujtama Leading Pharmacy 107)'));
    assert.ok(enLines[2].includes('City: Jeddah'));
    assert.ok(enLines[3].includes('District: Al Salama'));
    assert.ok(enLines[4].includes('Address: Quraish Street, Al Salama'));
    assert.ok(enLines[5].includes('SIM No: 0592897842'));
    assert.ok(enLines[6].includes('Operator: FIBER'));
    assert.ok(enLines[7].includes('SIM ICCID: 899660-342224-2516063'));
    assert.ok(enLines[8].includes('Service No: 831040812040'));
    assert.ok(enLines[9].includes('Router: ZTE'));
    assert.ok(enLines[10].includes('Vendor: STC'));
    assert.ok(enLines[11].includes('Status: Active (19ms)'));
    assert.ok(enLines[12].includes('Maps: https://maps.app.goo.gl/test107'));
    assert.equal(enLines[13], 'Note: Router power cycled twice');

    assert.ok(arLines[1].includes('كود الفرع: PHA-107 (Al Mujtama Leading Pharmacy 107)'));
    assert.ok(arLines[2].includes('المدينة: Jeddah'));
    assert.ok(arLines[3].includes('المنطقة: Al Salama'));
    assert.ok(arLines[4].includes('العنوان: Quraish Street, Al Salama'));
    assert.ok(arLines[5].includes('رقم الهاتف/العقد (SIM): 0592897842'));
    assert.ok(arLines[6].includes('المشغل: FIBER'));
    assert.ok(arLines[7].includes('الرقم التسلسلي (SIM ICCID): 899660-342224-2516063'));
    assert.ok(arLines[8].includes('رقم الخدمة: 831040812040'));
    assert.ok(arLines[9].includes('موديل الراوتر: ZTE'));
    assert.ok(arLines[10].includes('المورد: STC'));
    assert.ok(arLines[11].includes('الحالة: نشط (Active) (19ms)'));
    assert.ok(arLines[12].includes('موقع الفرع (Maps): https://maps.app.goo.gl/test107'));
    assert.equal(arLines[13], 'ملاحظة: Router power cycled twice');

    // No verbose boilerplate
    assert.ok(!bundle.arabicText.includes('السلام عليكم'));
    assert.ok(!bundle.englishText.includes('Dear Support Team'));
    assert.ok(!bundle.arabicText.includes('━━━━'));
  }
});

test('buildCompactSupportTicket respects hidden columns and dynamically includes visible custom columns', () => {
  const customColumns: CustomColumnDefinition[] = [
    ...DEFAULT_CUSTOM_COLUMNS.map((c) =>
      c.id === 'district' ? { ...c, visible: false } : c
    ),
    {
      id: 'col_router_ip',
      label: 'Router IP',
      type: 'text',
      visible: true,
      isCustom: true,
    },
  ];

  const bundle = buildCompactSupportTicket(
    SAMPLE_BRANCH,
    'sim_inactive',
    undefined,
    customColumns
  );

  assert.ok(!bundle.englishText.includes('District:'));
  assert.ok(!bundle.arabicText.includes('المنطقة:'));
  assert.ok(bundle.englishText.includes('Router IP: 192.168.107.1'));
  assert.ok(bundle.arabicText.includes('Router IP: 192.168.107.1'));
  assert.ok(!bundle.englishText.includes('Note:'));
  assert.ok(!bundle.arabicText.includes('ملاحظة:'));
});
