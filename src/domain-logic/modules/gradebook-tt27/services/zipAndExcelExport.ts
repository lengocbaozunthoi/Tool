import {
  GradebookClassRow,
  GradebookDatabaseState,
  GradebookStudentRow,
  GradeColumnRow,
  GradeEntryRow,
  SemesterCode,
  StudentGender,
  Tt27ReportCardRow,
} from '../state/types';

/* ============================================================================
 * BỘ TẠO TỆP ZIP THUẦN TYPESCRIPT (PKZIP STORE MODE - KHÔNG CẦN THƯ VIỆN NGOÀI)
 * Hỗ trợ đầy đủ tên tệp UTF-8 (bit 11 = 0x0800) và CRC-32 chuẩn IEEE 802.3.
 * ========================================================================== */

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export interface ZipEntryInput {
  name: string;
  content: string | Uint8Array;
}

export function createZipBlob(entries: ZipEntryInput[], mimeType = 'application/zip'): Blob {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((now.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const dataBytes =
      typeof entry.content === 'string' ? encoder.encode(entry.content) : entry.content;
    const crc = crc32(dataBytes);
    const size = dataBytes.length;

    // Local File Header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // Version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // Compression: 0 = Store
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    // Central Directory Header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((acc, part) => acc + part.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const blobParts: BlobPart[] = [
    ...localParts.map((u) => new Uint8Array(u)),
    ...centralParts.map((u) => new Uint8Array(u)),
    new Uint8Array(eocd),
  ];
  return new Blob(blobParts, { type: mimeType });
}

/* ============================================================================
 * XUẤT TỆP EXCEL (.XLSX) CHUẨN OOXML ĐA SHEET
 * ========================================================================== */

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colLetter(index0: number): string {
  let n = index0 + 1;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

type CellValue = string | number | null | undefined;

function buildWorksheetXml(
  rows: Array<{ cells: CellValue[]; styleIndex?: number }>,
  colWidths: number[]
): string {
  const colsXml = colWidths
    .map(
      (w, idx) =>
        `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`
    )
    .join('');

  const rowsXml = rows
    .map((row, rIdx) => {
      const rNum = rIdx + 1;
      const cellsXml = row.cells
        .map((val, cIdx) => {
          const ref = `${colLetter(cIdx)}${rNum}`;
          const styleAttr = row.styleIndex ? ` s="${row.styleIndex}"` : '';
          if (val === null || val === undefined || val === '') {
            return `<c r="${ref}"${styleAttr}/>`;
          }
          if (typeof val === 'number' && Number.isFinite(val)) {
            return `<c r="${ref}"${styleAttr}><v>${val}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t>${xmlEscape(String(val))}</t></is></c>`;
        })
        .join('');
      return `<row r="${rNum}">${cellsXml}</row>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <cols>${colsXml}</cols>
  <sheetData>${rowsXml}</sheetData>
</worksheet>`;
}

export interface ReportExportRow {
  student: GradebookStudentRow;
  reportCard: Tt27ReportCardRow;
  statusLabel: string;
}

export function buildExcelXlsxBlob(params: {
  classInfo: GradebookClassRow;
  campusName: string;
  semester: SemesterCode;
  reportRows: ReportExportRow[];
  columns: GradeColumnRow[];
  entriesByKey: Record<string, GradeEntryRow>;
}): Blob {
  const { classInfo, campusName, semester, reportRows, columns, entriesByKey } = params;
  const semLabel =
    semester === 'HK1' ? 'Học kỳ I' : semester === 'HK2' ? 'Học kỳ II' : 'Cả năm';

  // Sheet 1: Học bạ Thông tư 27
  const sheet1Rows: Array<{ cells: CellValue[]; styleIndex?: number }> = [
    {
      cells: [
        `SỔ THEO DÕI VÀ ĐÁNH GIÁ HỌC SINH — THÔNG TƯ 27/2020/TT-BGDĐT`,
      ],
      styleIndex: 1,
    },
    {
      cells: [
        `Phân hiệu: ${campusName}`,
        `Lớp: ${classInfo.name} (Khối ${classInfo.grade_level})`,
        `Môn: ${classInfo.subject_name}`,
        `Năm học: ${classInfo.school_year}`,
        `Kỳ: ${semLabel}`,
        `GV: ${classInfo.homeroom_teacher}`,
      ],
    },
    { cells: [] },
    {
      cells: [
        'STT',
        'Mã học sinh',
        'Họ và tên',
        'Ngày sinh',
        'Giới tính',
        'TB Thường xuyên',
        'TB Game tương tác',
        'TB Quá trình',
        'Điểm KTĐK',
        'Mức đạt TT27',
        'Nhận xét học bạ',
        'Trạng thái học sinh',
      ],
      styleIndex: 2,
    },
    ...reportRows.map((item, idx) => ({
      cells: [
        idx + 1,
        item.student.student_code,
        item.student.full_name,
        item.student.date_of_birth,
        item.student.gender,
        item.reportCard.avg_regular,
        item.reportCard.avg_game,
        item.reportCard.avg_process,
        item.reportCard.exam_score,
        item.reportCard.final_rating_tt27,
        item.reportCard.teacher_comment,
        item.statusLabel,
      ],
    })),
  ];

  const sheet1Xml = buildWorksheetXml(sheet1Rows, [
    6, 14, 24, 14, 11, 16, 18, 15, 13, 14, 48, 16,
  ]);

  // Sheet 2: Bảng điểm chi tiết theo từng cột
  const sheet2Rows: Array<{ cells: CellValue[]; styleIndex?: number }> = [
    {
      cells: [`BẢNG ĐIỂM CHI TIẾT LỚP ${classInfo.name} — ${semLabel} (${classInfo.school_year})`],
      styleIndex: 1,
    },
    { cells: [] },
    {
      cells: [
        'STT',
        'Mã HS',
        'Họ và tên',
        ...columns.map((c) => c.title),
      ],
      styleIndex: 2,
    },
    ...reportRows.map((item, idx) => ({
      cells: [
        idx + 1,
        item.student.student_code,
        item.student.full_name,
        ...columns.map((col) => {
          const entry = entriesByKey[`${col.id}:${item.student.id}`];
          return entry?.score ?? '';
        }),
      ],
    })),
  ];

  const sheet2Xml = buildWorksheetXml(sheet2Rows, [
    6,
    14,
    24,
    ...columns.map(() => 18),
  ]);

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Hoc ba TT27" sheetId="1" r:id="rId1"/>
    <sheet name="Bang diem chi tiet" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="3">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="13"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border/>
    <border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/></border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="3">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0"/>
  </cellXfs>
</styleSheet>`;

  return createZipBlob(
    [
      { name: '[Content_Types].xml', content: contentTypesXml },
      { name: '_rels/.rels', content: rootRelsXml },
      { name: 'xl/workbook.xml', content: workbookXml },
      { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
      { name: 'xl/styles.xml', content: stylesXml },
      { name: 'xl/worksheets/sheet1.xml', content: sheet1Xml },
      { name: 'xl/worksheets/sheet2.xml', content: sheet2Xml },
    ],
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
}

/* ============================================================================
 * SAO LƯU DỮ LIỆU (.ZIP) TOÀN BỘ MODULE GRADEBOOK-TT27
 * ========================================================================== */

function escapeCsvField(val: string | number | null | undefined): string {
  const str = val === null || val === undefined ? '' : String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildBackupZipBlob(params: {
  classInfo: GradebookClassRow;
  campusName: string;
  semester: SemesterCode;
  dbState: GradebookDatabaseState;
  reportRows: ReportExportRow[];
}): Blob {
  const { classInfo, campusName, semester, dbState, reportRows } = params;
  const exportedAt = new Date().toISOString();

  const csvLines = [
    [
      'STT',
      'MaHS',
      'HoTen',
      'NgaySinh',
      'GioiTinh',
      'TB_ThuongXuyen',
      'TB_Game',
      'TB_QuaTrinh',
      'Diem_KTDK',
      'MucDat_TT27',
      'NhanXetHocBa',
    ].join(','),
    ...reportRows.map((r, idx) =>
      [
        idx + 1,
        r.student.student_code,
        r.student.full_name,
        r.student.date_of_birth,
        r.student.gender,
        r.reportCard.avg_regular ?? '',
        r.reportCard.avg_game ?? '',
        r.reportCard.avg_process ?? '',
        r.reportCard.exam_score ?? '',
        r.reportCard.final_rating_tt27,
        r.reportCard.teacher_comment,
      ]
        .map(escapeCsvField)
        .join(',')
    ),
  ].join('\r\n');

  // BOM UTF-8 để Excel mở CSV tiếng Việt chuẩn dấu
  const csvWithBom = `\uFEFF${csvLines}`;

  const manifestBackup = JSON.stringify(
    {
      module: 'gradebook-tt27',
      schemaVersion: '2.0.0',
      exportedAt,
      campusName,
      className: classInfo.name,
      semester,
      counts: {
        classes: dbState.classes.length,
        students: dbState.students.length,
        grade_columns: dbState.grade_columns.length,
        grade_entries: dbState.grade_entries.length,
        tt27_report_cards: dbState.tt27_report_cards.length,
        learning_results: dbState.learning_results.length,
      },
      database: dbState,
    },
    null,
    2
  );

  const readmeTxt = [
    'SAO LUU DU LIEU SO DIEM THONG TU 27 - LAPMANAGER MODULAR',
    `Thoi diem sao luu: ${exportedAt}`,
    `Phan hieu: ${campusName}`,
    `Lop dang chon: ${classInfo.name} (${classInfo.school_year}) - Ky: ${semester}`,
    '',
    'Thanh phan trong goi sao luu:',
    '1. gradebook_tt27_snapshot.json : Toan bo 6 bang du lieu SQLite & cau hinh tinh diem.',
    '2. hoc_ba_tt27_summary.csv      : Bang tong hop hoc ba TT27 (UTF-8 BOM).',
  ].join('\r\n');

  return createZipBlob([
    { name: 'README.txt', content: readmeTxt },
    { name: 'gradebook_tt27_snapshot.json', content: manifestBackup },
    { name: 'hoc_ba_tt27_summary.csv', content: csvWithBom },
  ]);
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ============================================================================
 * PHÂN TÍCH DỮ LIỆU DÁN TỪ EXCEL / CSV CHO NHẬP NHANH HỌC SINH
 * ========================================================================== */

export interface ParsedStudentImportItem {
  student_code: string;
  full_name: string;
  date_of_birth: string;
  gender: StudentGender;
  note_tt27: string;
}

export function parseQuickStudentImportText(
  rawText: string,
  classPrefix: string,
  startOrder: number
): ParsedStudentImportItem[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) return [];

  const result: ParsedStudentImportItem[] = [];
  let seq = startOrder;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const delimiter = line.includes('\t') ? '\t' : line.includes(';') ? ';' : ',';
    const parts = line.split(delimiter).map((p) => p.replace(/^"|"$/g, '').trim());

    // Bỏ qua dòng tiêu đề nếu phát hiện từ khóa quen thuộc
    const joinedLower = parts.join(' ').toLowerCase();
    if (
      i === 0 &&
      (joinedLower.includes('họ tên') ||
        joinedLower.includes('ho ten') ||
        joinedLower.includes('mã hs') ||
        joinedLower.includes('ma hs'))
    ) {
      continue;
    }

    // Nếu cột 0 là STT (chỉ chứa số ngắn 1..2 chữ số) thì dịch sang phải 1 cột
    let offset = 0;
    if (parts.length >= 2 && /^\d{1,3}$/.test(parts[0])) {
      offset = 1;
    }

    const colA = parts[offset] ?? '';
    const colB = parts[offset + 1] ?? '';
    const colC = parts[offset + 2] ?? '';
    const colD = parts[offset + 3] ?? '';
    const colE = parts[offset + 4] ?? '';

    let studentCode = '';
    let fullName = '';
    let dob = '';
    let genderRaw = '';
    let note = '';

    // Nếu chỉ nhập 1 cột (chỉ Họ tên) hoặc cột 0 là Họ tên dài
    if (!colB) {
      fullName = colA;
      studentCode = `${classPrefix}${String(seq).padStart(2, '0')}`;
    } else if (/^[A-Za-z0-9_-]{3,16}$/.test(colA) && !colA.includes(' ')) {
      studentCode = colA.toUpperCase();
      fullName = colB;
      dob = colC;
      genderRaw = colD;
      note = colE;
    } else {
      fullName = colA;
      studentCode = `${classPrefix}${String(seq).padStart(2, '0')}`;
      dob = colB;
      genderRaw = colC;
      note = colD;
    }

    if (!fullName) continue;

    const gender: StudentGender =
      genderRaw.toLowerCase().includes('nữ') || genderRaw.toLowerCase() === 'nu' || genderRaw.toLowerCase() === 'f'
        ? 'Nữ'
        : 'Nam';

    result.push({
      student_code: studentCode,
      full_name: fullName,
      date_of_birth: dob || '01/01/2016',
      gender,
      note_tt27: note,
    });
    seq += 1;
  }

  return result;
}
