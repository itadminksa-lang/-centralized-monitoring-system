import { BranchNetworkRecord, CustomColumnDefinition } from '../types/branchNetwork.js';

function escapeHtmlCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function escapeNetworkCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (safe.includes(',') || safe.includes('"') || safe.includes('\n') || safe.includes('\r')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function parseCsvRowFields(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function buildNetworkFleetExcelHtml(
  branches: BranchNetworkRecord[],
  customColumns: CustomColumnDefinition[]
): string {
  const exportCols = customColumns.filter((c) => c.visible && c.id !== 'actions');

  const headerHtml = exportCols
    .map((col) => {
      const bgColor = col.isCustom ? '#312e81' : '#0f172a';
      const label = col.isCustom ? `[CUSTOM] ${col.label}` : col.label;
      return `<th style="background-color:${bgColor};color:#ffffff;font-weight:bold;padding:10px 14px;border:1px solid #cbd5e1;font-size:12px;text-align:left;white-space:nowrap;">${escapeHtmlCell(label)}</th>`;
    })
    .join('');

  const rowsHtml = branches
    .map((b, idx) => {
      const bgColor = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
      const cells = exportCols
        .map((col) => {
          let val: any = '';
          if (col.id === 'branch_code') val = b.branch_code;
          else if (col.id === 'city') val = b.city;
          else if (col.id === 'district') val = b.district;
          else if (col.id === 'address') val = b.address;
          else if (col.id === 'sim_number') val = b.sim_number;
          else if (col.id === 'operator') val = b.operator;
          else if (col.id === 'sim_serial') val = b.sim_serial;
          else if (col.id === 'service_number') val = b.service_number;
          else if (col.id === 'router_model') val = b.router_model;
          else if (col.id === 'vendor') val = b.vendor;
          else if (col.id === 'status') val = b.status?.toUpperCase();
          else if (col.id === 'google_maps') val = b.google_maps_url;
          else {
            val = b.custom_fields?.[col.id] ?? (b as any)[col.id] ?? '';
          }

          const isStatus = col.id === 'status';
          const statusColor = isStatus
            ? String(val).toLowerCase().includes('active')
              ? 'color:#15803d;font-weight:bold;'
              : 'color:#b91c1c;font-weight:bold;'
            : '';

          const customColBg = col.isCustom ? 'background-color:#f5f3ff;' : '';

          return `<td style="padding:8px 12px;border:1px solid #e2e8f0;font-size:11px;${statusColor}${customColBg}">${escapeHtmlCell(
            val || '—'
          )}</td>`;
        })
        .join('');

      return `<tr style="background-color:${bgColor};">${cells}</tr>`;
    })
    .join('');

  return `
    <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <meta http-equiv="Content-Type" content="text/html; charset=UTF-8">
        <!--[if gte mso 9]>
        <xml>
          <x:ExcelWorkbook>
            <x:ExcelWorksheets>
              <x:ExcelWorksheet>
                <x:Name>Branch Network Fleet</x:Name>
                <x:WorksheetOptions>
                  <x:DisplayGridlines/>
                </x:WorksheetOptions>
              </x:ExcelWorksheet>
            </x:ExcelWorksheets>
          </x:ExcelWorkbook>
        </xml>
        <![endif]-->
      </head>
      <body style="font-family:Segoe UI,Tahoma,Geneva,Verdana,sans-serif;">
        <h2 style="color:#0f172a;margin-bottom:4px;">KSA Branch Network &amp; SIM Fleet Inventory (قائمة شبكات الفروع والشرائح)</h2>
        <p style="color:#64748b;font-size:11px;margin-top:0;">Exported: ${escapeHtmlCell(new Date().toLocaleString())} • Branches: ${branches.length} • Columns: ${exportCols.length} (including custom fields)</p>
        <table border="1" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-family:Segoe UI,Tahoma,Geneva,Verdana,sans-serif;">
          <thead>
            <tr>${headerHtml}</tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </body>
    </html>
  `;
}

export function buildNetworkFleetCsvContent(
  branches: BranchNetworkRecord[],
  customColumns: CustomColumnDefinition[]
): string {
  const visibleCols = customColumns.filter((c) => c.visible && c.id !== 'actions');
  const headers = visibleCols.map((c) => escapeNetworkCsvCell(c.label)).join(',');

  const rows = branches.map((b) => {
    return visibleCols
      .map((col) => {
        let val: any = '';
        if (col.id === 'branch_code') val = b.branch_code;
        else if (col.id === 'city') val = b.city;
        else if (col.id === 'district') val = b.district;
        else if (col.id === 'address') val = b.address;
        else if (col.id === 'sim_number') val = b.sim_number;
        else if (col.id === 'operator') val = b.operator;
        else if (col.id === 'sim_serial') val = b.sim_serial;
        else if (col.id === 'service_number') val = b.service_number;
        else if (col.id === 'router_model') val = b.router_model;
        else if (col.id === 'vendor') val = b.vendor;
        else if (col.id === 'status') val = b.status;
        else if (col.id === 'google_maps') val = b.google_maps_url;
        else {
          val = b.custom_fields?.[col.id] ?? (b as any)[col.id] ?? '';
        }
        return escapeNetworkCsvCell(val ?? '');
      })
      .join(',');
  });

  return '\uFEFF' + [headers, ...rows].join('\r\n');
}

export function parseNetworkFleetCsv(
  rawCsv: string,
  customColumns: CustomColumnDefinition[]
): { branches: BranchNetworkRecord[]; error?: string } {
  const cleaned = rawCsv.replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    return {
      branches: [],
      error: 'Please paste CSV content or upload a file / يرجى إدخال ملف أو نص CSV',
    };
  }

  const lines = cleaned.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length < 2) {
    return {
      branches: [],
      error:
        'CSV must contain at least a header row and one branch row / يجب أن يحتوي الملف على سطر العناوين وسطر بيانات واحد على الأقل',
    };
  }

  const headers = parseCsvRowFields(lines[0]).map((h) => h.toLowerCase());

  const findColIdx = (keywords: string[]): number => {
    return headers.findIndex((h) => keywords.some((k) => h.includes(k)));
  };

  const codeIdx = findColIdx(['code', 'branch_code', 'كود', 'فرع']);
  const cityIdx = findColIdx(['city', 'مدينة', 'المدينة']);
  const districtIdx = findColIdx(['district', 'منطقة', 'المنطقة', 'حي']);
  const addressIdx = findColIdx(['address', 'عنوان', 'العنوان']);
  const simIdx = findColIdx(['sim', 'phone', 'هاتف', 'شريحة', 'عقد']);
  const operatorIdx = findColIdx(['operator', 'مشغل', 'المشغل']);
  const serialIdx = findColIdx(['serial', 'iccid', 'تسلسلي']);
  const serviceIdx = findColIdx(['service', 'خدمة']);
  const routerIdx = findColIdx(['router', 'راوتر', 'موديل']);
  const vendorIdx = findColIdx(['vendor', 'مورد', 'المورد']);
  const statusIdx = findColIdx(['status', 'حالة', 'الحالة']);
  const mapsIdx = findColIdx(['map', 'gps', 'خريطة', 'موقع']);

  const customColIndices: Array<{ id: string; colIdx: number }> = [];
  customColumns
    .filter((c) => c.isCustom)
    .forEach((c) => {
      const sanitizedLabel = c.label.toLowerCase().replace(/\[custom\]/g, '').trim();
      const idx = headers.findIndex(
        (h) => (sanitizedLabel && h.includes(sanitizedLabel)) || h.includes(c.id.toLowerCase())
      );
      if (idx !== -1) {
        customColIndices.push({ id: c.id, colIdx: idx });
      }
    });

  const parsedBranches: BranchNetworkRecord[] = [];
  const baseTs = Date.now();

  for (let i = 1; i < lines.length; i++) {
    const tokens = parseCsvRowFields(lines[i]);

    if (tokens.length >= 2) {
      const getVal = (idx: number, fallbackIdx: number): string => {
        if (idx !== -1 && tokens[idx] !== undefined) return tokens[idx];
        if (tokens[fallbackIdx] !== undefined) return tokens[fallbackIdx];
        return '';
      };

      const rawCode = getVal(codeIdx, 0) || `S${String(1000 + i).slice(1)}`;
      const code = rawCode.toUpperCase().replace(/\s+/g, '');
      const city = getVal(cityIdx, 1) || 'Jeddah';
      const district = getVal(districtIdx, 2);
      const address = getVal(addressIdx, 3) || district || `Branch ${code}`;
      const sim = getVal(simIdx, 4);
      const rawOperator = getVal(operatorIdx, 5) || 'Mobily';
      const serial = getVal(serialIdx, 6);
      const service = getVal(serviceIdx, 7);
      const router = getVal(routerIdx, 8) || 'ZTE';
      const vendor = getVal(vendorIdx, 9) || 'STC';
      const rawStatus = getVal(statusIdx, 10).toLowerCase();
      const isClosed = rawStatus.includes('close') || rawStatus.includes('مغلق');
      const maps = getVal(mapsIdx, 11);

      const customFields: Record<string, string> = {};
      customColIndices.forEach(({ id, colIdx }) => {
        if (tokens[colIdx] !== undefined) {
          customFields[id] = tokens[colIdx];
        }
      });

      parsedBranches.push({
        id: `imported_${baseTs}_${i}`,
        branch_code: code,
        city,
        district,
        name: address,
        address,
        sim_number: sim,
        operator: (rawOperator.toUpperCase().includes('FIBER')
          ? 'FIBER'
          : rawOperator.toUpperCase().includes('STC')
          ? 'STC'
          : 'Mobily') as any,
        sim_serial: serial,
        service_number: service,
        router_model: (router.toUpperCase().includes('RUT')
          ? 'RUTX50'
          : router.toUpperCase().includes('FIBER')
          ? 'FIBER'
          : 'ZTE') as any,
        vendor: (vendor.toUpperCase().includes('MOBILY')
          ? 'Mobily'
          : vendor.toUpperCase().includes('GLOBAL')
          ? 'Global IT'
          : 'STC') as any,
        status: isClosed ? 'closed' : 'active',
        google_maps_url: maps,
        custom_fields: customFields,
      });
    }
  }

  if (parsedBranches.length === 0) {
    return {
      branches: [],
      error: 'No valid rows found in CSV / لم يتم العثور على أسطر صالحة',
    };
  }

  return { branches: parsedBranches };
}
