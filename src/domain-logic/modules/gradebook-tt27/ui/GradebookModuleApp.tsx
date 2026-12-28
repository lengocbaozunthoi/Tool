import React, { useEffect, useMemo, useState } from 'react';
import { eventBus } from '../../../../core/event-bus/EventBus';
import { resetAllMockAndSessionData } from '../../../../core/storage-sqlite/cleanDataReset';
import { useGradebookStore } from '../logic/gradebookLogic';
import { ExcelTemplateType } from '../services/excelTemplate.service';
import {
  buildBackupZipBlob,
  buildExcelXlsxBlob,
  triggerBlobDownload,
} from '../services/zipAndExcelExport';
import {
  GradebookStudentRow,
  GradeEntryRow,
  SemesterCode,
} from '../state/types';
import { ExcelImportExportModal } from './ExcelImportExportModal';
import { FilterHeaderBar, GradebookTabId } from './FilterHeaderBar';
import { GradebookErrorBoundary } from './GradebookErrorBoundary';
import {
  AddClassModal,
  AddStudentModal,
  CalculationConfigModal,
  CampusManagementModal,
  QuickImportModal,
  TransferStudentModal,
} from './GradebookModals';
import { GradeMatrixTab } from './GradeMatrixTab';
import { ReportCardExportTab } from './ReportCardExportTab';
import { StudentsTab } from './StudentsTab';

const GradebookModuleContent: React.FC = () => {
  const { state, campuses, auditLogs, actions } = useGradebookStore();

  const [selectedCampusId, setSelectedCampusId] = useState<string>(
    state.activeSession.campusId || campuses[0]?.id || 'campus_default'
  );
  const [selectedGradeLevel, setSelectedGradeLevel] = useState<number | 'all'>('all');
  const [selectedSchoolYear, setSelectedSchoolYear] = useState<string>(
    state.activeSession.schoolYear || '2026-2027'
  );
  const [selectedClassId, setSelectedClassId] = useState<string>(
    state.activeSession.classId || state.classes[0]?.id || ''
  );
  const [selectedSemester, setSelectedSemester] = useState<SemesterCode>('HK1');
  const [activeTab, setActiveTab] = useState<GradebookTabId>('students');
  const [toast, setToast] = useState<{ type: 'ok' | 'warn'; text: string } | null>(null);

  // Modals
  const [showAddClass, setShowAddClass] = useState(false);
  const [showAddStudent, setShowAddStudent] = useState(false);
  const [showQuickImport, setShowQuickImport] = useState(false);
  const [transferTargetStudent, setTransferTargetStudent] = useState<
    GradebookStudentRow | undefined
  >(undefined);
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [showCampusModal, setShowCampusModal] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [excelModalState, setExcelModalState] = useState<{
    mode: 'export' | 'import';
    templateType: ExcelTemplateType;
  } | null>(null);

  const showToast = (text: string, type: 'ok' | 'warn' = 'ok') => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3600);
  };

  // Đồng bộ khi classroom-seating hoặc hệ thống đổi lớp/phân hiệu qua EventBus
  useEffect(() => {
    if (state.activeSession.campusId && campuses.some((c) => c.id === state.activeSession.campusId)) {
      setSelectedCampusId(state.activeSession.campusId);
    }
    if (!state.activeSession.classId) {
      setSelectedClassId('');
    } else if (state.classes.some((c) => c.id === state.activeSession.classId)) {
      setSelectedClassId(state.activeSession.classId);
    }
  }, [state.activeSession.campusId, state.activeSession.classId, campuses, state.classes]);

  const schoolYears = useMemo(() => {
    const years = Array.from(new Set(state.classes.map((c) => c.school_year)));
    return years.length > 0 ? years : ['2026-2027'];
  }, [state.classes]);

  const gradeLevels = useMemo(() => {
    const levels = Array.from(
      new Set(
        state.classes
          .filter((c) => c.campus_id === selectedCampusId)
          .map((c) => c.grade_level)
      )
    ).sort((a, b) => a - b);
    return levels.length > 0 ? levels : [4, 5];
  }, [state.classes, selectedCampusId]);

  const filteredClasses = useMemo(() => {
    return state.classes.filter((c) => {
      if (c.campus_id !== selectedCampusId) return false;
      if (selectedGradeLevel !== 'all' && c.grade_level !== selectedGradeLevel) return false;
      if (selectedSchoolYear && c.school_year !== selectedSchoolYear) return false;
      return true;
    });
  }, [state.classes, selectedCampusId, selectedGradeLevel, selectedSchoolYear]);

  const activeClass = useMemo(() => {
    return (
      filteredClasses.find((c) => c.id === selectedClassId) ??
      filteredClasses[0] ??
      state.classes.find((c) => c.campus_id === selectedCampusId)
    );
  }, [filteredClasses, selectedClassId, state.classes, selectedCampusId]);

  const activeClassId = activeClass?.id ?? '';
  const isLocked = activeClassId ? actions.isClassLocked(activeClassId) : false;

  useEffect(() => {
    if (activeClassId) {
      actions.ensureSemesterInitialized(activeClassId, selectedSemester);
    }
  }, [activeClassId, selectedSemester, actions]);

  const classStudents = useMemo(
    () => state.students.filter((s) => s.class_id === activeClassId),
    [state.students, activeClassId]
  );

  const classColumns = useMemo(
    () =>
      state.grade_columns.filter(
        (c) => c.class_id === activeClassId && c.semester === selectedSemester
      ),
    [state.grade_columns, activeClassId, selectedSemester]
  );

  const entriesByKey = useMemo(() => {
    const map: Record<string, GradeEntryRow> = {};
    for (const e of state.grade_entries) {
      map[`${e.column_id}:${e.student_id}`] = e;
    }
    return map;
  }, [state.grade_entries]);

  const classResults = useMemo(
    () => state.learning_results.filter((r) => r.class_id === activeClassId),
    [state.learning_results, activeClassId]
  );

  const classReportCards = useMemo(
    () =>
      state.tt27_report_cards.filter(
        (r) => r.class_id === activeClassId && r.semester === selectedSemester
      ),
    [state.tt27_report_cards, activeClassId, selectedSemester]
  );

  const handleSelectCampus = (campusId: string) => {
    setSelectedCampusId(campusId);
    setSelectedGradeLevel('all');
    const firstClass = state.classes.find((c) => c.campus_id === campusId);
    const nextClassId = firstClass?.id ?? '';
    setSelectedClassId(nextClassId);
    actions.setActiveSession({
      campusId,
      classId: nextClassId,
      schoolYear: firstClass?.school_year ?? selectedSchoolYear,
    });
  };

  const handleSelectClass = (classId: string) => {
    setSelectedClassId(classId);
    const targetCls = state.classes.find((c) => c.id === classId);
    actions.setActiveSession({
      campusId: targetCls?.campus_id ?? selectedCampusId,
      classId,
      schoolYear: targetCls?.school_year ?? selectedSchoolYear,
    });
  };

  const handleToggleLock = () => {
    if (!activeClassId) return;
    const locked = actions.toggleClassLock(activeClassId);
    showToast(
      locked
        ? `Đã khóa sổ điểm Lớp ${activeClass?.name}. Toàn bộ chức năng chỉnh sửa đã chuyển sang chỉ đọc.`
        : `Đã mở khóa sổ điểm Lớp ${activeClass?.name}.`,
      locked ? 'warn' : 'ok'
    );
  };

  const handleSyncNewScores = () => {
    if (!activeClassId) return;
    const res = actions.syncAllResultsForClass(activeClassId, selectedSemester);
    showToast(res.message, res.ok ? 'ok' : 'warn');
  };

  const handleSimulateActivitySync = () => {
    const active = classStudents.filter((s) => s.status === 'active');
    if (active.length === 0) return;

    const sampleItems = active.slice(0, 4).map((st, i) => {
      const acc = Math.max(55, Math.min(98, 95 - i * 8));
      return {
        studentId: st.id,
        machineId: `m_0${i + 1}`,
        rawScore: acc,
        maxRawScore: 100,
        accuracyPct: acc,
        streakMax: 6 - i,
        durationSec: 75 + i * 15,
      };
    });

    eventBus.emit({
      fromModule: 'activities-hub',
      toModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'activity.score_submitted',
      payload: {
        classId: activeClassId,
        sessionId: `sess_sim_${Date.now().toString(36)}`,
        sourceId: 'game_puzzle_tin_hoc',
        title: 'Trò chơi ghép hình — Thuật toán & Phần cứng',
        semester: selectedSemester,
        maxRawScore: 100,
        items: sampleItems,
      },
    });
    showToast(
      `Đã nhận sự kiện activity.score_submitted (${sampleItems.length} học sinh). Ô tự chỉnh tay được giữ nguyên!`
    );
  };

  const handleSimulateExamSync = () => {
    const active = classStudents.filter((s) => s.status === 'active');
    if (active.length === 0) return;

    const sampleItems = active.slice(0, 4).map((st, i) => ({
      studentId: st.id,
      machineId: `m_0${i + 1}`,
      score: Math.max(5.0, 9.5 - i * 1.0),
      maxScore: 10,
      durationSec: 420 + i * 35,
      isOfficial: true,
    }));

    eventBus.emit({
      fromModule: 'quiz-exam',
      toModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'exam.result_submitted',
      payload: {
        classId: activeClassId,
        sessionId: `sess_exam_${Date.now().toString(36)}`,
        sourceId: `exam_${selectedSemester}_${activeClassId}`,
        title: `Kiểm tra định kỳ ${selectedSemester} — Lớp ${activeClass?.name}`,
        semester: selectedSemester,
        isOfficial: true,
        items: sampleItems,
      },
    });
    showToast(
      `Đã nhận sự kiện exam.result_submitted (${sampleItems.length} bài thi chính thức).`
    );
  };

  const handleExportExcel = () => {
    if (!activeClass) return;
    const campusName =
      campuses.find((c) => c.id === activeClass.campus_id)?.name ?? activeClass.campus_id;
    const reportMap = new Map(classReportCards.map((r) => [r.student_id, r]));
    const reportRows = [...classStudents]
      .filter((s) => s.status === 'active')
      .sort((a, b) => a.order_index - b.order_index)
      .map((st) => ({
        student: st,
        reportCard: reportMap.get(st.id) ?? {
          id: `rc_${st.id}`,
          class_id: activeClass.id,
          student_id: st.id,
          semester: selectedSemester,
          avg_regular: null,
          avg_game: null,
          avg_process: null,
          exam_score: null,
          final_rating_tt27: 'H' as const,
          teacher_comment: st.note_tt27,
          is_finalized: 0 as const,
          updated_at: st.updated_at,
        },
        statusLabel: 'Đang học',
      }));

    const blob = buildExcelXlsxBlob({
      classInfo: activeClass,
      campusName,
      semester: selectedSemester,
      reportRows,
      columns: classColumns,
      entriesByKey,
    });
    const safeClass = activeClass.name.replace(/\s+/g, '_');
    triggerBlobDownload(
      blob,
      `Hoc_ba_TT27_Lop_${safeClass}_${selectedSemester}_${activeClass.school_year}.xlsx`
    );
    showToast('Đã xuất tệp Excel (.xlsx) chuẩn 2 sheet thành công.');
  };

  const handleBackupZip = () => {
    if (!activeClass) return;
    const campusName =
      campuses.find((c) => c.id === activeClass.campus_id)?.name ?? activeClass.campus_id;
    const reportMap = new Map(classReportCards.map((r) => [r.student_id, r]));
    const reportRows = [...classStudents]
      .filter((s) => s.status === 'active')
      .sort((a, b) => a.order_index - b.order_index)
      .map((st) => ({
        student: st,
        reportCard: reportMap.get(st.id) ?? {
          id: `rc_${st.id}`,
          class_id: activeClass.id,
          student_id: st.id,
          semester: selectedSemester,
          avg_regular: null,
          avg_game: null,
          avg_process: null,
          exam_score: null,
          final_rating_tt27: 'H' as const,
          teacher_comment: st.note_tt27,
          is_finalized: 0 as const,
          updated_at: st.updated_at,
        },
        statusLabel: 'Đang học',
      }));

    const blob = buildBackupZipBlob({
      classInfo: activeClass,
      campusName,
      semester: selectedSemester,
      dbState: state,
      reportRows,
    });
    const dateStamp = new Date().toISOString().slice(0, 10);
    triggerBlobDownload(
      blob,
      `Sao_luu_So_diem_TT27_${activeClass.name.replace(/\s+/g, '_')}_${dateStamp}.zip`
    );
    showToast('Đã tạo và tải xuống gói sao lưu (.zip) toàn bộ dữ liệu sổ điểm.');
  };

  return (
    <div className="space-y-4">
      <FilterHeaderBar
        campuses={campuses}
        selectedCampusId={selectedCampusId}
        onSelectCampus={handleSelectCampus}
        gradeLevels={gradeLevels}
        selectedGradeLevel={selectedGradeLevel}
        onSelectGradeLevel={setSelectedGradeLevel}
        classes={filteredClasses}
        selectedClassId={activeClassId}
        onSelectClass={handleSelectClass}
        schoolYears={schoolYears}
        selectedSchoolYear={selectedSchoolYear}
        onSelectSchoolYear={setSelectedSchoolYear}
        selectedSemester={selectedSemester}
        onSelectSemester={setSelectedSemester}
        activeClass={activeClass}
        studentCount={classStudents.filter((s) => s.status === 'active').length}
        isLocked={isLocked}
        onToggleLock={handleToggleLock}
        onSyncNewScores={handleSyncNewScores}
        onOpenConfig={() => setShowConfigModal(true)}
        onOpenCampusManager={() => setShowCampusModal(true)}
        onRequestResetData={() => setShowResetConfirm(true)}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
      />

      {toast && (
        <div
          className={`rounded-md border px-3.5 py-2 text-xs font-medium ${
            toast.type === 'warn'
              ? 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
              : 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
          }`}
        >
          {toast.text}
        </div>
      )}

      {activeTab === 'students' && (
        <StudentsTab
          campuses={campuses}
          classes={state.classes}
          activeClass={activeClass}
          students={classStudents}
          isLocked={isLocked}
          onUpdateStudent={(studentId, patch) => {
            const res = actions.updateStudent(studentId, patch);
            if (!res.ok && res.error) showToast(res.error, 'warn');
          }}
          onDeleteStudent={(studentId) => {
            const res = actions.deleteStudent(studentId);
            if (res.ok) showToast('Đã xóa học sinh khỏi danh sách lớp.');
            else if (res.error) showToast(res.error, 'warn');
          }}
          onOpenAddClass={() => setShowAddClass(true)}
          onOpenAddStudent={() => setShowAddStudent(true)}
          onOpenQuickImport={() => setShowQuickImport(true)}
          onOpenExcelExport={() =>
            setExcelModalState({ mode: 'export', templateType: 'roster' })
          }
          onOpenExcelImport={() =>
            setExcelModalState({ mode: 'import', templateType: 'roster' })
          }
          onOpenTransferModal={(student) => {
            setTransferTargetStudent(student);
            setShowTransferModal(true);
          }}
          onSyncToSeating={() => {
            const res = actions.syncRosterToSeating(activeClassId);
            showToast(res.message);
          }}
        />
      )}

      {activeTab === 'gradebook' && (
        <GradeMatrixTab
          classId={activeClassId}
          semester={selectedSemester}
          students={classStudents}
          columns={classColumns}
          entriesByKey={entriesByKey}
          learningResults={classResults}
          config={state.config}
          isLocked={isLocked}
          onUpdateEntry={(params) => {
            const res = actions.updateGradeEntry({
              classId: activeClassId,
              semester: selectedSemester,
              ...params,
            });
            if (!res.ok && res.error) showToast(res.error, 'warn');
          }}
          onAddRegularColumn={(title) => {
            const res = actions.addGradeColumn({
              classId: activeClassId,
              semester: selectedSemester,
              category: 'regular',
              title,
            });
            if (res.ok) showToast(`Đã thêm cột "${title}".`);
            else if (res.error) showToast(res.error, 'warn');
          }}
          onSimulateActivitySync={handleSimulateActivitySync}
          onSimulateExamSync={handleSimulateExamSync}
          onOpenExcelExport={() =>
            setExcelModalState({ mode: 'export', templateType: 'gradebook' })
          }
          onOpenExcelImport={() =>
            setExcelModalState({ mode: 'import', templateType: 'gradebook' })
          }
        />
      )}

      {activeTab === 'report' && (
        <ReportCardExportTab
          activeClass={activeClass}
          semester={selectedSemester}
          students={classStudents}
          reportCards={classReportCards}
          auditLogs={auditLogs}
          isLocked={isLocked}
          onUpdateReportCard={(studentId, patch) => {
            const res = actions.updateReportCard(
              activeClassId,
              studentId,
              selectedSemester,
              patch
            );
            if (!res.ok && res.error) showToast(res.error, 'warn');
          }}
          onSuggestComments={() => {
            const res = actions.generateSuggestedComments(
              activeClassId,
              selectedSemester,
              true
            );
            if (res.ok) {
              showToast(`Đã tự động gợi ý nhận xét Thông tư 27 cho ${res.updatedCount} học sinh.`);
            } else if (res.error) {
              showToast(res.error, 'warn');
            }
          }}
          onFinalizeAll={(finalized) => {
            const res = actions.finalizeReportCards(
              activeClassId,
              selectedSemester,
              finalized
            );
            if (res.ok) {
              showToast(
                finalized
                  ? 'Đã chốt học bạ Thông tư 27 cho cả lớp.'
                  : 'Đã mở chốt học bạ để tiếp tục chỉnh sửa.'
              );
            } else if (res.error) {
              showToast(res.error, 'warn');
            }
          }}
          onExportExcel={handleExportExcel}
          onBackupZip={handleBackupZip}
        />
      )}

      {/* Modals */}
      {showAddClass && (
        <AddClassModal
          campuses={campuses}
          defaultCampusId={selectedCampusId}
          defaultSchoolYear={selectedSchoolYear}
          onClose={() => setShowAddClass(false)}
          onSubmit={(data) => {
            const res = actions.addClass(data);
            if (res.ok && res.classRow) {
              setSelectedCampusId(res.classRow.campus_id);
              setSelectedGradeLevel('all');
              setSelectedSchoolYear(res.classRow.school_year);
              setSelectedClassId(res.classRow.id);
              setShowAddClass(false);
              showToast(`Đã tạo Lớp ${res.classRow.name} thành công.`);
            } else if (res.error) {
              showToast(res.error, 'warn');
            }
          }}
        />
      )}

      {showAddStudent && activeClass && (
        <AddStudentModal
          activeClass={activeClass}
          nextIndex={classStudents.length + 1}
          onClose={() => setShowAddStudent(false)}
          onSubmit={(data) => {
            const res = actions.addStudent({
              classId: activeClass.id,
              ...data,
            });
            if (res.ok) {
              setShowAddStudent(false);
              showToast(`Đã thêm học sinh ${data.fullName} vào Lớp ${activeClass.name}.`);
            } else if (res.error) {
              showToast(res.error, 'warn');
            }
          }}
        />
      )}

      {showQuickImport && activeClass && (
        <QuickImportModal
          activeClass={activeClass}
          startOrder={classStudents.length + 1}
          onClose={() => setShowQuickImport(false)}
          onConfirmImport={(items) => {
            const res = actions.importStudentsBatch(activeClass.id, items);
            if (res.ok) {
              setShowQuickImport(false);
              showToast(`Đã nhập nhanh ${res.addedCount} học sinh vào Lớp ${activeClass.name}.`);
            } else if (res.error) {
              showToast(res.error, 'warn');
            }
          }}
        />
      )}

      {showTransferModal && activeClass && (
        <TransferStudentModal
          campuses={campuses}
          classes={state.classes}
          studentsInCurrentClass={classStudents}
          initialStudent={transferTargetStudent}
          currentClassId={activeClass.id}
          onClose={() => setShowTransferModal(false)}
          onConfirmTransfer={(studentId, targetClassId) => {
            const res = actions.transferStudent(studentId, targetClassId);
            if (res.ok) {
              setShowTransferModal(false);
              showToast('Đã chuyển lớp và đồng bộ sang sơ đồ ghế.');
            } else if (res.error) {
              showToast(res.error, 'warn');
            }
          }}
        />
      )}

      {showConfigModal && (
        <CalculationConfigModal
          config={state.config}
          isLocked={isLocked}
          onClose={() => setShowConfigModal(false)}
          onSave={(nextConfig) => {
            const res = actions.updateCalculationConfig(
              nextConfig,
              activeClassId,
              selectedSemester
            );
            setShowConfigModal(false);
            showToast(
              res.ok
                ? 'Đã lưu cấu hình công thức và tính lại bảng điểm Thông tư 27.'
                : res.error ?? 'Không thể lưu cấu hình.',
              res.ok ? 'ok' : 'warn'
            );
          }}
        />
      )}

      {showCampusModal && (
        <CampusManagementModal
          campuses={campuses}
          activeCampusId={selectedCampusId}
          getUsageCounts={(campusId) => actions.getCampusUsageCounts(campusId)}
          onCreateCampus={(input) => actions.createCampus(input)}
          onUpdateCampus={(campusId, patch) => actions.updateCampus(campusId, patch)}
          onDeleteCampus={(campusId) => actions.deleteCampus(campusId)}
          onLoadSampleData={() => {
            const res = actions.loadTwoCampusSampleData();
            if (res.ok) showToast(res.message, 'ok');
            return res;
          }}
          onSelectCampus={(campusId) => handleSelectCampus(campusId)}
          onClose={() => setShowCampusModal(false)}
        />
      )}

      {excelModalState && (
        <ExcelImportExportModal
          initialMode={excelModalState.mode}
          initialTemplateType={excelModalState.templateType}
          campuses={campuses}
          classes={state.classes}
          activeClass={activeClass}
          selectedCampusId={selectedCampusId}
          selectedGradeLevel={selectedGradeLevel}
          students={state.students}
          reportCards={state.tt27_report_cards}
          semester={selectedSemester}
          isClassLockedFn={(cId) => actions.isClassLocked(cId)}
          onClose={() => setExcelModalState(null)}
          onImportCommit={(params) => actions.importFromExcelValidatedRows(params)}
          onNotify={(text, type) => showToast(text, type)}
        />
      )}

      {showResetConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Xóa dữ liệu mẫu / Đặt lại toàn bộ dữ liệu sạch
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Thao tác này sẽ xóa toàn bộ lớp học, danh sách học sinh, bảng điểm, sơ đồ ghế và máy trạm cũ đang lưu trong bộ nhớ trình duyệt để đưa hệ thống về trạng thái trống hoàn toàn.
            </p>
            <div className="flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setShowResetConfirm(false)}
                className="rounded-md border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-medium text-slate-700 dark:text-slate-200"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => {
                  resetAllMockAndSessionData('gradebook-tt27');
                  setSelectedClassId('');
                  setShowResetConfirm(false);
                  showToast('Đã xóa sạch dữ liệu cũ và đưa hệ thống về trạng thái trống.', 'ok');
                }}
                className="rounded-md bg-rose-600 px-3.5 py-1.5 font-semibold text-white hover:bg-rose-700"
              >
                Xác nhận xóa sạch
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const GradebookModuleApp: React.FC = () => (
  <GradebookErrorBoundary>
    <GradebookModuleContent />
  </GradebookErrorBoundary>
);
