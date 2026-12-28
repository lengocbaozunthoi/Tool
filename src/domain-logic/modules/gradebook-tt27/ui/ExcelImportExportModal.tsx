import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Lock,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { CampusRow } from '../../../../core/types';
import {
  DuplicateCodeStrategy,
  ExcelExportScope,
  ExcelTemplateType,
  exportExcelTemplateWorkbook,
  ParsedExcelWorkbookResult,
  parseExcelWorkbookFile,
  ValidatedExcelRow,
  validateParsedSheetRows,
} from '../services/excelTemplate.service';
import {
  GradebookClassRow,
  GradebookStudentRow,
  SemesterCode,
  Tt27ReportCardRow,
} from '../state/types';

interface ExcelImportExportModalProps {
  initialMode: 'export' | 'import';
  initialTemplateType: ExcelTemplateType;
  campuses: CampusRow[];
  classes: GradebookClassRow[];
  activeClass: GradebookClassRow | undefined;
  selectedCampusId: string;
  selectedGradeLevel: number | 'all';
  students: GradebookStudentRow[];
  reportCards: Tt27ReportCardRow[];
  semester: SemesterCode;
  isClassLockedFn: (classId: string) => boolean;
  onClose: () => void;
  onImportCommit: (params: {
    classId: string;
    semester: SemesterCode;
    templateType: ExcelTemplateType;
    rows: ValidatedExcelRow[];
    duplicateStrategy: DuplicateCodeStrategy;
  }) => {
    ok: boolean;
    addedCount: number;
    updatedCount: number;
    skippedCount: number;
    error?: string;
  };
  onNotify: (text: string, type?: 'ok' | 'warn') => void;
}

export const ExcelImportExportModal: React.FC<ExcelImportExportModalProps> = ({
  initialMode,
  initialTemplateType,
  campuses,
  classes,
  activeClass,
  selectedCampusId,
  selectedGradeLevel,
  students,
  reportCards,
  semester,
  isClassLockedFn,
  onClose,
  onImportCommit,
  onNotify,
}) => {
  const [mode, setMode] = useState<'export' | 'import'>(initialMode);

  // State tab Xuất mẫu Excel
  const [exportTemplateType, setExportTemplateType] =
    useState<ExcelTemplateType>(initialTemplateType);
  const [exportScope, setExportScope] = useState<ExcelExportScope>('single');
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>(() =>
    activeClass ? [activeClass.id] : classes[0] ? [classes[0].id] : []
  );
  const [scopeCampusId, setScopeCampusId] = useState<string>(
    activeClass?.campus_id || selectedCampusId || campuses[0]?.id || 'CS1-Khu-A'
  );
  const [scopeGradeLevel, setScopeGradeLevel] = useState<number | 'all'>(
    selectedGradeLevel
  );
  const [includeExistingData, setIncludeExistingData] = useState<boolean>(true);
  const [enableProtectionAndDropdowns, setEnableProtectionAndDropdowns] =
    useState<boolean>(true);
  const [disableSheetProtection, setDisableSheetProtection] = useState<boolean>(
    initialTemplateType === 'roster'
  );
  const [sheetProtectionTouched, setSheetProtectionTouched] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);

  // State tab Nhập từ Excel
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isParsingFile, setIsParsingFile] = useState<boolean>(false);
  const [parseError, setParseError] = useState<string>('');
  const [parsedWorkbook, setParsedWorkbook] =
    useState<ParsedExcelWorkbookResult | null>(null);
  const [selectedSheetName, setSelectedSheetName] = useState<string>('');
  const [targetClassId, setTargetClassId] = useState<string>(
    activeClass?.id ?? classes[0]?.id ?? ''
  );
  const [importTemplateType, setImportTemplateType] =
    useState<ExcelTemplateType>(initialTemplateType);
  const [duplicateStrategy, setDuplicateStrategy] =
    useState<DuplicateCodeStrategy>('overwrite');

  const campusMap = useMemo(
    () => new Map(campuses.map((c) => [c.id, c.name])),
    [campuses]
  );

  // Danh sách lớp sẽ xuất theo phạm vi đã chọn
  const exportTargetClasses = useMemo(() => {
    if (exportScope === 'single') {
      return activeClass ? [activeClass] : [];
    }
    if (exportScope === 'selected') {
      const idSet = new Set(selectedClassIds);
      return classes.filter((c) => idSet.has(c.id));
    }
    return classes.filter((c) => {
      if (scopeCampusId !== 'all' && c.campus_id !== scopeCampusId) return false;
      if (scopeGradeLevel !== 'all' && c.grade_level !== scopeGradeLevel) return false;
      return true;
    });
  }, [exportScope, activeClass, selectedClassIds, classes, scopeCampusId, scopeGradeLevel]);

  const toggleMultiClass = (classId: string) => {
    setSelectedClassIds((prev) =>
      prev.includes(classId) ? prev.filter((id) => id !== classId) : [...prev, classId]
    );
  };

  const handleExport = async () => {
    if (exportTargetClasses.length === 0) {
      onNotify('Vui lòng chọn ít nhất 1 lớp để xuất file Excel.', 'warn');
      return;
    }
    setIsExporting(true);
    try {
      const fileHint =
        exportScope === 'single' && activeClass
          ? activeClass.name.replace(/\s+/g, '_')
          : exportScope === 'grade_or_campus'
            ? `${scopeCampusId === 'all' ? 'Toan_truong' : scopeCampusId}_${
                scopeGradeLevel === 'all' ? 'Tat_ca_khoi' : `Khoi_${scopeGradeLevel}`
              }`
            : `${exportTargetClasses.length}_lop`;

      const res = await exportExcelTemplateWorkbook({
        templateType: exportTemplateType,
        classes: exportTargetClasses,
        campuses,
        students,
        reportCards,
        semester,
        includeExistingData,
        enableProtectionAndDropdowns,
        disableSheetProtection,
        fileNameHint: fileHint,
      });
      onNotify(
        `Đã xuất file "${res.fileName}" (${res.sheetCount} sheet lớp, ${
          includeExistingData ? `${res.rowCount} học sinh` : 'mẫu trống có dòng hướng dẫn'
        }).`
      );
      onClose();
    } catch (err) {
      onNotify(
        `Lỗi khi xuất file Excel: ${err instanceof Error ? err.message : 'Không xác định'}`,
        'warn'
      );
    } finally {
      setIsExporting(false);
    }
  };

  const matchTargetClassForSheet = (sheetName: string, classHint: string): string => {
    const candidates = [classHint, sheetName].map((s) => s.trim().toLowerCase());
    // Ưu tiên khớp theo lớp đang mở nếu tên giống nhau
    if (activeClass && candidates.includes(activeClass.name.trim().toLowerCase())) {
      return activeClass.id;
    }
    const found = classes.find((c) =>
      candidates.includes(c.name.trim().toLowerCase())
    );
    return found?.id ?? activeClass?.id ?? classes[0]?.id ?? '';
  };

  const handleFileChosen = async (file: File | undefined) => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.xlsx') && !lower.endsWith('.xls')) {
      setParseError('Định dạng không hỗ trợ. Vui lòng chọn tệp .xlsx hoặc .xls.');
      return;
    }
    setParseError('');
    setIsParsingFile(true);
    try {
      const result = await parseExcelWorkbookFile(file);
      if (result.sheets.length === 0) {
        setParseError('Tệp Excel không chứa worksheet nào.');
        setParsedWorkbook(null);
        return;
      }
      setParsedWorkbook(result);
      // Ưu tiên sheet khớp tên lớp đang mở nếu có
      const preferredSheet =
        (activeClass &&
          result.sheets.find(
            (s) =>
              s.sheetName.trim().toLowerCase() ===
                activeClass.name.trim().toLowerCase() ||
              s.detectedClassHint.trim().toLowerCase() ===
                activeClass.name.trim().toLowerCase()
          )) ||
        result.sheets[0];

      setSelectedSheetName(preferredSheet.sheetName);
      setImportTemplateType(preferredSheet.detectedTemplateType);
      setTargetClassId(
        matchTargetClassForSheet(
          preferredSheet.sheetName,
          preferredSheet.detectedClassHint
        )
      );
    } catch (err) {
      setParseError(
        `Không đọc được tệp Excel: ${err instanceof Error ? err.message : 'Tệp bị hỏng hoặc không hợp lệ'}`
      );
      setParsedWorkbook(null);
    } finally {
      setIsParsingFile(false);
    }
  };

  const activeSheet = useMemo(() => {
    if (!parsedWorkbook) return undefined;
    return (
      parsedWorkbook.sheets.find((s) => s.sheetName === selectedSheetName) ??
      parsedWorkbook.sheets[0]
    );
  }, [parsedWorkbook, selectedSheetName]);

  const handleSelectSheet = (sheetName: string) => {
    setSelectedSheetName(sheetName);
    const s = parsedWorkbook?.sheets.find((item) => item.sheetName === sheetName);
    if (s) {
      setImportTemplateType(s.detectedTemplateType);
      setTargetClassId(matchTargetClassForSheet(s.sheetName, s.detectedClassHint));
    }
  };

  const existingStudentsInTargetClass = useMemo(
    () => students.filter((s) => s.class_id === targetClassId),
    [students, targetClassId]
  );

  const validatedRows = useMemo(() => {
    if (!activeSheet) return [];
    return validateParsedSheetRows({
      sheet: activeSheet,
      templateType: importTemplateType,
      existingStudentsInClass: existingStudentsInTargetClass,
    });
  }, [activeSheet, importTemplateType, existingStudentsInTargetClass]);

  const summaryCounts = useMemo(() => {
    let validOnly = 0;
    let warnings = 0;
    let errors = 0;
    for (const r of validatedRows) {
      if (r.severity === 'error') errors += 1;
      else if (r.severity === 'warning') warnings += 1;
      else validOnly += 1;
    }
    return {
      total: validatedRows.length,
      validOnly,
      warnings,
      errors,
      importable: validOnly + warnings,
    };
  }, [validatedRows]);

  const isTargetClassLocked = targetClassId ? isClassLockedFn(targetClassId) : false;
  const targetClassObj = classes.find((c) => c.id === targetClassId);

  const handleCommitImport = () => {
    if (!targetClassId || validatedRows.length === 0) return;
    if (isTargetClassLocked) {
      onNotify(
        `Sổ điểm lớp ${targetClassObj?.name ?? targetClassId} đang bị khóa. Không thể nhập dữ liệu.`,
        'warn'
      );
      return;
    }
    const res = onImportCommit({
      classId: targetClassId,
      semester,
      templateType: importTemplateType,
      rows: validatedRows,
      duplicateStrategy,
    });
    if (!res.ok) {
      onNotify(res.error || 'Không thể nhập dữ liệu từ Excel.', 'warn');
      return;
    }
    onNotify(
      `Đã thêm ${res.addedCount} HS, cập nhật ${res.updatedCount} HS, bỏ qua ${res.skippedCount} dòng lỗi/trùng (Lớp ${targetClassObj?.name ?? targetClassId}).`
    );
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4">
      <div className="w-full max-w-5xl max-h-[90vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        {/* Header modal + 2 tab Xuất / Nhập */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/80 dark:bg-slate-950/50">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
              <FileSpreadsheet className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Xuất mẫu Excel theo lớp &amp; Nhập nhanh dữ liệu (.xlsx / .xls)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Module Danh sách &amp; Sổ điểm Thông tư 27 · Học kỳ {semester}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5">
              <button
                type="button"
                onClick={() => setMode('export')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'export'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                <Download className="h-3.5 w-3.5" />
                Xuất mẫu Excel
              </button>
              <button
                type="button"
                onClick={() => setMode('import')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'import'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                <Upload className="h-3.5 w-3.5" />
                Nhập từ Excel
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng hộp thoại"
              className="rounded-md p-1.5 text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Nội dung chính */}
        <div className="flex-1 overflow-y-auto p-5 text-xs">
          {mode === 'export' ? (
            <div className="space-y-5">
              {/* 1. Chọn loại mẫu */}
              <div>
                <div className="font-semibold text-slate-800 dark:text-slate-200 mb-2">
                  1. Chọn loại biểu mẫu Excel (.xlsx)
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setExportTemplateType('roster');
                      if (!sheetProtectionTouched) {
                        setDisableSheetProtection(true);
                      }
                    }}
                    className={`text-left rounded-lg border p-3.5 transition-colors ${
                      exportTemplateType === 'roster'
                        ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        Mẫu 1 – Danh sách lớp
                      </span>
                      <span className="rounded px-1.5 py-0.5 text-[10px] font-mono bg-sky-100 dark:bg-sky-900/50 text-sky-800 dark:text-sky-300">
                        7 cột
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                      STT | Mã HS | Họ và tên | Ngày sinh (DD/MM/YYYY) | Giới tính (Nam/Nữ) | Trạng thái | Ghi chú
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setExportTemplateType('gradebook');
                      if (!sheetProtectionTouched) {
                        setDisableSheetProtection(false);
                      }
                    }}
                    className={`text-left rounded-lg border p-3.5 transition-colors ${
                      exportTemplateType === 'gradebook'
                        ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        Mẫu 2 – Bảng điểm &amp; Đánh giá Thông tư 27
                      </span>
                      <span className="rounded px-1.5 py-0.5 text-[10px] font-mono bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300">
                        9 cột
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                      STT | Mã HS | Họ và tên | Điểm Thường xuyên | Điểm TB Game | Điểm Quá trình | Điểm Kiểm tra cuối kỳ | Mức đạt được (T/H/C) | Nhận xét học bạ
                    </p>
                  </button>
                </div>
              </div>

              {/* 2. Chọn phạm vi lớp */}
              <div>
                <div className="font-semibold text-slate-800 dark:text-slate-200 mb-2">
                  2. Chọn phạm vi lớp xuất (mỗi lớp 1 worksheet riêng đặt tên theo tên lớp)
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 mb-3">
                  <label
                    className={`flex items-start gap-2 rounded-lg border p-3 cursor-pointer ${
                      exportScope === 'single'
                        ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/25'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <input
                      type="radio"
                      name="exportScope"
                      checked={exportScope === 'single'}
                      onChange={() => setExportScope('single')}
                      className="mt-0.5"
                    />
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        1 lớp đang mở
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {activeClass
                          ? `Lớp ${activeClass.name} (${campusMap.get(activeClass.campus_id) ?? activeClass.campus_id})`
                          : 'Chưa chọn lớp'}
                      </div>
                    </div>
                  </label>

                  <label
                    className={`flex items-start gap-2 rounded-lg border p-3 cursor-pointer ${
                      exportScope === 'selected'
                        ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/25'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <input
                      type="radio"
                      name="exportScope"
                      checked={exportScope === 'selected'}
                      onChange={() => setExportScope('selected')}
                      className="mt-0.5"
                    />
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        Nhiều lớp tùy chọn
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Đã chọn <span className="font-mono font-semibold">{selectedClassIds.length}</span> lớp
                      </div>
                    </div>
                  </label>

                  <label
                    className={`flex items-start gap-2 rounded-lg border p-3 cursor-pointer ${
                      exportScope === 'grade_or_campus'
                        ? 'border-blue-500 bg-blue-50/50 dark:bg-blue-950/25'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <input
                      type="radio"
                      name="exportScope"
                      checked={exportScope === 'grade_or_campus'}
                      onChange={() => setExportScope('grade_or_campus')}
                      className="mt-0.5"
                    />
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        Toàn bộ khối / phân hiệu
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Xuất hàng loạt mỗi lớp 1 sheet
                      </div>
                    </div>
                  </label>
                </div>

                {exportScope === 'selected' && (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                        Tích chọn các lớp cần xuất vào cùng 1 tệp Excel:
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedClassIds(classes.map((c) => c.id))}
                          className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
                        >
                          Chọn tất cả
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedClassIds([])}
                          className="text-[11px] font-medium text-slate-500 hover:underline"
                        >
                          Bỏ chọn
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-40 overflow-y-auto">
                      {classes.map((c) => {
                        const checked = selectedClassIds.includes(c.id);
                        const stCount = students.filter((s) => s.class_id === c.id).length;
                        return (
                          <label
                            key={c.id}
                            className={`flex items-center gap-2 rounded-md border px-2.5 py-2 cursor-pointer ${
                              checked
                                ? 'border-blue-500 bg-white dark:bg-slate-800'
                                : 'border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleMultiClass(c.id)}
                            />
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                                Lớp {c.name}{' '}
                                <span className="font-mono text-[10px] text-slate-400">
                                  ({stCount} HS)
                                </span>
                              </div>
                              <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                {campusMap.get(c.campus_id) ?? c.campus_id}
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                {exportScope === 'grade_or_campus' && (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Phân hiệu
                      </label>
                      <select
                        value={scopeCampusId}
                        onChange={(e) => setScopeCampusId(e.target.value)}
                        className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
                      >
                        <option value="all">Tất cả phân hiệu</option>
                        {campuses.map((cp) => (
                          <option key={cp.id} value={cp.id}>
                            {cp.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Khối lớp
                      </label>
                      <select
                        value={scopeGradeLevel}
                        onChange={(e) =>
                          setScopeGradeLevel(
                            e.target.value === 'all' ? 'all' : Number(e.target.value)
                          )
                        }
                        className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
                      >
                        <option value="all">Tất cả các khối</option>
                        {[1, 2, 3, 4, 5].map((g) => (
                          <option key={g} value={g}>
                            Khối {g}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </div>

              {/* 3. Tùy chọn nội dung & bảo vệ */}
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
                <div className="font-semibold text-slate-800 dark:text-slate-200">
                  3. Tùy chọn xuất file &amp; định dạng
                </div>
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeExistingData}
                    onChange={(e) => setIncludeExistingData(e.target.checked)}
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      Kèm dữ liệu hiện có của lớp
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Bỏ tích để xuất mẫu trống gồm 3 dòng thông tin đầu bảng, tiêu đề đóng băng và 1 dòng ví dụ hướng dẫn.
                    </div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={disableSheetProtection}
                    onChange={(e) => {
                      setDisableSheetProtection(e.target.checked);
                      setSheetProtectionTouched(true);
                    }}
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      Xuất file không khóa sheet (dễ copy/paste cả lớp)
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Mặc định bật cho mẫu danh sách lớp để copy/paste toàn bộ danh sách thoải mái không báo lỗi &quot;protected sheet&quot;. Bỏ tích nếu muốn khóa cột STT/Mã HS (vẫn mở khóa toàn bộ vùng nhập liệu &amp; dòng trống dự phòng).
                    </div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enableProtectionAndDropdowns}
                    onChange={(e) => setEnableProtectionAndDropdowns(e.target.checked)}
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      Thêm dropdown chọn Giới tính (Nam/Nữ), Trạng thái &amp; Mức TT27 (T/H/C), kiểm tra điểm 0–10
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Giữ nguyên Data Validation (danh sách chọn chuẩn và giới hạn điểm 0–10) ngay cả khi không khóa sheet.
                    </div>
                  </div>
                </label>
              </div>

              {/* Tóm tắt chuẩn bị xuất */}
              <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-3 flex flex-wrap items-center justify-between gap-3">
                <div className="text-[11px] text-emerald-900 dark:text-emerald-200">
                  Sẽ tạo <span className="font-mono font-bold">{exportTargetClasses.length}</span>{' '}
                  worksheet:{' '}
                  <span className="font-semibold">
                    {exportTargetClasses.map((c) => c.name).join(', ') || 'Chưa chọn lớp'}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={isExporting || exportTargetClasses.length === 0}
                  onClick={handleExport}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" />
                  {isExporting ? 'Đang tạo file Excel...' : 'Tải xuống file mẫu (.xlsx)'}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Vùng kéo thả / chọn tệp Excel */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  void handleFileChosen(e.dataTransfer.files?.[0]);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`rounded-lg border-2 border-dashed p-5 text-center cursor-pointer transition-colors ${
                  isDragging
                    ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30'
                    : 'border-slate-300 dark:border-slate-700 hover:border-blue-400 bg-slate-50/60 dark:bg-slate-950/40'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls"
                  onChange={(e) => {
                    void handleFileChosen(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
                <Upload className="h-6 w-6 mx-auto text-blue-600 dark:text-blue-400 mb-2" />
                <div className="font-semibold text-slate-800 dark:text-slate-100">
                  {isParsingFile
                    ? 'Đang phân tích tệp Excel...'
                    : parsedWorkbook
                      ? `Đã nạp: ${parsedWorkbook.fileName} (bấm để chọn tệp khác)`
                      : 'Kéo thả tệp Excel (.xlsx, .xls) vào đây hoặc bấm để chọn tệp'}
                </div>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Hỗ trợ tệp xuất từ mẫu của hệ thống hoặc bảng tính Excel chuẩn có cột Mã HS, Họ và tên.
                </p>
              </div>

              {parseError && (
                <div className="rounded-md border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3 text-rose-800 dark:text-rose-300 flex items-center gap-2">
                  <XCircle className="h-4 w-4 shrink-0" />
                  <span>{parseError}</span>
                </div>
              )}

              {parsedWorkbook && activeSheet && (
                <>
                  {/* Thiết lập ánh xạ Sheet -> Lớp & chiến lược trùng mã */}
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-3">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Worksheet trong tệp
                      </label>
                      <select
                        value={activeSheet.sheetName}
                        onChange={(e) => handleSelectSheet(e.target.value)}
                        className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
                      >
                        {parsedWorkbook.sheets.map((s) => (
                          <option key={s.sheetName} value={s.sheetName}>
                            {s.sheetName} ({s.rawRows.length} dòng)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Lớp đích nhận dữ liệu
                      </label>
                      <select
                        value={targetClassId}
                        onChange={(e) => setTargetClassId(e.target.value)}
                        className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
                      >
                        {classes.map((c) => (
                          <option key={c.id} value={c.id}>
                            Lớp {c.name} — {campusMap.get(c.campus_id) ?? c.campus_id}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Loại dữ liệu nhập
                      </label>
                      <select
                        value={importTemplateType}
                        onChange={(e) =>
                          setImportTemplateType(e.target.value as ExcelTemplateType)
                        }
                        className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
                      >
                        <option value="roster">Mẫu 1 – Danh sách lớp</option>
                        <option value="gradebook">Mẫu 2 – Bảng điểm &amp; TT27 ({semester})</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Khi trùng Mã HS trong lớp
                      </label>
                      <select
                        value={duplicateStrategy}
                        onChange={(e) =>
                          setDuplicateStrategy(e.target.value as DuplicateCodeStrategy)
                        }
                        className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
                      >
                        <option value="overwrite">Cập nhật ghi đè thông tin cũ</option>
                        <option value="skip">Bỏ qua dòng trùng</option>
                        <option value="only_new">Chỉ thêm học sinh mới</option>
                      </select>
                    </div>
                  </div>

                  {/* Cảnh báo khóa sổ điểm */}
                  {isTargetClassLocked && (
                    <div className="rounded-md border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3 text-rose-800 dark:text-rose-200 flex items-center gap-2.5">
                      <Lock className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                      <div>
                        <span className="font-semibold">
                          Sổ điểm Lớp {targetClassObj?.name} đang bị khóa (is_gradebook_locked = 1).
                        </span>{' '}
                        Không thể nhập hoặc ghi đè dữ liệu. Vui lòng mở khóa sổ điểm ở thanh trên trước khi thực hiện.
                      </div>
                    </div>
                  )}

                  {/* Thanh tóm tắt kết quả kiểm tra trước khi lưu */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2.5">
                    <div className="flex flex-wrap items-center gap-4 text-[11px]">
                      <span className="text-slate-600 dark:text-slate-300">
                        Tổng số dòng:{' '}
                        <strong className="font-mono tabular-nums">{summaryCounts.total}</strong>
                      </span>
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Mới hợp lệ:{' '}
                        <strong className="font-mono tabular-nums">{summaryCounts.validOnly}</strong>
                      </span>
                      <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Trùng mã / Cảnh báo:{' '}
                        <strong className="font-mono tabular-nums">{summaryCounts.warnings}</strong>
                      </span>
                      <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 font-medium">
                        <XCircle className="h-3.5 w-3.5" />
                        Dòng lỗi (sẽ bỏ qua):{' '}
                        <strong className="font-mono tabular-nums">{summaryCounts.errors}</strong>
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Dòng tiêu đề phát hiện: dòng {activeSheet.headerRowIndex}
                    </span>
                  </div>

                  {/* Bảng Xem trước & Kiểm tra dữ liệu */}
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-x-auto max-h-72">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                        <tr className="border-b border-slate-200 dark:border-slate-700">
                          <th className="py-2 px-2.5 text-center w-12">Dòng</th>
                          <th className="py-2 px-2.5 w-24">Mã HS</th>
                          <th className="py-2 px-2.5 min-w-[160px]">Họ và tên</th>
                          {importTemplateType === 'roster' ? (
                            <>
                              <th className="py-2 px-2.5 w-28">Ngày sinh</th>
                              <th className="py-2 px-2.5 w-20 text-center">Giới tính</th>
                              <th className="py-2 px-2.5 w-24">Trạng thái</th>
                              <th className="py-2 px-2.5 min-w-[140px]">Ghi chú</th>
                            </>
                          ) : (
                            <>
                              <th className="py-2 px-2.5 text-center w-14">TX</th>
                              <th className="py-2 px-2.5 text-center w-16">Game</th>
                              <th className="py-2 px-2.5 text-center w-14">QT</th>
                              <th className="py-2 px-2.5 text-center w-14">CK</th>
                              <th className="py-2 px-2.5 text-center w-14">TT27</th>
                              <th className="py-2 px-2.5 min-w-[160px]">Nhận xét học bạ</th>
                            </>
                          )}
                          <th className="py-2 px-2.5 min-w-[210px]">Kiểm tra hợp lệ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {validatedRows.length === 0 ? (
                          <tr>
                            <td
                              colSpan={importTemplateType === 'roster' ? 8 : 10}
                              className="py-6 text-center text-slate-500 dark:text-slate-400"
                            >
                              Không tìm thấy dòng dữ liệu nào trong sheet &quot;{activeSheet.sheetName}&quot;.
                            </td>
                          </tr>
                        ) : (
                          validatedRows.map((row, idx) => {
                            const rowBg =
                              row.severity === 'error'
                                ? 'bg-rose-50/80 dark:bg-rose-950/30'
                                : row.severity === 'warning'
                                  ? 'bg-amber-50/80 dark:bg-amber-950/25'
                                  : 'bg-white dark:bg-slate-900';

                            return (
                              <tr key={`${row.excelRowNumber}_${idx}`} className={rowBg}>
                                <td className="py-1.5 px-2.5 text-center font-mono tabular-nums text-slate-500">
                                  {row.excelRowNumber}
                                </td>
                                <td className="py-1.5 px-2.5 font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-100">
                                  {row.studentCode || '—'}
                                </td>
                                <td className="py-1.5 px-2.5 font-medium text-slate-900 dark:text-slate-100">
                                  {row.fullName || '—'}
                                </td>
                                {importTemplateType === 'roster' ? (
                                  <>
                                    <td className="py-1.5 px-2.5 font-mono tabular-nums">
                                      {row.dateOfBirth}
                                    </td>
                                    <td className="py-1.5 px-2.5 text-center">{row.gender}</td>
                                    <td className="py-1.5 px-2.5">
                                      {row.status === 'active'
                                        ? 'Đang học'
                                        : row.status === 'transferred'
                                          ? 'Chuyển đi'
                                          : 'Nghỉ'}
                                    </td>
                                    <td className="py-1.5 px-2.5 text-slate-600 dark:text-slate-300">
                                      {row.note || '—'}
                                    </td>
                                  </>
                                ) : (
                                  <>
                                    <td className="py-1.5 px-2.5 text-center font-mono tabular-nums">
                                      {row.regularScore !== null ? row.regularScore.toFixed(1) : '—'}
                                    </td>
                                    <td className="py-1.5 px-2.5 text-center font-mono tabular-nums">
                                      {row.gameScore !== null ? row.gameScore.toFixed(1) : '—'}
                                    </td>
                                    <td className="py-1.5 px-2.5 text-center font-mono tabular-nums">
                                      {row.processScore !== null ? row.processScore.toFixed(1) : '—'}
                                    </td>
                                    <td className="py-1.5 px-2.5 text-center font-mono tabular-nums">
                                      {row.examScore !== null ? row.examScore.toFixed(1) : '—'}
                                    </td>
                                    <td className="py-1.5 px-2.5 text-center font-bold">
                                      {row.ratingTt27 ?? 'Tự tính'}
                                    </td>
                                    <td className="py-1.5 px-2.5 text-slate-600 dark:text-slate-300">
                                      {row.teacherComment || '—'}
                                    </td>
                                  </>
                                )}
                                <td className="py-1.5 px-2.5 text-[11px]">
                                  {row.errors.length > 0 ? (
                                    <div className="text-rose-700 dark:text-rose-300 font-medium">
                                      {row.errors.join(' · ')}
                                    </div>
                                  ) : row.warnings.length > 0 ? (
                                    <div className="text-amber-700 dark:text-amber-300 font-medium">
                                      {row.warnings.join(' · ')}
                                    </div>
                                  ) : (
                                    <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                                      Hợp lệ (Thêm mới)
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Nút xác nhận nhập */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Dữ liệu hợp lệ sẽ được lưu ngay vào SQLite cục bộ và đồng bộ tới Sơ đồ phòng máy qua EventBus.
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={onClose}
                        className="rounded-md border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                      >
                        Hủy
                      </button>
                      <button
                        type="button"
                        disabled={
                          isTargetClassLocked ||
                          !targetClassId ||
                          summaryCounts.importable === 0
                        }
                        onClick={handleCommitImport}
                        className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        Xác nhận nhập ({summaryCounts.importable} dòng)
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
