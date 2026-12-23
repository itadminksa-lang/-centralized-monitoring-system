import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CartonLabelData,
  encodeCode128B,
  formatPieceCount,
  formatTotalsSummary,
  generateCartonCode,
  generateCode128BSvg,
  generateZebraCartonPrintHtml,
  generateZebraCartonZpl,
  normalizeDestinationHeader,
} from '../../src/utils/zebraCartonLabel.js';

test('encodeCode128B generates valid ISO-15417 module width structure with quiet zones and Stop bar', () => {
  const code = 'CTN-WH-261104-04';
  const quiet = 10;
  const encoded = encodeCode128B(code, quiet);

  assert.equal(encoded.normalizedText, code);
  // 10*2 quiet + 11*(1 StartB + 16 data + 1 checksum) + 13 Stop = 20 + 198 + 13 = 231 modules
  assert.equal(encoded.totalModules, 231);
  // First bar starts immediately after left quiet zone with Start B leading bar width = 2
  assert.deepEqual(encoded.bars[0], { x: 10, width: 2 });
  // Stop pattern ends with 2-module bar immediately before right quiet zone
  const lastBar = encoded.bars[encoded.bars.length - 1];
  assert.equal(lastBar.x + lastBar.width, encoded.totalModules - quiet);
  assert.equal(lastBar.width, 2);

  const svg = generateCode128BSvg(code);
  assert.ok(svg.includes('<svg'));
  assert.ok(svg.includes('viewBox="0 0 231 56"'));
});

test('formatting helpers match Zebra warehouse label conventions (1 PC vs N PCS, totals, carton codes)', () => {
  assert.equal(formatPieceCount(1), '1 PC');
  assert.equal(formatPieceCount(4), '4 PCS');
  assert.equal(formatPieceCount(30), '30 PCS');

  assert.equal(normalizeDestinationHeader('IT WAREHOUSE'), 'TO: IT WAREHOUSE');
  assert.equal(normalizeDestinationHeader('TO: PHA-107 JEDDAH'), 'TO: PHA-107 JEDDAH');

  const date = new Date(2026, 10, 4); // Nov 4, 2026
  assert.equal(generateCartonCode(4, date), 'CTN-WH-261104-04');

  const totals = formatTotalsSummary({
    contents: [
      { id: '1', name: 'Bixolon SRP-350V Receipt Printer', qty: 1 },
      { id: '2', name: 'Zebra ZD-230 Label Printer', qty: 2 },
    ],
    approxWeightKg: '5.1',
  });
  assert.equal(totals, 'TOTAL 3 PCS  |  ~5.1 KG');
});

test('generateZebraCartonPrintHtml renders multi-carton 4x2 labels and escapes HTML injection safely', () => {
  const labels: CartonLabelData[] = [
    {
      id: 'c1',
      destination: 'IT WAREHOUSE',
      cartonNumber: 1,
      totalCartons: 2,
      cartonCode: 'CTN-WH-261104-01',
      contents: [{ id: 'i1', name: 'Generic Cash Drawer <script>alert(1)</script>', qty: 4 }],
      approxWeightKg: '12.8',
      noteOrBin: 'Note: WORKING STOCK - READY FOR ISSUE',
      preparedBy: 'MUJTAMA IT',
    },
    {
      id: 'c2',
      destination: 'PHA-107 JEDDAH',
      cartonNumber: 2,
      totalCartons: 2,
      cartonCode: 'CTN-WH-261104-02',
      contents: [
        { id: 'i2', name: 'Bixolon SRP-350V Receipt Printer', qty: 1 },
        { id: 'i3', name: 'Zebra ZD-230 Label Printer', qty: 2 },
      ],
      approxWeightKg: '8',
      noteOrBin: 'Bin: Rack A - Shelf 1',
      preparedBy: 'MUJTAMA IT',
    },
  ];

  const html = generateZebraCartonPrintHtml(labels);
  assert.ok(html.includes('size: 100mm 50mm;'));
  assert.ok(html.includes('width: 100mm;'));
  assert.ok(html.includes('height: 50mm;'));
  assert.ok(html.includes('CARTON 1 / 2'));
  assert.ok(html.includes('CARTON 2 / 2'));
  assert.ok(html.includes('TO: IT WAREHOUSE'));
  assert.ok(html.includes('TO: PHA-107 JEDDAH'));
  assert.ok(html.includes('SCAN TO RECEIVE AT DESTINATION'));
  assert.ok(html.includes('TOTAL 4 PCS  |  ~12.8 KG'));
  assert.ok(html.includes('PREPARED BY: MUJTAMA IT'));
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
});

test('generateZebraCartonZpl outputs valid 203-DPI ^XA...^XZ batch and neutralizes ^/~ injection', () => {
  const labels: CartonLabelData[] = [
    {
      id: 'c1',
      destination: 'IT WAREHOUSE^FO',
      cartonNumber: 4,
      totalCartons: 6,
      cartonCode: 'CTN-WH-261104-04',
      contents: [{ id: 'i1', name: 'Zebra ZD-230~XS', qty: 2 }],
      approxWeightKg: '5.1',
      noteOrBin: 'Note: WORKING STOCK - READY FOR ISSUE',
      preparedBy: 'MUJTAMA IT',
    },
  ];

  const zpl = generateZebraCartonZpl(labels);
  assert.ok(zpl.startsWith('^XA'));
  assert.ok(zpl.endsWith('^XZ'));
  assert.ok(zpl.includes('^PW800'));
  assert.ok(zpl.includes('^LL400'));
  assert.ok(zpl.includes('^GB800,62,62'));
  assert.ok(zpl.includes('^BCN,94,N,N,N,A^FDCTN-WH-261104-04^FS'));
  assert.ok(zpl.includes('CARTON 4 / 6'));
  assert.ok(zpl.includes('^FH\\^FDTOTAL 2 PCS  |  \\7E5.1 KG^FS'));
  assert.ok(zpl.includes('PREPARED BY: MUJTAMA IT'));
  assert.ok(!zpl.includes('IT WAREHOUSE^FO'));
  assert.ok(!zpl.includes('Zebra ZD-230~XS'));
});
