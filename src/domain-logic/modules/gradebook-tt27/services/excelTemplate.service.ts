import ExcelJS from 'exceljs';
import * as XLSX from 'xlsx';
import { CampusRow } from '../../../../core/types';
import {
  GradebookClassRow,
  GradebookStudentRow,
  SemesterCode,
  StudentGender,
  StudentStatus,
  Tt27Rating,
  Tt27ReportCardRow,
} from '../state/types';
import { triggerBlobDownload } from './zipAndExcelExport';

export type ExcelTemplateType = 'roster' | 'gradebook';
export type ExcelExportScope = 'single' | 'selected' | 'grade_or_campus';
export type DuplicateCodeStrategy = 'overwrite' | 'skip' | 'only_new';

export interface ExportExcelTemplateParams {
  templateType: ExcelTemplateType;
  classes: GradebookClassRow[];
  campuses: CampusRow[];
  students: GradebookStudentRow[];
  reportCards: Tt27ReportCardRow[];
  semester: SemesterCode;
  includeExistingData: boolean;
  /** Bật dropdown Nam/Nữ, Trạng thái, Mức T/H/C và kiểm tra điểm 0–10 */
  enableProtectionAndDropdowns: boolean;
  /** Xuất file không khóa sheet để giáo viên copy/paste cả lớp thoải mái (mặc định true cho mẫu danh sách lớp) */
  disableSheetProtection?: boolean;
  fileNameHint?: string;
}

export interface ParsedExcelSheetData {
  sheetName: string;
  detectedTemplateType: ExcelTemplateType;
  detectedClassHint: string;
  headerRowIndex: number;
  rawRows: Array<{
    excelRowNumber: number;
    stt: string;
    studentCode: string;
    fullName: string;
    dateOfBirth: string;
    gender: string;
    status: string;
    note: string;
    regularScore: string;
    gameScore: string;
    processScore: string;
    examScore: string;
    ratingTt27: string;
    teacherComment: string;
  }>;
}

export interface ParsedExcelWorkbookResult {
  fileName: string;
  sheets: ParsedExcelSheetData[];
}

export interface ValidatedExcelRow {
  excelRowNumber: number;
  studentCode: string;
  fullName: string;
  dateOfBirth: string;
  gender: StudentGender;
  status: StudentStatus;
  note: string;
  regularScore: number | null;
  gameScore: number | null;
  processScore: number | null;
  examScore: number | null;
  ratingTt27: Tt27Rating | null;
  teacherComment: string;
  isDuplicateInFile: boolean;
  isExistingInClass: boolean;
  errors: string[];
  warnings: string[];
  severity: 'valid' | 'warning' | 'error';
}

const SEMESTER_LABELS: Record<SemesterCode, string> = {
  HK1: 'Học kỳ 1',
  HK2: 'Học kỳ 2',
  CN: 'Cả năm',
};

const STATUS_LABELS: Record<StudentStatus, string> = {
  active: 'Đang học',
  transferred: 'Chuyển đi',
  inactive: 'Nghỉ',
};

function sanitizeWorksheetName(rawName: string, usedNames: Set<string>): string {
  const cleaned = rawName
    .replace(/[:\\/?*[\]]/g, '-')
    .trim()
    .slice(0, 31) || 'LopHoc';

  if (!usedNames.has(cleaned)) {
    usedNames.add(cleaned);
    return cleaned;
  }

  for (let i = 2; i < 99; i++) {
    const suffix = ` (${i})`;
    const candidate = `${cleaned.slice(0, 31 - suffix.length)}${suffix}`;
    if (!usedNames.has(candidate)) {
      usedNames.add(candidate);
      return candidate;
    }
  }
  return cleaned;
}

function formatTodayDdMmYyyy(): string {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function applyThinBorders(cell: ExcelJS.Cell): void {
  cell.border = {
    top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  };
}

/**
 * Tạo đối tượng ExcelJS Workbook mẫu (.xlsx):
 * - Mỗi lớp 1 worksheet riêng đặt tên theo tên lớp
 * - 3 dòng metadata đầu bảng (Phân hiệu / Khối / Lớp / Năm học / Học kỳ)
 * - Dòng tiêu đề in đậm, nền dịu, viền mỏng, tự giãn độ rộng cột, đóng băng dòng tiêu đề (ySplit: 4)
 * - Mặc định KHÔNG bật sheet.protect cho mẫu danh sách lớp để copy/paste cả lớp không bị lỗi protected sheet
 * - Vẫn giữ đầy đủ Data Validation (dropdown Nam/Nữ, Trạng thái, T/H/C, điểm 0–10)
 */
export async function buildExcelTemplateWorkbook(
  params: ExportExcelTemplateParams
): Promise<{
  workbook: ExcelJS.Workbook;
  fileName: string;
  sheetCount: number;
  rowCount: number;
}> {
  const {
    templateType,
    classes,
    campuses,
    students,
    reportCards,
    semester,
    includeExistingData,
    enableProtectionAndDropdowns,
    disableSheetProtection,
    fileNameHint,
  } = params;

  const isSheetUnlocked =
    disableSheetProtection !== undefined
      ? disableSheetProtection
      : templateType === 'roster';
  const shouldProtectSheet = !isSheetUnlocked;

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Quản lý Phòng Tin học — Module Gradebook TT27';
  workbook.created = new Date();

  const usedSheetNames = new Set<string>();
  const campusMap = new Map(campuses.map((c) => [c.id, c.name]));
  const todayStr = formatTodayDdMmYyyy();
  let totalExportedRows = 0;

  const headers =
    templateType === 'roster'
      ? [
          'STT',
          'Mã HS',
          'Họ và tên',
          'Ngày sinh (DD/MM/YYYY)',
          'Giới tính (Nam/Nữ)',
          'Trạng thái',
          'Ghi chú',
        ]
      : [
          'STT',
          'Mã HS',
          'Họ và tên',
          'Điểm Thường xuyên',
          'Điểm TB Game',
          'Điểm Quá trình',
          'Điểm Kiểm tra cuối kỳ',
          'Mức đạt được (T/H/C)',
          'Nhận xét học bạ',
        ];

  const colCount = headers.length;
  const lastColLetter = String.fromCharCode(64 + colCount);

  for (const cls of classes) {
    const sheetName = sanitizeWorksheetName(cls.name, usedSheetNames);
    const ws = workbook.addWorksheet(sheetName);
    const campusName = campusMap.get(cls.campus_id) ?? cls.campus_id;

    // 3 dòng metadata đầu bảng
    ws.mergeCells(`A1:${lastColLetter}1`);
    const titleCell = ws.getCell('A1');
    titleCell.value =
      templateType === 'roster'
        ? `DANH SÁCH LỚP ${cls.name.toUpperCase()} — MÔN ${cls.subject_name.toUpperCase()}`
        : `BẢNG ĐIỂM & ĐÁNH GIÁ THÔNG TƯ 27 — LỚP ${cls.name.toUpperCase()}`;
    titleCell.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FF0F172A' } };
    titleCell.alignment = { vertical: 'middle', horizontal: 'left' };
    titleCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: templateType === 'roster' ? 'FFE0F2FE' : 'FFDCFCE7' },
    };
    ws.getRow(1).height = 24;

    ws.mergeCells(`A2:${lastColLetter}2`);
    const meta1 = ws.getCell('A2');
    meta1.value = `Phân hiệu: ${campusName}   |   Khối: Khối ${cls.grade_level}   |   Lớp: ${cls.name}   |   GV phụ trách: ${cls.homeroom_teacher}`;
    meta1.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF334155' } };
    meta1.alignment = { vertical: 'middle', horizontal: 'left' };
    ws.getRow(2).height = 19;

    ws.mergeCells(`A3:${lastColLetter}3`);
    const meta2 = ws.getCell('A3');
    meta2.value = `Năm học: ${cls.school_year}   |   Học kỳ: ${SEMESTER_LABELS[semester]} (${semester})   |   Ngày xuất mẫu: ${todayStr}`;
    meta2.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF475569' } };
    meta2.alignment = { vertical: 'middle', horizontal: 'left' };
    ws.getRow(3).height = 18;

    // Dòng 4: Header bảng
    const headerRow = ws.getRow(4);
    headerRow.values = headers;
    headerRow.height = 26;
    headerRow.eachCell((cell) => {
      cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF1E293B' } };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: templateType === 'roster' ? 'FFDBEAFE' : 'FFD1FAE5' },
      };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      applyThinBorders(cell);
    });

    // Dữ liệu hoặc dòng hướng dẫn mẫu
    const classStudents = students
      .filter((s) => s.class_id === cls.id)
      .filter((s) => (templateType === 'gradebook' ? s.status === 'active' : true))
      .sort((a, b) => a.order_index - b.order_index);

    const rcMap = new Map(
      reportCards
        .filter((r) => r.class_id === cls.id && r.semester === semester)
        .map((r) => [r.student_id, r])
    );

    const dataStartRow = 5;
    let currentRow = dataStartRow;

    if (includeExistingData && classStudents.length > 0) {
      classStudents.forEach((st, idx) => {
        const row = ws.getRow(currentRow);
        if (templateType === 'roster') {
          row.values = [
            idx + 1,
            st.student_code,
            st.full_name,
            st.date_of_birth,
            st.gender,
            STATUS_LABELS[st.status],
            st.note_tt27 || '',
          ];
        } else {
          const rc = rcMap.get(st.id);
          row.values = [
            idx + 1,
            st.student_code,
            st.full_name,
            rc?.avg_regular ?? null,
            rc?.avg_game ?? null,
            rc?.avg_process ?? null,
            rc?.exam_score ?? null,
            rc?.final_rating_tt27 ?? 'H',
            rc?.teacher_comment || st.note_tt27 || '',
          ];
        }
        row.height = 21;
        row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
          cell.font = { name: 'Calibri', size: 10.5, color: { argb: 'FF0F172A' } };
          applyThinBorders(cell);
          if (colNumber === 1 || colNumber === 2 || colNumber === 4 || colNumber === 5) {
            cell.alignment = { vertical: 'middle', horizontal: 'center' };
          } else if (templateType === 'gradebook' && colNumber >= 4 && colNumber <= 8) {
            cell.alignment = { vertical: 'middle', horizontal: 'center' };
            if (colNumber <= 7 && typeof cell.value === 'number') {
              cell.numFmt = '0.0';
            }
          } else {
            cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
          }

          if (shouldProtectSheet) {
            // Chỉ khóa STT & Mã HS cho dữ liệu hiện có; mở khóa toàn bộ vùng nhập liệu (Họ tên, Ngày sinh, Giới tính, điểm, Nhận xét...)
            const isLockedCol = colNumber === 1 || colNumber === 2;
            cell.protection = { locked: isLockedCol };
            if (isLockedCol) {
              cell.fill = {
                type: 'pattern',
                pattern: 'solid',
                fgColor: { argb: 'FFF8FAFC' },
              };
            }
          }
        });
        totalExportedRows += 1;
        currentRow += 1;
      });
    } else {
      // 1 dòng ví dụ hướng dẫn
      const sampleRow = ws.getRow(currentRow);
      sampleRow.values =
        templateType === 'roster'
          ? [
              1,
              'HS_MAU',
              'Nguyễn Văn An',
              '15/05/2017',
              'Nam',
              'Đang học',
              'Dòng hướng dẫn mẫu (hệ thống tự bỏ qua mã HS_MAU hoặc sửa lại trước khi nhập)',
            ]
          : [
              1,
              'HS_MAU',
              'Nguyễn Văn An',
              8.5,
              8.0,
              8.5,
              9.0,
              'T',
              'Tiếp thu nhanh, thực hành tốt (dòng hướng dẫn mẫu)',
            ];
      sampleRow.height = 21;
      sampleRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        cell.font = {
          name: 'Calibri',
          size: 10.5,
          italic: true,
          color: { argb: 'FF64748B' },
        };
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF8FAFC' },
        };
        applyThinBorders(cell);
        cell.alignment = {
          vertical: 'middle',
          horizontal:
            colNumber === 1 || colNumber === 2 || colNumber === 4 || colNumber === 5 || (templateType === 'gradebook' && colNumber <= 8 && colNumber >= 4)
              ? 'center'
              : 'left',
        };
        if (shouldProtectSheet) {
          cell.protection = { locked: colNumber === 1 };
        }
      });
      currentRow += 1;
    }

    // Thêm các dòng trống chuẩn bị sẵn để giáo viên nhập/dán cả danh sách lớp trong Excel
    const extraBlankRows = includeExistingData ? 40 : 60;
    for (let i = 0; i < extraBlankRows; i++) {
      const rIdx = currentRow + i;
      const blankRow = ws.getRow(rIdx);
      blankRow.height = 20;
      for (let c = 1; c <= colCount; c++) {
        const cell = blankRow.getCell(c);
        if (c === 1 && !includeExistingData) {
          cell.value = i + 2;
        }
        applyThinBorders(cell);
        cell.alignment = {
          vertical: 'middle',
          horizontal:
            c === 1 || c === 2 || c === 4 || c === 5 || (templateType === 'gradebook' && c >= 4 && c <= 8)
              ? 'center'
              : 'left',
        };
        if (shouldProtectSheet) {
          // Khóa cột STT; mở khóa Mã HS + toàn bộ vùng nhập liệu ở các dòng trống dự phòng
          const lockCell = c === 1;
          cell.protection = { locked: lockCell };
        }
      }
    }

    const totalTableEndRow = currentRow + extraBlankRows - 1;

    // Dropdown Data Validation & kiểm tra điểm 0..10 (hoạt động độc lập, không phụ thuộc sheet.protect)
    if (enableProtectionAndDropdowns) {
      for (let r = dataStartRow; r <= totalTableEndRow; r++) {
        if (templateType === 'roster') {
          ws.getCell(r, 5).dataValidation = {
            type: 'list',
            allowBlank: true,
            formulae: ['"Nam,Nữ"'],
            showErrorMessage: true,
            errorStyle: 'warning',
            errorTitle: 'Giới tính không hợp lệ',
            error: 'Vui lòng chọn Nam hoặc Nữ từ danh sách.',
          };
          ws.getCell(r, 6).dataValidation = {
            type: 'list',
            allowBlank: true,
            formulae: ['"Đang học,Chuyển đi,Nghỉ"'],
            showErrorMessage: true,
            errorStyle: 'warning',
            errorTitle: 'Trạng thái không hợp lệ',
            error: 'Vui lòng chọn: Đang học, Chuyển đi hoặc Nghỉ.',
          };
        } else {
          for (const scoreCol of [4, 5, 6, 7]) {
            ws.getCell(r, scoreCol).dataValidation = {
              type: 'decimal',
              operator: 'between',
              allowBlank: true,
              formulae: [0, 10],
              showErrorMessage: true,
              errorStyle: 'stop',
              errorTitle: 'Điểm không hợp lệ',
              error: 'Điểm môn Tin học phải nằm trong khoảng từ 0 đến 10.',
            };
          }
          ws.getCell(r, 8).dataValidation = {
            type: 'list',
            allowBlank: true,
            formulae: ['"T,H,C"'],
            showErrorMessage: true,
            errorStyle: 'stop',
            errorTitle: 'Mức đánh giá Thông tư 27',
            error: 'Chỉ được chọn T (Hoàn thành tốt), H (Hoàn thành) hoặc C (Chưa hoàn thành).',
          };
        }
      }
    }

    if (shouldProtectSheet) {
      // Mở khóa thêm các dòng dự phòng mở rộng (tới dòng 200) để copy/paste danh sách lớp đông HS không bị vướng ô khóa mặc định
      const extendedUnlockEndRow = Math.max(totalTableEndRow, 200);
      for (let r = totalTableEndRow + 1; r <= extendedUnlockEndRow; r++) {
        for (let c = 2; c <= colCount; c++) {
          ws.getCell(r, c).protection = { locked: false };
        }
      }

      // Bảo vệ sheet: luôn giữ selectLockedCells=true & selectUnlockedCells=true để kéo chọn nhiều dòng không bị chặn
      await ws.protect('', {
        selectLockedCells: true,
        selectUnlockedCells: true,
        formatCells: true,
        formatColumns: true,
        formatRows: true,
        insertRows: true,
        deleteRows: true,
        sort: true,
        autoFilter: true,
      });
    }

    // Đóng băng 3 dòng metadata + dòng tiêu đề (row 4)
    ws.views = [{ state: 'frozen', ySplit: 4 }];

    // Tự động co giãn độ rộng cột theo dữ liệu
    for (let c = 1; c <= colCount; c++) {
      let maxLen = headers[c - 1].length;
      for (let r = dataStartRow; r < currentRow; r++) {
        const val = ws.getCell(r, c).value;
        if (val !== null && val !== undefined) {
          const text = String(val);
          if (text.length > maxLen) maxLen = text.length;
        }
      }
      const minW = c === 1 ? 7 : c === 2 ? 13 : c === 3 ? 24 : 15;
      const maxW = c === colCount ? 46 : 32;
      ws.getColumn(c).width = Math.max(minW, Math.min(maxW, maxLen + 4));
    }
  }

  const prefix =
    templateType === 'roster' ? 'Mau_Danh_sach_lop' : 'Mau_Bang_diem_TT27';
  const scopeSlug =
    fileNameHint ||
    (classes.length === 1
      ? classes[0].name.replace(/\s+/g, '_')
      : `${classes.length}_lop`);
  const fileName = `${prefix}_${scopeSlug}_${semester}_${new Date().toISOString().slice(0, 10)}.xlsx`;

  return {
    workbook,
    fileName,
    sheetCount: classes.length,
    rowCount: totalExportedRows,
  };
}

export async function exportExcelTemplateWorkbook(
  params: ExportExcelTemplateParams
): Promise<{ fileName: string; sheetCount: number; rowCount: number }> {
  const { workbook, fileName, sheetCount, rowCount } =
    await buildExcelTemplateWorkbook(params);

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });

  triggerBlobDownload(blob, fileName);

  return {
    fileName,
    sheetCount,
    rowCount,
  };
}

/* ============================================================================
 * ĐỌC & KIỂM TRA DỮ LIỆU NHẬP TỪ EXCEL (.xlsx / .xls)
 * ========================================================================== */

function normalizeHeaderText(val: unknown): string {
  return String(val ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

function formatCellAsDateOrText(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number' && raw > 10000 && raw < 80000) {
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      const dd = String(parsed.d).padStart(2, '0');
      const mm = String(parsed.m).padStart(2, '0');
      return `${dd}/${mm}/${parsed.y}`;
    }
  }
  return String(raw).trim();
}

function isValidDdMmYyyy(value: string): { valid: boolean; normalized: string } {
  const trimmed = value.trim();
  if (!trimmed) return { valid: true, normalized: '' };

  // Chấp nhận DD/MM/YYYY hoặc D/M/YYYY hoặc DD-MM-YYYY hoặc YYYY-MM-DD
  let day = 0;
  let month = 0;
  let year = 0;

  const dmy = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  const ymd = trimmed.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);

  if (dmy) {
    day = Number(dmy[1]);
    month = Number(dmy[2]);
    year = Number(dmy[3]);
  } else if (ymd) {
    year = Number(ymd[1]);
    month = Number(ymd[2]);
    day = Number(ymd[3]);
  } else {
    return { valid: false, normalized: trimmed };
  }

  if (year < 1995 || year > 2030 || month < 1 || month > 12 || day < 1 || day > 31) {
    return { valid: false, normalized: trimmed };
  }
  const dt = new Date(year, month - 1, day);
  const ok =
    dt.getFullYear() === year &&
    dt.getMonth() === month - 1 &&
    dt.getDate() === day;

  if (!ok) return { valid: false, normalized: trimmed };

  return {
    valid: true,
    normalized: `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`,
  };
}

function parseScoreCell(
  raw: string
): { valid: boolean; value: number | null; reason?: string } {
  const t = raw.trim();
  if (!t || t === '—' || t === '-') return { valid: true, value: null };
  const num = Number(t.replace(',', '.'));
  if (!Number.isFinite(num)) {
    return { valid: false, value: null, reason: `"${t}" không phải số hợp lệ` };
  }
  if (num < 0 || num > 10) {
    return { valid: false, value: null, reason: `Điểm ${num} nằm ngoài khoảng 0–10` };
  }
  return { valid: true, value: Math.round(num * 10) / 10 };
}

function parseGenderCell(raw: string): { gender: StudentGender; warning?: string } {
  const norm = normalizeHeaderText(raw);
  if (!norm) return { gender: 'Nam' };
  if (norm === 'nu' || norm === 'f' || norm === 'female') return { gender: 'Nữ' };
  if (norm === 'nam' || norm === 'm' || norm === 'male') return { gender: 'Nam' };
  return { gender: 'Nam', warning: `Giới tính "${raw}" không chuẩn (mặc định về Nam)` };
}

function parseStatusCell(raw: string): StudentStatus {
  const norm = normalizeHeaderText(raw);
  if (norm.includes('chuyen')) return 'transferred';
  if (norm.includes('nghi') || norm.includes('inactive')) return 'inactive';
  return 'active';
}

export async function parseExcelWorkbookFile(
  file: File
): Promise<ParsedExcelWorkbookResult> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array', cellDates: false });

  const sheets: ParsedExcelSheetData[] = [];

  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
      blankrows: false,
    });

    // Tìm dòng tiêu đề trong 10 dòng đầu
    let headerIdx = -1;
    for (let i = 0; i < Math.min(10, matrix.length); i++) {
      const rowNorm = (matrix[i] || []).map(normalizeHeaderText);
      const hasCode = rowNorm.some((c) => c.includes('ma hs') || c === 'mahs' || c.includes('ma hoc sinh'));
      const hasName = rowNorm.some((c) => c.includes('ho va ten') || c.includes('ho ten'));
      if (hasCode || hasName) {
        headerIdx = i;
        break;
      }
    }

    // Dò tên lớp từ metadata 3 dòng đầu nếu có
    let detectedClassHint = sheetName;
    for (let i = 0; i < Math.min(3, matrix.length); i++) {
      const lineText = (matrix[i] || []).map((c) => String(c ?? '')).join(' ');
      const m = lineText.match(/Lớp\s*:\s*([^\s|]+)/i);
      if (m && m[1]) {
        detectedClassHint = m[1].trim();
        break;
      }
    }

    if (headerIdx === -1) headerIdx = 0;
    const headerCells = (matrix[headerIdx] || []).map(normalizeHeaderText);

    const findCol = (keywords: string[], fallbackIdx: number): number => {
      const found = headerCells.findIndex((h) =>
        keywords.some((kw) => h.includes(kw))
      );
      return found >= 0 ? found : fallbackIdx;
    };

    const isGradebook = headerCells.some(
      (h) =>
        h.includes('thuong xuyen') ||
        h.includes('tb game') ||
        h.includes('qua trinh') ||
        h.includes('cuoi ky') ||
        h.includes('muc dat duoc')
    );

    const detectedTemplateType: ExcelTemplateType = isGradebook ? 'gradebook' : 'roster';

    const colStt = findCol(['stt'], 0);
    const colCode = findCol(['ma hs', 'ma hoc sinh'], 1);
    const colName = findCol(['ho va ten', 'ho ten'], 2);

    const colDob = isGradebook ? -1 : findCol(['ngay sinh'], 3);
    const colGender = isGradebook ? -1 : findCol(['gioi tinh'], 4);
    const colStatus = isGradebook ? -1 : findCol(['trang thai'], 5);
    const colNote = isGradebook ? -1 : findCol(['ghi chu'], 6);

    const colRegular = isGradebook ? findCol(['thuong xuyen'], 3) : -1;
    const colGame = isGradebook ? findCol(['tb game', 'game'], 4) : -1;
    const colProcess = isGradebook ? findCol(['qua trinh'], 5) : -1;
    const colExam = isGradebook ? findCol(['kiem tra', 'cuoi ky'], 6) : -1;
    const colRating = isGradebook ? findCol(['muc dat duoc', 'tt27'], 7) : -1;
    const colComment = isGradebook ? findCol(['nhan xet'], 8) : -1;

    const rawRows: ParsedExcelSheetData['rawRows'] = [];

    for (let r = headerIdx + 1; r < matrix.length; r++) {
      const row = matrix[r] || [];
      const getVal = (idx: number) => (idx >= 0 && idx < row.length ? row[idx] : '');

      const stt = String(getVal(colStt) ?? '').trim();
      const studentCode = String(getVal(colCode) ?? '').trim().toUpperCase();
      const fullName = String(getVal(colName) ?? '').trim();
      const dateOfBirth = colDob >= 0 ? formatCellAsDateOrText(getVal(colDob)) : '';
      const gender = colGender >= 0 ? String(getVal(colGender) ?? '').trim() : '';
      const status = colStatus >= 0 ? String(getVal(colStatus) ?? '').trim() : '';
      const note = colNote >= 0 ? String(getVal(colNote) ?? '').trim() : '';

      const regularScore = colRegular >= 0 ? String(getVal(colRegular) ?? '').trim() : '';
      const gameScore = colGame >= 0 ? String(getVal(colGame) ?? '').trim() : '';
      const processScore = colProcess >= 0 ? String(getVal(colProcess) ?? '').trim() : '';
      const examScore = colExam >= 0 ? String(getVal(colExam) ?? '').trim() : '';
      const ratingTt27 = colRating >= 0 ? String(getVal(colRating) ?? '').trim().toUpperCase() : '';
      const teacherComment = colComment >= 0 ? String(getVal(colComment) ?? '').trim() : '';

      // Bỏ qua dòng trống hoàn toàn (chỉ có STT tự động) và dòng hướng dẫn HS_MAU
      const hasAnyData = Boolean(
        studentCode ||
          fullName ||
          dateOfBirth ||
          regularScore ||
          gameScore ||
          processScore ||
          examScore ||
          ratingTt27 ||
          teacherComment
      );
      if (!hasAnyData) continue;
      if (studentCode === 'HS_MAU') continue;

      rawRows.push({
        excelRowNumber: r + 1,
        stt,
        studentCode,
        fullName,
        dateOfBirth,
        gender,
        status,
        note,
        regularScore,
        gameScore,
        processScore,
        examScore,
        ratingTt27,
        teacherComment,
      });
    }

    sheets.push({
      sheetName,
      detectedTemplateType,
      detectedClassHint,
      headerRowIndex: headerIdx + 1,
      rawRows,
    });
  }

  return {
    fileName: file.name,
    sheets,
  };
}

export function validateParsedSheetRows(params: {
  sheet: ParsedExcelSheetData;
  templateType: ExcelTemplateType;
  existingStudentsInClass: GradebookStudentRow[];
}): ValidatedExcelRow[] {
  const { sheet, templateType, existingStudentsInClass } = params;
  const existingByCode = new Set(
    existingStudentsInClass.map((s) => s.student_code.trim().toUpperCase())
  );

  // Đếm mã HS trùng ngay trong file
  const codeCounts = new Map<string, number>();
  for (const r of sheet.rawRows) {
    if (r.studentCode) {
      codeCounts.set(r.studentCode, (codeCounts.get(r.studentCode) ?? 0) + 1);
    }
  }

  return sheet.rawRows.map((row) => {
    const errors: string[] = [];
    const warnings: string[] = [];

    if (!row.studentCode) {
      errors.push('Thiếu Mã HS');
    }
    if (!row.fullName) {
      errors.push('Thiếu Họ và tên');
    }

    const isDuplicateInFile = Boolean(
      row.studentCode && (codeCounts.get(row.studentCode) ?? 0) > 1
    );
    if (isDuplicateInFile) {
      errors.push(`Trùng Mã HS "${row.studentCode}" trong file`);
    }

    const isExistingInClass = Boolean(
      row.studentCode && existingByCode.has(row.studentCode)
    );
    if (isExistingInClass) {
      warnings.push('Mã HS đã có trong lớp (áp dụng quy tắc trùng mã)');
    }

    // Ngày sinh
    let normalizedDob = '01/01/2017';
    if (templateType === 'roster') {
      const dobCheck = isValidDdMmYyyy(row.dateOfBirth);
      if (!dobCheck.valid) {
        errors.push(`Ngày sinh "${row.dateOfBirth}" sai định dạng DD/MM/YYYY`);
      } else {
        normalizedDob = dobCheck.normalized || '01/01/2017';
      }
    }

    // Giới tính & Trạng thái
    const genderCheck = parseGenderCell(row.gender);
    if (templateType === 'roster' && genderCheck.warning) {
      warnings.push(genderCheck.warning);
    }
    const status = parseStatusCell(row.status);

    // Điểm & Mức TT27
    const regCheck = parseScoreCell(row.regularScore);
    const gameCheck = parseScoreCell(row.gameScore);
    const procCheck = parseScoreCell(row.processScore);
    const examCheck = parseScoreCell(row.examScore);

    if (templateType === 'gradebook') {
      if (!regCheck.valid && regCheck.reason) errors.push(`TX: ${regCheck.reason}`);
      if (!gameCheck.valid && gameCheck.reason) errors.push(`TB Game: ${gameCheck.reason}`);
      if (!procCheck.valid && procCheck.reason) errors.push(`Quá trình: ${procCheck.reason}`);
      if (!examCheck.valid && examCheck.reason) errors.push(`KTĐK: ${examCheck.reason}`);
    }

    let parsedRating: Tt27Rating | null = null;
    if (row.ratingTt27) {
      if (row.ratingTt27 === 'T' || row.ratingTt27 === 'H' || row.ratingTt27 === 'C') {
        parsedRating = row.ratingTt27;
      } else if (templateType === 'gradebook') {
        errors.push(`Mức TT27 "${row.ratingTt27}" không hợp lệ (chỉ T, H hoặc C)`);
      }
    }

    const severity: ValidatedExcelRow['severity'] =
      errors.length > 0 ? 'error' : warnings.length > 0 ? 'warning' : 'valid';

    return {
      excelRowNumber: row.excelRowNumber,
      studentCode: row.studentCode,
      fullName: row.fullName,
      dateOfBirth: normalizedDob,
      gender: genderCheck.gender,
      status,
      note: row.note,
      regularScore: regCheck.value,
      gameScore: gameCheck.value,
      processScore: procCheck.value,
      examScore: examCheck.value,
      ratingTt27: parsedRating,
      teacherComment: row.teacherComment,
      isDuplicateInFile,
      isExistingInClass,
      errors,
      warnings,
      severity,
    };
  });
}
