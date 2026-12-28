import { eventBus } from '../../../../core/event-bus/EventBus';
import { permissionAuth } from '../../../../core/permission-auth/PermissionAuth';
import { sqliteStorage } from '../../../../core/storage-sqlite/SqliteStorage';
import { CampusRow, ClassRow, MachineRow, StudentRow } from '../../../../core/types';
import { browserLanBridgeClient } from '../../../../network-connector/lan-bridge/browserLanBridgeClient';
import {
  aggregateGameScores,
  computeProcessScore,
  computeTt27Summary,
  generateTt27CommentSuggestion,
  mapScoreToTt27,
  normalizeActivityScore,
  round1,
  selectOfficialExamScore,
} from '../services/gradeCalculator';
import {
  DuplicateCodeStrategy,
  ExcelTemplateType,
  ValidatedExcelRow,
} from '../services/excelTemplate.service';
import { ParsedStudentImportItem } from '../services/zipAndExcelExport';
import {
  createCleanGradebookDatabase,
  createDefaultColumnsForClass,
} from './seedData';
import {
  ActiveSessionContext,
  ActivityScoreSubmittedPayload,
  ExamResultSubmittedPayload,
  GradebookCalculationConfig,
  GradebookClassRow,
  GradebookDatabaseState,
  GradebookLearningResultRow,
  GradebookStudentRow,
  GradeColumnCategory,
  GradeColumnRow,
  GradeEntryRow,
  SemesterCode,
  StudentGender,
  StudentStatus,
  Tt27Rating,
  Tt27ReportCardRow,
} from './types';

const STORAGE_KEY = 'lab_system_gradebook_tt27_v2';
const CLEAN_MIGRATION_FLAG = 'dclab_clean_gb_v1';

const LEGACY_SEED_CLASS_IDS = new Set([
  'cls_4a10',
  'cls_5a_cs1',
  'cls_5a',
  'cls_5b',
  'cls_4a',
  'cls_4a_sub',
]);
const LEGACY_SEED_STUDENT_IDS = new Set([
  'st_4a10_hs01',
  'st_4a10_hs02',
  'st_4a10_hs03',
  'st_4a10_hs04',
  'st_4a10_hs05',
  'st_5a_cs1_hs501',
  'st_5a_cs1_hs502',
  'st_5a_cs1_hs503',
  'st_01',
  'st_02',
  'st_03',
  'st_04',
  'st_05',
  'st_06',
  'st_07',
  'st_08',
  'st_4a_01',
  'st_4a_02',
  'st_4a_03',
  'st_4a_04',
]);

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

class GradebookModuleStore {
  private state: GradebookDatabaseState;
  private listeners: Set<() => void> = new Set();
  private initializedEvents = false;

  constructor() {
    this.state = this.load();
    this.syncCoreClassesAndStudents();
    this.registerEventBusHandlers();
  }

  private load(): GradebookDatabaseState {
    const clean = createCleanGradebookDatabase();
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as GradebookDatabaseState;
        if (parsed && Array.isArray(parsed.classes) && Array.isArray(parsed.students)) {
          const needsCleanMigration = !window.localStorage.getItem(CLEAN_MIGRATION_FLAG);
          if (needsCleanMigration) {
            const classes = parsed.classes.filter((c) => !LEGACY_SEED_CLASS_IDS.has(c.id));
            const validClassIds = new Set(classes.map((c) => c.id));
            const students = parsed.students.filter(
              (s) =>
                !LEGACY_SEED_STUDENT_IDS.has(s.id) &&
                !LEGACY_SEED_CLASS_IDS.has(s.class_id) &&
                validClassIds.has(s.class_id)
            );
            const validStudentIds = new Set(students.map((s) => s.id));
            const grade_columns = (parsed.grade_columns ?? []).filter(
              (col) => validClassIds.has(col.class_id)
            );
            const validColIds = new Set(grade_columns.map((c) => c.id));
            const grade_entries = (parsed.grade_entries ?? []).filter(
              (ent) => validColIds.has(ent.column_id) && validStudentIds.has(ent.student_id)
            );
            const tt27_report_cards = (parsed.tt27_report_cards ?? []).filter(
              (rc) => validClassIds.has(rc.class_id) && validStudentIds.has(rc.student_id)
            );
            const learning_results = (parsed.learning_results ?? []).filter(
              (lr) => validClassIds.has(lr.class_id) && validStudentIds.has(lr.student_id)
            );

            const activeCls =
              classes.find((c) => c.id === parsed.activeSession?.classId) ?? classes[0];
            const campuses = sqliteStorage.getAll('campuses');
            const defaultCampusId = campuses[0]?.id ?? 'campus_default';

            const cleanedState: GradebookDatabaseState = {
              ...clean,
              classes,
              students,
              grade_columns,
              grade_entries,
              tt27_report_cards,
              learning_results,
              config: parsed.config ?? clean.config,
              activeSession: {
                campusId: activeCls?.campus_id ?? defaultCampusId,
                classId: activeCls?.id ?? '',
                sessionId: activeCls ? parsed.activeSession?.sessionId || '' : '',
                schoolYear: activeCls?.school_year ?? clean.activeSession.schoolYear,
              },
            };
            window.localStorage.setItem(CLEAN_MIGRATION_FLAG, '1');
            this.persist(cleanedState);
            return cleanedState;
          }
          return parsed;
        }
      }
    } catch {
      // Dùng dữ liệu sạch mặc định nếu chưa có dữ liệu hoặc lỗi parse
    }
    try {
      window.localStorage.setItem(CLEAN_MIGRATION_FLAG, '1');
    } catch {
      // Bỏ qua
    }
    this.persist(clean);
    return clean;
  }

  private persist(next: GradebookDatabaseState): void {
    this.state = next;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Bỏ qua nếu trình duyệt giới hạn storage
    }
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getState(): GradebookDatabaseState {
    return this.state;
  }

  isClassLocked(classId: string): boolean {
    const cls = this.state.classes.find((c) => c.id === classId);
    return cls?.is_gradebook_locked === 1 || permissionAuth.getSession().gradebookLocked;
  }

  private appendAuditLog(action: string, detail: string): void {
    const actor = permissionAuth.getSession().displayName;
    sqliteStorage.insert('module_audit_logs', {
      id: makeId('log'),
      moduleId: 'gradebook-tt27',
      action,
      actor,
      detail,
      createdAt: new Date().toISOString(),
    });
  }

  /**
   * Đồng bộ lớp & danh sách học sinh sang SqliteStorage lõi để classroom-seating luôn nhận đủ dữ liệu qua DB chuẩn.
   */
  private syncCoreClassesAndStudents(): void {
    const coreClasses: ClassRow[] = this.state.classes.map((c) => ({
      id: c.id,
      campusId: c.campus_id,
      name: c.name,
      grade: c.grade_level,
      academicYear: c.school_year,
      homeroomTeacher: c.homeroom_teacher,
      isActiveSession: c.id === this.state.activeSession.classId,
    }));
    sqliteStorage.replaceTable('classes', coreClasses);

    const existingCoreStudents = sqliteStorage.getAll('students');
    const classMap = new Map(this.state.classes.map((c) => [c.id, c]));
    const reportMap = new Map<string, Tt27ReportCardRow>();
    for (const rc of this.state.tt27_report_cards) {
      if (rc.semester === 'HK1' || !reportMap.has(rc.student_id)) {
        reportMap.set(rc.student_id, rc);
      }
    }

    const coreStudents: StudentRow[] = this.state.students
      .filter((s) => s.status === 'active')
      .map((s) => {
        const cls = classMap.get(s.class_id);
        const rc = reportMap.get(s.id);
        const prev = existingCoreStudents.find((e) => e.id === s.id);
        const avg =
          rc?.exam_score ??
          rc?.avg_regular ??
          rc?.avg_game ??
          prev?.averageScore ??
          0;
        return {
          id: s.id,
          studentCode: s.student_code,
          fullName: s.full_name,
          classId: s.class_id,
          campusId: cls?.campus_id ?? prev?.campusId ?? 'campus_default',
          tt27Level: rc?.final_rating_tt27 ?? prev?.tt27Level ?? 'H',
          averageScore: avg,
          teacherComment: rc?.teacher_comment || s.note_tt27 || prev?.teacherComment || '',
        };
      });

    sqliteStorage.replaceTable('students', coreStudents);
  }

  /**
   * Đăng ký các bộ lắng nghe EventBus chuẩn giữa các module độc lập.
   */
  private registerEventBusHandlers(): void {
    if (this.initializedEvents) return;
    this.initializedEvents = true;

    // 1. classroom.active_changed & ACTIVE_CLASS_CHANGED
    eventBus.on<Partial<ActiveSessionContext> & { classId?: string }>(
      'gradebook-tt27',
      'classroom.active_changed',
      (env) => {
        this.applyActiveContext(env.payload);
      }
    );

    eventBus.on<{ classId?: string; campusId?: string }>(
      'gradebook-tt27',
      'ACTIVE_CLASS_CHANGED',
      (env) => {
        this.applyActiveContext(env.payload);
      }
    );

    eventBus.on<{ campus?: { id: string } }>(
      'gradebook-tt27',
      'CAMPUS_CHANGED',
      (env) => {
        if (env.fromModule === 'gradebook-tt27') return;
        if (env.payload.campus?.id) {
          this.applyActiveContext({ campusId: env.payload.campus.id });
        }
      }
    );

    eventBus.on<{ campusId?: string; classId?: string; sessionId?: string }>(
      'gradebook-tt27',
      'campus.selected',
      (env) => {
        if (env.fromModule === 'gradebook-tt27') return;
        if (env.payload.campusId) {
          this.applyActiveContext({
            campusId: env.payload.campusId,
            ...(env.payload.classId !== undefined ? { classId: env.payload.classId } : {}),
            ...(env.payload.sessionId !== undefined ? { sessionId: env.payload.sessionId } : {}),
          });
        }
      }
    );

    eventBus.on<{ campusId?: string }>(
      'gradebook-tt27',
      'UI_SELECT_CAMPUS',
      (env) => {
        if (env.payload.campusId) {
          this.applyActiveContext({ campusId: env.payload.campusId });
        }
      }
    );

    // 2. activity.score_submitted (Từ activities-hub)
    eventBus.on<ActivityScoreSubmittedPayload>(
      'gradebook-tt27',
      'activity.score_submitted',
      (env) => {
        this.ingestActivityScores(env.payload);
      }
    );

    // 3. exam.result_submitted (Từ quiz-exam)
    eventBus.on<ExamResultSubmittedPayload>(
      'gradebook-tt27',
      'exam.result_submitted',
      (env) => {
        this.ingestExamResults(env.payload);
      }
    );

    // 4. Tương thích ngược với LEARNING_RESULT_SUBMITTED từ BaseGameModule / QuizLogic
    eventBus.on<{
      resultId?: string;
      pluginId?: string;
      studentId: string;
      classId?: string;
      score: number;
      maxScore?: number;
      accuracyPct?: number;
      durationSec?: number;
      sessionId?: string;
      semester?: SemesterCode;
      title?: string;
    }>('gradebook-tt27', 'LEARNING_RESULT_SUBMITTED', (env) => {
      const p = env.payload;
      const student = this.state.students.find((s) => s.id === p.studentId);
      const classId = p.classId ?? student?.class_id ?? this.state.activeSession.classId;
      if (!p.studentId || !classId) return;

      if (env.fromModule === 'quiz-exam') {
        this.ingestExamResults({
          classId,
          sessionId: p.sessionId ?? this.state.activeSession.sessionId,
          sourceId: p.resultId ?? `quiz_${Date.now().toString(36)}`,
          title: p.title ?? 'Bài kiểm tra trực tuyến',
          semester: p.semester ?? 'HK1',
          isOfficial: true,
          items: [
            {
              studentId: p.studentId,
              score: p.score,
              maxScore: p.maxScore ?? 10,
              accuracyPct: p.accuracyPct,
              durationSec: p.durationSec ?? 300,
              isOfficial: true,
            },
          ],
        });
      } else {
        this.ingestActivityScores({
          classId,
          sessionId: p.sessionId ?? this.state.activeSession.sessionId,
          sourceId: p.pluginId ?? p.resultId ?? `game_${Date.now().toString(36)}`,
          title: p.title ?? 'Trò chơi học tập tương tác',
          semester: p.semester ?? 'HK1',
          maxRawScore: p.maxScore ?? 100,
          items: [
            {
              studentId: p.studentId,
              rawScore: p.score,
              maxRawScore: p.maxScore ?? 100,
              accuracyPct:
                p.accuracyPct ??
                ((p.maxScore ?? 100) > 0 ? Math.round((p.score / (p.maxScore ?? 100)) * 100) : 0),
              durationSec: p.durationSec ?? 90,
            },
          ],
        });
      }
    });

    // 5. GRADEBOOK_LOCK_STATE_CHANGED từ PermissionAuth
    eventBus.on<{ gradebookLocked: boolean; classId?: string }>(
      'gradebook-tt27',
      'GRADEBOOK_LOCK_STATE_CHANGED',
      (env) => {
        const targetClassId = env.payload.classId ?? this.state.activeSession.classId;
        const lockedVal: 0 | 1 = env.payload.gradebookLocked ? 1 : 0;
        const updatedClasses = this.state.classes.map((c) =>
          c.id === targetClassId ? { ...c, is_gradebook_locked: lockedVal } : c
        );
        this.persist({ ...this.state, classes: updatedClasses });
        this.notify();
      }
    );

    // 6. attendance.updated từ module Sơ đồ phòng máy (`seating-map`)
    eventBus.on<{
      campusId?: string;
      classId?: string;
      sessionId?: string;
      presentCount?: number;
      absentCount?: number;
      lateCount?: number;
    }>('gradebook-tt27', 'attendance.updated', (env) => {
      const p = env.payload;
      if (!p.classId) return;
      this.appendAuditLog(
        'ATTENDANCE_SYNCED',
        `Nhận điểm danh buổi ${p.sessionId ?? this.state.activeSession.sessionId} lớp ${p.classId}: Có mặt ${p.presentCount ?? 0}, Vắng ${p.absentCount ?? 0}, Muộn ${p.lateCount ?? 0}.`
      );
      this.notify();
    });

    // 7. SYSTEM_DATA_RESET từ công cụ Xóa dữ liệu mẫu / Đặt lại sạch
    eventBus.on('gradebook-tt27', 'SYSTEM_DATA_RESET', (env) => {
      if (env.fromModule === 'gradebook-tt27') return;
      this.resetToCleanData(false);
    });
  }

  private applyActiveContext(patch: Partial<ActiveSessionContext>): void {
    const targetCampusId = patch.campusId ?? this.state.activeSession.campusId;
    const nextClass =
      patch.classId !== undefined
        ? patch.classId
          ? this.state.classes.find((c) => c.id === patch.classId)
          : undefined
        : patch.campusId !== undefined
        ? this.state.classes.find(
            (c) => c.campus_id === targetCampusId && c.id === this.state.activeSession.classId
          ) ?? this.state.classes.find((c) => c.campus_id === targetCampusId)
        : this.state.classes.find((c) => c.id === this.state.activeSession.classId);

    const nextActive: ActiveSessionContext = {
      campusId: patch.campusId ?? nextClass?.campus_id ?? this.state.activeSession.campusId,
      classId:
        patch.classId !== undefined
          ? patch.classId
          : (nextClass?.id ?? ''),
      sessionId: patch.sessionId ?? this.state.activeSession.sessionId,
      schoolYear: patch.schoolYear ?? nextClass?.school_year ?? this.state.activeSession.schoolYear,
    };
    this.persist({ ...this.state, activeSession: nextActive });
    this.syncCoreClassesAndStudents();
    void browserLanBridgeClient.syncActiveContext({
      campusId: nextActive.campusId,
      classId: nextActive.classId,
      className: nextClass?.name,
      sessionId: nextActive.sessionId,
    });
    this.notify();
  }

  /**
   * Giáo viên chủ động chọn phân hiệu / lớp học trên Sổ điểm -> cập nhật ActiveSessionContext
   * và phát sự kiện đồng bộ sang Sơ đồ phòng máy + Quản lý lớp + LAN-Bridge.
   */
  setActiveSession(patch: Partial<ActiveSessionContext>): void {
    const targetCampusId = patch.campusId ?? this.state.activeSession.campusId;
    const nextClass =
      patch.classId !== undefined
        ? patch.classId
          ? this.state.classes.find((c) => c.id === patch.classId)
          : undefined
        : patch.campusId !== undefined
        ? this.state.classes.find(
            (c) => c.campus_id === targetCampusId && c.id === this.state.activeSession.classId
          ) ?? this.state.classes.find((c) => c.campus_id === targetCampusId)
        : this.state.classes.find((c) => c.id === this.state.activeSession.classId);

    const nextActive: ActiveSessionContext = {
      campusId: patch.campusId ?? nextClass?.campus_id ?? this.state.activeSession.campusId,
      classId: patch.classId !== undefined ? patch.classId : (nextClass?.id ?? ''),
      sessionId:
        patch.sessionId ??
        this.state.activeSession.sessionId ??
        (nextClass ? `SES-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}` : ''),
      schoolYear: patch.schoolYear ?? nextClass?.school_year ?? this.state.activeSession.schoolYear,
    };

    const campusObj = sqliteStorage
      .getAll('campuses')
      .find((c) => c.id === nextActive.campusId);

    this.persist({ ...this.state, activeSession: nextActive });
    this.syncCoreClassesAndStudents();
    void browserLanBridgeClient.syncActiveContext({
      campusId: nextActive.campusId,
      classId: nextActive.classId,
      className: nextClass?.name,
      sessionId: nextActive.sessionId,
    });
    this.notify();

    const rosterPayload = nextActive.classId
      ? this.buildRosterPayloadForClass(nextActive.classId)
      : {
          classId: '',
          className: '',
          campusId: nextActive.campusId,
          roster: [],
        };

    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'campus.selected',
      payload: {
        campusId: nextActive.campusId,
        campusName: campusObj?.name ?? nextActive.campusId,
        classId: nextActive.classId,
        sessionId: nextActive.sessionId,
      },
    });

    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'classroom.active_changed',
      payload: {
        ...nextActive,
        campusName: campusObj?.name ?? nextActive.campusId,
        className: rosterPayload.className,
        roster: rosterPayload.roster,
      },
    });
    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'gradebook.roster_updated',
      payload: {
        action: 'active_class_changed',
        ...rosterPayload,
      },
    });
  }

  resetToCleanData(emitEvent = true): void {
    const campuses = sqliteStorage.getAll('campuses');
    const clean = createCleanGradebookDatabase();
    clean.activeSession.campusId = campuses[0]?.id ?? 'campus_default';
    try {
      window.localStorage.setItem(CLEAN_MIGRATION_FLAG, '1');
    } catch {
      // Bỏ qua
    }
    this.persist(clean);
    this.syncCoreClassesAndStudents();
    this.notify();

    if (emitEvent) {
      eventBus.emit({
        fromModule: 'gradebook-tt27',
        channel: 'event',
        eventOrCommand: 'gradebook.roster_updated',
        payload: {
          action: 'clean_reset',
          classId: '',
          className: '',
          campusId: clean.activeSession.campusId,
          roster: [],
        },
      });
    }
  }

  /**
   * Đảm bảo luôn tồn tại đủ bộ cột điểm chuẩn cho (classId, semester).
   */
  private ensureSemesterColumns(
    columns: GradeColumnRow[],
    classId: string,
    semester: SemesterCode
  ): GradeColumnRow[] {
    const existing = columns.filter(
      (c) => c.class_id === classId && c.semester === semester
    );
    if (existing.length > 0) return columns;
    const now = new Date().toISOString();
    return [...columns, ...createDefaultColumnsForClass(classId, semester, now)];
  }

  /**
   * Tính lại toàn bộ báo cáo học bạ TT27 cho (classId, semester).
   */
  private recalculateReportCards(
    draft: GradebookDatabaseState,
    classId: string,
    semester: SemesterCode
  ): GradebookDatabaseState {
    const now = new Date().toISOString();
    const columns = this.ensureSemesterColumns(draft.grade_columns, classId, semester);
    const classCols = columns.filter(
      (c) => c.class_id === classId && c.semester === semester
    );
    const classStudents = draft.students.filter((s) => s.class_id === classId);

    const entryLookup = new Map<string, GradeEntryRow>();
    for (const e of draft.grade_entries) {
      entryLookup.set(`${e.column_id}:${e.student_id}`, e);
    }

    const updatedReports = [...draft.tt27_report_cards];

    for (const st of classStudents) {
      const regCols = classCols.filter((c) => c.category === 'regular');
      const regScores = regCols
        .map((c) => entryLookup.get(`${c.id}:${st.id}`)?.score ?? null)
        .filter((v): v is number => v !== null);
      const avgRegular =
        regScores.length > 0
          ? round1(regScores.reduce((a, b) => a + b, 0) / regScores.length)
          : null;

      const gameCol = classCols.find((c) => c.category === 'game_avg');
      const gameEntryScore = gameCol
        ? entryLookup.get(`${gameCol.id}:${st.id}`)?.score ?? null
        : null;

      const procCols = classCols.filter((c) => c.category === 'process');
      const procPractice = procCols[0]
        ? entryLookup.get(`${procCols[0].id}:${st.id}`)?.score ?? null
        : null;
      const procPart = procCols[1]
        ? entryLookup.get(`${procCols[1].id}:${st.id}`)?.score ?? null
        : null;
      const procAttend = procCols[2]
        ? entryLookup.get(`${procCols[2].id}:${st.id}`)?.score ?? null
        : null;
      const avgProcess = computeProcessScore(
        procPractice,
        procPart,
        procAttend,
        draft.config.processWeights
      );

      const examCol =
        classCols.find((c) => c.category === 'final') ??
        classCols.find((c) => c.category === 'midterm');
      const examScore = examCol
        ? entryLookup.get(`${examCol.id}:${st.id}`)?.score ?? null
        : null;

      const { rating } = computeTt27Summary({
        avgRegular,
        avgGame: gameEntryScore,
        avgProcess,
        examScore,
        config: draft.config,
      });

      const existingIdx = updatedReports.findIndex(
        (r) => r.class_id === classId && r.student_id === st.id && r.semester === semester
      );
      if (existingIdx >= 0) {
        const current = updatedReports[existingIdx];
        updatedReports[existingIdx] = {
          ...current,
          avg_regular: avgRegular,
          avg_game: gameEntryScore,
          avg_process: avgProcess,
          exam_score: examScore,
          final_rating_tt27: current.is_finalized === 1 ? current.final_rating_tt27 : rating,
          updated_at: now,
        };
      } else {
        updatedReports.push({
          id: makeId('rc'),
          class_id: classId,
          student_id: st.id,
          semester,
          avg_regular: avgRegular,
          avg_game: gameEntryScore,
          avg_process: avgProcess,
          exam_score: examScore,
          final_rating_tt27: rating,
          teacher_comment: st.note_tt27 || '',
          is_finalized: 0,
          updated_at: now,
        });
      }
    }

    return {
      ...draft,
      grade_columns: columns,
      tt27_report_cards: updatedReports,
    };
  }

  /**
   * Nhận điểm từ activities-hub (EventBus: activity.score_submitted).
   * Tôn trọng is_manual_override === 1: không ghi đè điểm GV đã chỉnh tay.
   */
  ingestActivityScores(payload: ActivityScoreSubmittedPayload): { ok: boolean; syncedCount: number; message: string } {
    const semester: SemesterCode = payload.semester ?? 'HK1';
    if (this.isClassLocked(payload.classId)) {
      return {
        ok: false,
        syncedCount: 0,
        message: 'Sổ điểm lớp đang khóa, tạm hoãn ghi đè tự động.',
      };
    }

    const now = new Date().toISOString();
    const sessionId = payload.sessionId ?? makeId('sess');
    const newResults: GradebookLearningResultRow[] = [];

    for (const item of payload.items) {
      const normalized = normalizeActivityScore({
        rawScore: item.rawScore,
        maxRawScore: item.maxRawScore ?? payload.maxRawScore,
        accuracyPct: item.accuracyPct,
      });

      newResults.push({
        id: makeId('gb_res'),
        class_id: payload.classId,
        student_id: item.studentId,
        source_module: 'activities-hub',
        source_type: 'game',
        source_id: payload.sourceId,
        title: payload.title ?? 'Trò chơi học tập tương tác',
        session_id: sessionId,
        semester,
        raw_score: item.rawScore,
        max_raw_score: item.maxRawScore ?? payload.maxRawScore ?? 100,
        normalized_score: normalized,
        accuracy_pct: item.accuracyPct,
        streak_max: item.streakMax,
        duration_sec: item.durationSec,
        submitted_at: now,
        synced_to_gradebook: 1,
      });
    }

    const columns = this.ensureSemesterColumns(
      this.state.grade_columns,
      payload.classId,
      semester
    );
    const gameCol = columns.find(
      (c) => c.class_id === payload.classId && c.semester === semester && c.category === 'game_avg'
    );

    const allResults = [...newResults, ...this.state.learning_results];
    const nextEntries = [...this.state.grade_entries];

    if (gameCol) {
      const touchedStudentIds = Array.from(new Set(payload.items.map((i) => i.studentId)));
      for (const stId of touchedStudentIds) {
        const existingIdx = nextEntries.findIndex(
          (e) => e.column_id === gameCol.id && e.student_id === stId
        );
        // Bảo vệ dữ liệu giáo viên tự chỉnh tay
        if (existingIdx >= 0 && nextEntries[existingIdx].is_manual_override === 1) {
          continue;
        }
        const studentGameAttempts = allResults.filter(
          (r) =>
            r.class_id === payload.classId &&
            r.student_id === stId &&
            (semester === 'CN' ? true : r.semester === semester)
        );
        const aggregated = aggregateGameScores(
          studentGameAttempts,
          this.state.config.gameAggregationMode
        );
        if (aggregated === null) continue;

        const rating = mapScoreToTt27(aggregated, this.state.config.tt27Thresholds);
        if (existingIdx >= 0) {
          nextEntries[existingIdx] = {
            ...nextEntries[existingIdx],
            score: aggregated,
            rating_tt27: rating,
            updated_by: 'system:activities-hub',
            updated_at: now,
          };
        } else {
          nextEntries.push({
            id: makeId('ent'),
            column_id: gameCol.id,
            student_id: stId,
            score: aggregated,
            rating_tt27: rating,
            comment_text: '',
            is_manual_override: 0,
            updated_by: 'system:activities-hub',
            updated_at: now,
          });
        }
      }
    }

    const updated = this.recalculateReportCards(
      {
        ...this.state,
        grade_columns: columns,
        grade_entries: nextEntries,
        learning_results: allResults,
      },
      payload.classId,
      semester
    );

    this.persist(updated);
    this.syncCoreClassesAndStudents();
    this.notify();

    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'gradebook.updated',
      payload: {
        classId: payload.classId,
        semester,
        reason: 'activity.score_submitted',
        syncedCount: newResults.length,
      },
    });

    return {
      ok: true,
      syncedCount: newResults.length,
      message: `Đã đồng bộ ${newResults.length} lượt điểm trò chơi vào cột TB Game.`,
    };
  }

  /**
   * Nhận điểm kiểm tra cuối kỳ từ quiz-exam (EventBus: exam.result_submitted).
   * Tôn trọng is_manual_override === 1 và không cộng dồn khi gửi lại do mạng.
   */
  ingestExamResults(payload: ExamResultSubmittedPayload): { ok: boolean; syncedCount: number; message: string } {
    const semester: SemesterCode = payload.semester ?? 'HK1';
    if (this.isClassLocked(payload.classId)) {
      return {
        ok: false,
        syncedCount: 0,
        message: 'Sổ điểm lớp đang khóa, không thể ghi điểm kiểm tra mới.',
      };
    }

    const now = new Date().toISOString();
    const sessionId = payload.sessionId ?? makeId('sess_exam');
    const newResults: GradebookLearningResultRow[] = payload.items.map((item) => {
      const maxScore = item.maxScore ?? 10;
      const normalized = normalizeActivityScore({
        rawScore: item.score,
        maxRawScore: maxScore,
        accuracyPct: item.accuracyPct,
      });
      return {
        id: makeId('gb_exam'),
        class_id: payload.classId,
        student_id: item.studentId,
        source_module: 'quiz-exam',
        source_type: 'exam',
        source_id: payload.sourceId,
        title: payload.title ?? 'Kiểm tra định kỳ',
        session_id: sessionId,
        semester,
        raw_score: item.score,
        max_raw_score: maxScore,
        normalized_score: normalized,
        accuracy_pct: item.accuracyPct ?? Math.round(normalized * 10),
        duration_sec: item.durationSec,
        is_official_exam: item.isOfficial ?? payload.isOfficial ?? true,
        submitted_at: now,
        synced_to_gradebook: 1,
      };
    });

    const columns = this.ensureSemesterColumns(
      this.state.grade_columns,
      payload.classId,
      semester
    );
    const examCol = columns.find(
      (c) => c.class_id === payload.classId && c.semester === semester && c.category === 'final'
    );

    const allResults = [...newResults, ...this.state.learning_results];
    const nextEntries = [...this.state.grade_entries];

    if (examCol) {
      const touchedIds = Array.from(new Set(payload.items.map((i) => i.studentId)));
      for (const stId of touchedIds) {
        const existingIdx = nextEntries.findIndex(
          (e) => e.column_id === examCol.id && e.student_id === stId
        );
        if (existingIdx >= 0 && nextEntries[existingIdx].is_manual_override === 1) {
          continue;
        }
        const stResults = allResults.filter(
          (r) => r.class_id === payload.classId && r.student_id === stId
        );
        const officialScore = selectOfficialExamScore(stResults, semester);
        if (officialScore === null) continue;

        const rating = mapScoreToTt27(officialScore, this.state.config.tt27Thresholds);
        if (existingIdx >= 0) {
          nextEntries[existingIdx] = {
            ...nextEntries[existingIdx],
            score: officialScore,
            rating_tt27: rating,
            updated_by: 'system:quiz-exam',
            updated_at: now,
          };
        } else {
          nextEntries.push({
            id: makeId('ent'),
            column_id: examCol.id,
            student_id: stId,
            score: officialScore,
            rating_tt27: rating,
            comment_text: '',
            is_manual_override: 0,
            updated_by: 'system:quiz-exam',
            updated_at: now,
          });
        }
      }
    }

    const updated = this.recalculateReportCards(
      {
        ...this.state,
        grade_columns: columns,
        grade_entries: nextEntries,
        learning_results: allResults,
      },
      payload.classId,
      semester
    );

    this.persist(updated);
    this.syncCoreClassesAndStudents();
    this.notify();

    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'gradebook.updated',
      payload: {
        classId: payload.classId,
        semester,
        reason: 'exam.result_submitted',
        syncedCount: newResults.length,
      },
    });

    return {
      ok: true,
      syncedCount: newResults.length,
      message: `Đã đồng bộ ${newResults.length} bài kiểm tra vào cột KTĐK.`,
    };
  }

  /**
   * Đồng bộ lại điểm tự động cho toàn bộ học sinh của lớp trong học kỳ đang chọn.
   * Giữ nguyên mọi ô có is_manual_override === 1.
   */
  syncAllResultsForClass(classId: string, semester: SemesterCode): { ok: boolean; message: string } {
    if (this.isClassLocked(classId)) {
      return { ok: false, message: 'Sổ điểm đang bị khóa. Mở khóa trước khi đồng bộ lại.' };
    }

    const now = new Date().toISOString();
    const columns = this.ensureSemesterColumns(this.state.grade_columns, classId, semester);
    const gameCol = columns.find(
      (c) => c.class_id === classId && c.semester === semester && c.category === 'game_avg'
    );
    const examCol = columns.find(
      (c) => c.class_id === classId && c.semester === semester && c.category === 'final'
    );
    const classStudents = this.state.students.filter((s) => s.class_id === classId);
    const nextEntries = [...this.state.grade_entries];

    let updatedCount = 0;
    let skippedManualCount = 0;

    for (const st of classStudents) {
      const stResults = this.state.learning_results.filter(
        (r) => r.class_id === classId && r.student_id === st.id
      );

      if (gameCol) {
        const gameScore = aggregateGameScores(
          semester === 'CN'
            ? stResults
            : stResults.filter((r) => r.semester === semester),
          this.state.config.gameAggregationMode
        );
        if (gameScore !== null) {
          const idx = nextEntries.findIndex(
            (e) => e.column_id === gameCol.id && e.student_id === st.id
          );
          if (idx >= 0 && nextEntries[idx].is_manual_override === 1) {
            skippedManualCount += 1;
          } else {
            const rating = mapScoreToTt27(gameScore, this.state.config.tt27Thresholds);
            if (idx >= 0) {
              nextEntries[idx] = {
                ...nextEntries[idx],
                score: gameScore,
                rating_tt27: rating,
                updated_by: 'sync:activities-hub',
                updated_at: now,
              };
            } else {
              nextEntries.push({
                id: makeId('ent'),
                column_id: gameCol.id,
                student_id: st.id,
                score: gameScore,
                rating_tt27: rating,
                comment_text: '',
                is_manual_override: 0,
                updated_by: 'sync:activities-hub',
                updated_at: now,
              });
            }
            updatedCount += 1;
          }
        }
      }

      if (examCol) {
        const examScore = selectOfficialExamScore(stResults, semester);
        if (examScore !== null) {
          const idx = nextEntries.findIndex(
            (e) => e.column_id === examCol.id && e.student_id === st.id
          );
          if (idx >= 0 && nextEntries[idx].is_manual_override === 1) {
            skippedManualCount += 1;
          } else {
            const rating = mapScoreToTt27(examScore, this.state.config.tt27Thresholds);
            if (idx >= 0) {
              nextEntries[idx] = {
                ...nextEntries[idx],
                score: examScore,
                rating_tt27: rating,
                updated_by: 'sync:quiz-exam',
                updated_at: now,
              };
            } else {
              nextEntries.push({
                id: makeId('ent'),
                column_id: examCol.id,
                student_id: st.id,
                score: examScore,
                rating_tt27: rating,
                comment_text: '',
                is_manual_override: 0,
                updated_by: 'sync:quiz-exam',
                updated_at: now,
              });
            }
            updatedCount += 1;
          }
        }
      }
    }

    const recalculated = this.recalculateReportCards(
      {
        ...this.state,
        grade_columns: columns,
        grade_entries: nextEntries,
      },
      classId,
      semester
    );

    this.persist(recalculated);
    this.syncCoreClassesAndStudents();
    this.notify();

    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'gradebook.updated',
      payload: { classId, semester, updatedCount, skippedManualCount },
    });

    return {
      ok: true,
      message: `Đã đồng bộ ${updatedCount} ô điểm tự động${
        skippedManualCount > 0 ? ` (giữ nguyên ${skippedManualCount} ô giáo viên đã chỉnh tay)` : ''
      }.`,
    };
  }

  /* ==========================================================================
   * QUẢN LÝ PHÂN HIỆU (CAMPUSES CRUD + CHẶN XÓA KHI CÒN LỚP/MÁY)
   * ======================================================================== */

  getCampusUsageCounts(campusId: string): { classCount: number; machineCount: number } {
    const gbClassIds = new Set(
      this.state.classes.filter((c) => c.campus_id === campusId).map((c) => c.id)
    );
    for (const c of sqliteStorage.getAll('classes')) {
      if (c.campusId === campusId) gbClassIds.add(c.id);
    }

    const machineIds = new Set(
      sqliteStorage
        .getAll('machines')
        .filter((m) => m.campusId === campusId)
        .map((m) => m.id)
    );
    for (const s of browserLanBridgeClient.getSessions()) {
      if (s.campusId === campusId) machineIds.add(s.clientId);
    }

    return {
      classCount: gbClassIds.size,
      machineCount: machineIds.size,
    };
  }

  createCampus(input: {
    id?: string;
    name: string;
    code: string;
    address?: string;
    machinePrefix?: string;
    isolated?: boolean;
  }): { ok: boolean; campus?: CampusRow; error?: string } {
    const name = input.name.trim();
    const code = input.code.trim().toUpperCase();
    if (!name || !code) {
      return { ok: false, error: 'Cần nhập đầy đủ Tên phân hiệu và Mã phân hiệu.' };
    }
    const existing = sqliteStorage.getAll('campuses');
    if (existing.some((c) => c.code.toUpperCase() === code)) {
      return { ok: false, error: `Mã phân hiệu "${code}" đã tồn tại.` };
    }
    const campus: CampusRow = {
      id: input.id?.trim() || makeId('campus'),
      name,
      code,
      address: input.address?.trim() ?? '',
      machinePrefix: (input.machinePrefix?.trim() || 'PC').toUpperCase(),
      isolated: input.isolated ?? true,
      createdAt: new Date().toISOString(),
    };
    sqliteStorage.replaceTable('campuses', [...existing, campus]);
    this.appendAuditLog('CREATE_CAMPUS', `Thêm phân hiệu: ${campus.name} (${campus.code})`);
    this.notify();

    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'CAMPUS_CHANGED',
      payload: { action: 'create', campus },
    });
    return { ok: true, campus };
  }

  updateCampus(
    campusId: string,
    patch: {
      name?: string;
      code?: string;
      address?: string;
      machinePrefix?: string;
      isolated?: boolean;
    }
  ): { ok: boolean; campus?: CampusRow; error?: string } {
    const campuses = sqliteStorage.getAll('campuses');
    const target = campuses.find((c) => c.id === campusId);
    if (!target) {
      return { ok: false, error: 'Không tìm thấy phân hiệu cần cập nhật.' };
    }
    const nextName = patch.name !== undefined ? patch.name.trim() : target.name;
    const nextCode =
      patch.code !== undefined ? patch.code.trim().toUpperCase() : target.code;
    if (!nextName || !nextCode) {
      return { ok: false, error: 'Tên phân hiệu và Mã phân hiệu không được để trống.' };
    }
    if (campuses.some((c) => c.id !== campusId && c.code.toUpperCase() === nextCode)) {
      return { ok: false, error: `Mã phân hiệu "${nextCode}" đã được dùng bởi phân hiệu khác.` };
    }
    const updated: CampusRow = {
      ...target,
      name: nextName,
      code: nextCode,
      address: patch.address !== undefined ? patch.address.trim() : target.address,
      machinePrefix:
        patch.machinePrefix !== undefined
          ? (patch.machinePrefix.trim() || 'PC').toUpperCase()
          : target.machinePrefix,
      isolated: patch.isolated !== undefined ? patch.isolated : target.isolated,
    };
    sqliteStorage.update('campuses', campusId, updated);
    this.appendAuditLog('UPDATE_CAMPUS', `Cập nhật phân hiệu: ${updated.name} (${updated.code})`);
    this.notify();

    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'CAMPUS_CHANGED',
      payload: { action: 'update', campus: updated },
    });
    if (this.state.activeSession.campusId === campusId) {
      eventBus.emit({
        fromModule: 'gradebook-tt27',
        channel: 'event',
        eventOrCommand: 'campus.selected',
        payload: {
          campusId: updated.id,
          campusName: updated.name,
          classId: this.state.activeSession.classId,
          sessionId: this.state.activeSession.sessionId,
        },
      });
    }
    return { ok: true, campus: updated };
  }

  deleteCampus(campusId: string): { ok: boolean; error?: string } {
    const campuses = sqliteStorage.getAll('campuses');
    const target = campuses.find((c) => c.id === campusId);
    if (!target) {
      return { ok: false, error: 'Không tìm thấy phân hiệu cần xóa.' };
    }
    if (campuses.length <= 1) {
      return {
        ok: false,
        error: 'Phải giữ lại ít nhất 1 phân hiệu trong hệ thống.',
      };
    }

    const { classCount, machineCount } = this.getCampusUsageCounts(campusId);
    if (classCount > 0 || machineCount > 0) {
      const reasons: string[] = [];
      if (classCount > 0) reasons.push(`${classCount} lớp học`);
      if (machineCount > 0) reasons.push(`${machineCount} máy trạm`);
      return {
        ok: false,
        error: `Không thể xóa phân hiệu "${target.name}" vì vẫn còn ${reasons.join(' và ')} đang gắn. Hãy chuyển hoặc xóa lớp/máy trước.`,
      };
    }

    sqliteStorage.remove('campuses', campusId);
    this.appendAuditLog('DELETE_CAMPUS', `Xóa phân hiệu: ${target.name} (${target.code})`);
    const remaining = sqliteStorage.getAll('campuses');
    if (this.state.activeSession.campusId === campusId && remaining[0]) {
      this.setActiveSession({ campusId: remaining[0].id });
    } else {
      this.notify();
    }

    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'CAMPUS_CHANGED',
      payload: { action: 'delete', campusId },
    });
    return { ok: true };
  }

  /**
   * Nạp nhanh bộ dữ liệu mẫu kiểm thử đa phân hiệu:
   * - Phân hiệu CS1 - Khu A (`campus_cs1`), CS2 - Khu B (`campus_cs2`)
   * - Lớp 4A10 (`campus_cs1`), Lớp 5B2 (`campus_cs2`)
   * - Máy PC-01..PC-03 online (1–2 ghế), PC-04 offline
   */
  loadTwoCampusSampleData(): { ok: boolean; message: string } {
    const now = new Date().toISOString();
    const existingCampuses = sqliteStorage.getAll('campuses');
    const cs1: CampusRow = {
      id: 'campus_cs1',
      name: 'CS1 - Khu A',
      code: 'CS1',
      address: 'Khu A - Cơ sở 1',
      machinePrefix: 'PC',
      isolated: true,
      createdAt: now,
    };
    const cs2: CampusRow = {
      id: 'campus_cs2',
      name: 'CS2 - Khu B',
      code: 'CS2',
      address: 'Khu B - Cơ sở 2',
      machinePrefix: 'PC',
      isolated: true,
      createdAt: now,
    };
    const otherCampuses = existingCampuses.filter(
      (c) => c.id !== 'campus_cs1' && c.id !== 'campus_cs2' && c.id !== 'campus_default'
    );
    sqliteStorage.replaceTable('campuses', [cs1, cs2, ...otherCampuses]);

    const existingMachines = sqliteStorage.getAll('machines').filter(
      (m) => !['sample_pc_01', 'sample_pc_02', 'sample_pc_03', 'sample_pc_04'].includes(m.id)
    );
    const sampleMachines: MachineRow[] = [
      {
        id: 'sample_pc_01',
        campusId: 'campus_cs1',
        code: 'PC-01',
        ipAddress: '192.168.10.11',
        macAddress: '00:1A:2B:3C:4D:01',
        seatCount: 2,
        powerState: 'online',
        controlState: 'normal',
        internetBlocked: false,
        muted: false,
        activeApp: 'Scratch 3.0',
        cpuUsage: 18,
        ramUsage: 42,
        networkOk: true,
        lastHeartbeat: now,
      },
      {
        id: 'sample_pc_02',
        campusId: 'campus_cs1',
        code: 'PC-02',
        ipAddress: '192.168.10.12',
        macAddress: '00:1A:2B:3C:4D:02',
        seatCount: 2,
        powerState: 'online',
        controlState: 'normal',
        internetBlocked: false,
        muted: false,
        activeApp: 'Trình duyệt Web',
        cpuUsage: 24,
        ramUsage: 46,
        networkOk: true,
        lastHeartbeat: now,
      },
      {
        id: 'sample_pc_03',
        campusId: 'campus_cs1',
        code: 'PC-03',
        ipAddress: '192.168.10.13',
        macAddress: '00:1A:2B:3C:4D:03',
        seatCount: 1,
        powerState: 'online',
        controlState: 'normal',
        internetBlocked: false,
        muted: false,
        activeApp: 'Word / Soạn thảo',
        cpuUsage: 14,
        ramUsage: 38,
        networkOk: true,
        lastHeartbeat: now,
      },
      {
        id: 'sample_pc_04',
        campusId: 'campus_cs1',
        code: 'PC-04',
        ipAddress: '192.168.10.14',
        macAddress: '00:1A:2B:3C:4D:04',
        seatCount: 1,
        powerState: 'offline',
        controlState: 'normal',
        internetBlocked: false,
        muted: false,
        activeApp: 'Đã tắt nguồn',
        cpuUsage: 0,
        ramUsage: 0,
        networkOk: false,
        lastHeartbeat: now,
      },
    ];
    sqliteStorage.replaceTable('machines', [...sampleMachines, ...existingMachines]);

    const cls4a10Id = 'sample_cls_4a10';
    const cls5b2Id = 'sample_cls_5b2';
    const otherClasses = this.state.classes.filter(
      (c) => c.id !== cls4a10Id && c.id !== cls5b2Id
    );
    const sampleClasses: GradebookClassRow[] = [
      {
        id: cls4a10Id,
        campus_id: 'campus_cs1',
        name: '4A10',
        grade_level: 4,
        school_year: '2026-2027',
        homeroom_teacher: 'Cô Nguyễn Lan Anh',
        subject_name: 'Tin học',
        is_gradebook_locked: 0,
        updated_at: now,
      },
      {
        id: cls5b2Id,
        campus_id: 'campus_cs2',
        name: '5B2',
        grade_level: 5,
        school_year: '2026-2027',
        homeroom_teacher: 'Thầy Trần Minh Quân',
        subject_name: 'Tin học',
        is_gradebook_locked: 0,
        updated_at: now,
      },
    ];

    const otherStudents = this.state.students.filter(
      (s) => s.class_id !== cls4a10Id && s.class_id !== cls5b2Id
    );
    const sampleStudents: GradebookStudentRow[] = [
      {
        id: 'sample_st_4a10_01',
        class_id: cls4a10Id,
        order_index: 1,
        student_code: 'HS4A01',
        full_name: 'Nguyễn Minh An',
        date_of_birth: '12/04/2017',
        gender: 'Nam',
        status: 'active',
        note_tt27: '',
        updated_at: now,
      },
      {
        id: 'sample_st_4a10_02',
        class_id: cls4a10Id,
        order_index: 2,
        student_code: 'HS4A02',
        full_name: 'Trần Bảo Ngọc',
        date_of_birth: '25/08/2017',
        gender: 'Nữ',
        status: 'active',
        note_tt27: '',
        updated_at: now,
      },
      {
        id: 'sample_st_4a10_03',
        class_id: cls4a10Id,
        order_index: 3,
        student_code: 'HS4A03',
        full_name: 'Lê Hoàng Nam',
        date_of_birth: '03/11/2017',
        gender: 'Nam',
        status: 'active',
        note_tt27: '',
        updated_at: now,
      },
      {
        id: 'sample_st_4a10_04',
        class_id: cls4a10Id,
        order_index: 4,
        student_code: 'HS4A04',
        full_name: 'Phạm Gia Hân',
        date_of_birth: '19/01/2017',
        gender: 'Nữ',
        status: 'active',
        note_tt27: '',
        updated_at: now,
      },
      {
        id: 'sample_st_5b2_01',
        class_id: cls5b2Id,
        order_index: 1,
        student_code: 'HS5B01',
        full_name: 'Vũ Đức Khang',
        date_of_birth: '10/03/2016',
        gender: 'Nam',
        status: 'active',
        note_tt27: '',
        updated_at: now,
      },
      {
        id: 'sample_st_5b2_02',
        class_id: cls5b2Id,
        order_index: 2,
        student_code: 'HS5B02',
        full_name: 'Đỗ Khánh Linh',
        date_of_birth: '22/07/2016',
        gender: 'Nữ',
        status: 'active',
        note_tt27: '',
        updated_at: now,
      },
      {
        id: 'sample_st_5b2_03',
        class_id: cls5b2Id,
        order_index: 3,
        student_code: 'HS5B03',
        full_name: 'Bùi Nhật Minh',
        date_of_birth: '14/09/2016',
        gender: 'Nam',
        status: 'active',
        note_tt27: '',
        updated_at: now,
      },
    ];

    let cols = this.state.grade_columns.filter(
      (c) => c.class_id !== cls4a10Id && c.class_id !== cls5b2Id
    );
    for (const cid of [cls4a10Id, cls5b2Id]) {
      cols = [
        ...cols,
        ...createDefaultColumnsForClass(cid, 'HK1', now),
        ...createDefaultColumnsForClass(cid, 'HK2', now),
        ...createDefaultColumnsForClass(cid, 'CN', now),
      ];
    }

    const nextState: GradebookDatabaseState = {
      ...this.state,
      classes: [...sampleClasses, ...otherClasses],
      students: [...sampleStudents, ...otherStudents],
      grade_columns: cols,
      activeSession: {
        campusId: 'campus_cs1',
        classId: cls4a10Id,
        sessionId: `SES-${now.slice(0, 10).replace(/-/g, '')}`,
        schoolYear: '2026-2027',
      },
    };
    this.persist(nextState);
    this.syncCoreClassesAndStudents();
    this.appendAuditLog(
      'LOAD_SAMPLE_TWO_CAMPUS',
      'Nạp dữ liệu mẫu 2 phân hiệu: CS1 - Khu A (4A10, PC-01..PC-04) & CS2 - Khu B (5B2)'
    );
    this.setActiveSession(nextState.activeSession);
    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'CAMPUS_CHANGED',
      payload: { action: 'seed_sample', campus: cs1 },
    });
    return {
      ok: true,
      message:
        'Đã nạp dữ liệu mẫu: CS1 - Khu A (Lớp 4A10, PC-01..PC-03 online, PC-04 offline) & CS2 - Khu B (Lớp 5B2).',
    };
  }

  /* ==========================================================================
   * QUẢN LÝ LỚP & HỌC SINH (TAB 1)
   * ======================================================================== */

  addClass(input: {
    campusId: string;
    name: string;
    gradeLevel: number;
    schoolYear: string;
    homeroomTeacher: string;
  }): { ok: boolean; classRow?: GradebookClassRow; error?: string } {
    if (!input.name.trim()) {
      return { ok: false, error: 'Tên lớp không được để trống.' };
    }
    const now = new Date().toISOString();
    const newClass: GradebookClassRow = {
      id: makeId('cls'),
      campus_id: input.campusId,
      name: input.name.trim(),
      grade_level: Math.max(1, Math.min(5, input.gradeLevel)),
      school_year: input.schoolYear.trim() || '2026-2027',
      homeroom_teacher: input.homeroomTeacher.trim() || 'Giáo viên Tin học',
      subject_name: 'Tin học',
      is_gradebook_locked: 0,
      updated_at: now,
    };

    const newColumns: GradeColumnRow[] = [
      ...createDefaultColumnsForClass(newClass.id, 'HK1', now),
      ...createDefaultColumnsForClass(newClass.id, 'HK2', now),
      ...createDefaultColumnsForClass(newClass.id, 'CN', now),
    ];

    const nextActiveSession: ActiveSessionContext = {
      campusId: newClass.campus_id,
      classId: newClass.id,
      sessionId:
        this.state.activeSession.sessionId ||
        `SES-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
      schoolYear: newClass.school_year,
    };

    this.persist({
      ...this.state,
      classes: [...this.state.classes, newClass],
      grade_columns: [...this.state.grade_columns, ...newColumns],
      activeSession: nextActiveSession,
    });
    this.syncCoreClassesAndStudents();
    this.appendAuditLog('CREATE_CLASS', `Thêm lớp mới: ${newClass.name} (Khối ${newClass.grade_level})`);
    this.notify();

    const rosterPayload = this.buildRosterPayloadForClass(newClass.id);
    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'classroom.active_changed',
      payload: {
        ...nextActiveSession,
        className: newClass.name,
        roster: rosterPayload.roster,
      },
    });
    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'gradebook.roster_updated',
      payload: { action: 'class_added', ...rosterPayload },
    });
    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'gradebook.updated',
      payload: { classId: newClass.id, reason: 'class_added' },
    });

    return { ok: true, classRow: newClass };
  }

  addStudent(input: {
    classId: string;
    studentCode: string;
    fullName: string;
    dateOfBirth: string;
    gender: StudentGender;
    noteTt27?: string;
  }): { ok: boolean; student?: GradebookStudentRow; error?: string } {
    if (this.isClassLocked(input.classId)) {
      return { ok: false, error: 'Sổ điểm đang khóa, không thể thêm học sinh.' };
    }
    if (!input.fullName.trim() || !input.studentCode.trim()) {
      return { ok: false, error: 'Cần nhập đầy đủ Mã học sinh và Họ tên.' };
    }

    const now = new Date().toISOString();
    const currentInClass = this.state.students.filter((s) => s.class_id === input.classId);
    const nextOrder =
      currentInClass.length > 0
        ? Math.max(...currentInClass.map((s) => s.order_index)) + 1
        : 1;

    const student: GradebookStudentRow = {
      id: makeId('st'),
      class_id: input.classId,
      order_index: nextOrder,
      student_code: input.studentCode.trim().toUpperCase(),
      full_name: input.fullName.trim(),
      date_of_birth: input.dateOfBirth.trim() || '01/01/2016',
      gender: input.gender,
      status: 'active',
      note_tt27: input.noteTt27?.trim() ?? '',
      updated_at: now,
    };

    const nextState = this.recalculateReportCards(
      { ...this.state, students: [...this.state.students, student] },
      input.classId,
      'HK1'
    );

    this.persist(nextState);
    this.syncCoreClassesAndStudents();
    this.notify();

    const rosterPayload = this.buildRosterPayloadForClass(input.classId, nextState.students);
    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'gradebook.roster_updated',
      payload: {
        action: 'student_added',
        studentId: student.id,
        ...rosterPayload,
      },
    });
    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'gradebook.updated',
      payload: { classId: input.classId, studentId: student.id, reason: 'student_added' },
    });

    return { ok: true, student };
  }

  importStudentsBatch(
    classId: string,
    items: ParsedStudentImportItem[]
  ): { ok: boolean; addedCount: number; error?: string } {
    if (this.isClassLocked(classId)) {
      return { ok: false, addedCount: 0, error: 'Sổ điểm đang khóa, không thể nhập danh sách.' };
    }
    if (items.length === 0) {
      return { ok: false, addedCount: 0, error: 'Không tìm thấy dòng học sinh hợp lệ.' };
    }

    const now = new Date().toISOString();
    const currentInClass = this.state.students.filter((s) => s.class_id === classId);
    let nextOrder =
      currentInClass.length > 0
        ? Math.max(...currentInClass.map((s) => s.order_index)) + 1
        : 1;

    const newStudents: GradebookStudentRow[] = items.map((item) => ({
      id: makeId('st'),
      class_id: classId,
      order_index: nextOrder++,
      student_code: item.student_code.toUpperCase(),
      full_name: item.full_name,
      date_of_birth: item.date_of_birth,
      gender: item.gender,
      status: 'active',
      note_tt27: item.note_tt27,
      updated_at: now,
    }));

    const nextState = this.recalculateReportCards(
      { ...this.state, students: [...this.state.students, ...newStudents] },
      classId,
      'HK1'
    );

    this.persist(nextState);
    this.syncCoreClassesAndStudents();
    this.appendAuditLog(
      'IMPORT_STUDENTS_EXCEL',
      `Nhập nhanh ${newStudents.length} học sinh vào lớp ${classId}`
    );
    this.notify();

    const rosterPayload = this.buildRosterPayloadForClass(classId, nextState.students);
    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'gradebook.roster_updated',
      payload: {
        action: 'batch_imported',
        count: newStudents.length,
        ...rosterPayload,
      },
    });
    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'gradebook.updated',
      payload: { classId, reason: 'batch_imported', addedCount: newStudents.length },
    });

    return { ok: true, addedCount: newStudents.length };
  }

  updateStudent(
    studentId: string,
    patch: Partial<
      Pick<
        GradebookStudentRow,
        'student_code' | 'full_name' | 'date_of_birth' | 'gender' | 'status' | 'note_tt27' | 'order_index'
      >
    >
  ): { ok: boolean; error?: string } {
    const target = this.state.students.find((s) => s.id === studentId);
    if (!target) return { ok: false, error: 'Không tìm thấy học sinh.' };
    if (this.isClassLocked(target.class_id)) {
      return { ok: false, error: 'Sổ điểm đang bị khóa, không thể chỉnh sửa hồ sơ.' };
    }

    const now = new Date().toISOString();
    const updatedStudents = this.state.students.map((s) =>
      s.id === studentId ? { ...s, ...patch, updated_at: now } : s
    );

    this.persist({ ...this.state, students: updatedStudents });
    this.syncCoreClassesAndStudents();
    this.notify();

    const rosterPayload = this.buildRosterPayloadForClass(target.class_id, updatedStudents);
    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'gradebook.roster_updated',
      payload: {
        action: 'student_updated',
        studentId,
        ...rosterPayload,
      },
    });
    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'gradebook.updated',
      payload: { classId: target.class_id, studentId, reason: 'student_updated' },
    });

    return { ok: true };
  }

  deleteStudent(studentId: string): { ok: boolean; error?: string } {
    const target = this.state.students.find((s) => s.id === studentId);
    if (!target) return { ok: false, error: 'Không tìm thấy học sinh.' };
    if (this.isClassLocked(target.class_id)) {
      return { ok: false, error: 'Sổ điểm đang khóa, không thể xóa học sinh.' };
    }

    const nextStudents = this.state.students.filter((s) => s.id !== studentId);
    this.persist({
      ...this.state,
      students: nextStudents,
      grade_entries: this.state.grade_entries.filter((e) => e.student_id !== studentId),
      tt27_report_cards: this.state.tt27_report_cards.filter((r) => r.student_id !== studentId),
    });
    this.syncCoreClassesAndStudents();
    this.appendAuditLog(
      'DELETE_STUDENT',
      `Xóa học sinh ${target.full_name} (${target.student_code}) khỏi lớp ${target.class_id}`
    );
    this.notify();

    const rosterPayload = this.buildRosterPayloadForClass(target.class_id, nextStudents);
    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'gradebook.roster_updated',
      payload: {
        action: 'student_deleted',
        studentId,
        ...rosterPayload,
      },
    });
    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'gradebook.updated',
      payload: { classId: target.class_id, studentId, reason: 'student_deleted' },
    });

    return { ok: true };
  }

  transferStudent(
    studentId: string,
    targetClassId: string
  ): { ok: boolean; error?: string } {
    const student = this.state.students.find((s) => s.id === studentId);
    const targetClass = this.state.classes.find((c) => c.id === targetClassId);
    if (!student || !targetClass) {
      return { ok: false, error: 'Không tìm thấy học sinh hoặc lớp đích.' };
    }
    if (this.isClassLocked(student.class_id) || this.isClassLocked(targetClassId)) {
      return { ok: false, error: 'Một trong hai lớp đang khóa sổ điểm.' };
    }

    const now = new Date().toISOString();
    const targetStudents = this.state.students.filter((s) => s.class_id === targetClassId);
    const nextOrder =
      targetStudents.length > 0
        ? Math.max(...targetStudents.map((s) => s.order_index)) + 1
        : 1;

    const updatedStudents = this.state.students.map((s) =>
      s.id === studentId
        ? {
            ...s,
            class_id: targetClassId,
            order_index: nextOrder,
            status: 'active' as StudentStatus,
            updated_at: now,
          }
        : s
    );

    const nextState = this.recalculateReportCards(
      { ...this.state, students: updatedStudents },
      targetClassId,
      'HK1'
    );

    this.persist(nextState);
    this.syncCoreClassesAndStudents();
    this.appendAuditLog(
      'STUDENT_TRANSFERRED',
      `Chuyển học sinh ${student.full_name} sang lớp ${targetClass.name}`
    );
    this.notify();

    const fromRoster = this.buildRosterPayloadForClass(student.class_id, nextState.students);
    const toRoster = this.buildRosterPayloadForClass(targetClassId, nextState.students);

    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'gradebook.roster_updated',
      payload: {
        action: 'student_transferred',
        studentId,
        fromClassId: student.class_id,
        toClassId: targetClassId,
        toCampusId: targetClass.campus_id,
        ...fromRoster,
      },
    });
    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'gradebook.roster_updated',
      payload: {
        action: 'student_transferred_in',
        studentId,
        ...toRoster,
      },
    });
    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'STUDENT_TRANSFERRED',
      payload: {
        studentId,
        targetCampusId: targetClass.campus_id,
        targetClassId,
      },
    });

    return { ok: true };
  }

  private buildRosterPayloadForClass(
    classId: string,
    studentsList: GradebookStudentRow[] = this.state.students
  ) {
    const cls = this.state.classes.find((c) => c.id === classId);
    const className = cls?.name ?? classId;
    const campusId = cls?.campus_id ?? this.state.activeSession.campusId ?? 'campus_default';
    const roster = studentsList
      .filter((s) => s.class_id === classId)
      .sort((a, b) => a.order_index - b.order_index)
      .map((s) => ({
        studentId: s.id,
        studentCode: s.student_code,
        fullName: s.full_name,
        classId: s.class_id,
        className,
        campusId,
        status: s.status,
      }));
    return { classId, className, campusId, roster };
  }

  importFromExcelValidatedRows(params: {
    classId: string;
    semester: SemesterCode;
    templateType: ExcelTemplateType;
    rows: ValidatedExcelRow[];
    duplicateStrategy: DuplicateCodeStrategy;
  }): {
    ok: boolean;
    addedCount: number;
    updatedCount: number;
    skippedCount: number;
    error?: string;
  } {
    const { classId, semester, templateType, rows, duplicateStrategy } = params;
    if (this.isClassLocked(classId)) {
      return {
        ok: false,
        addedCount: 0,
        updatedCount: 0,
        skippedCount: 0,
        error:
          'Sổ điểm lớp đang bị khóa (is_gradebook_locked = 1). Vui lòng mở khóa sổ điểm trước khi nhập dữ liệu từ Excel.',
      };
    }

    const now = new Date().toISOString();
    const actor = permissionAuth.getSession().displayName;
    const nextStudents = [...this.state.students];
    const nextEntries = [...this.state.grade_entries];
    const columns = this.ensureSemesterColumns(this.state.grade_columns, classId, semester);
    const classCols = columns.filter(
      (c) => c.class_id === classId && c.semester === semester
    );

    const regCols = classCols.filter((c) => c.category === 'regular');
    const gameCol = classCols.find((c) => c.category === 'game_avg');
    const procCols = classCols.filter((c) => c.category === 'process');
    const examCol =
      classCols.find((c) => c.category === 'final') ??
      classCols.find((c) => c.category === 'midterm');

    const currentInClass = nextStudents.filter((s) => s.class_id === classId);
    let nextOrder =
      currentInClass.length > 0
        ? Math.max(...currentInClass.map((s) => s.order_index)) + 1
        : 1;

    let addedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;

    const reportOverrides = new Map<
      string,
      { rating?: Tt27Rating; comment?: string }
    >();

    const upsertEntry = (columnId: string, studentId: string, score: number | null) => {
      const idx = nextEntries.findIndex(
        (e) => e.column_id === columnId && e.student_id === studentId
      );
      const rating = mapScoreToTt27(score, this.state.config.tt27Thresholds);
      if (idx >= 0) {
        nextEntries[idx] = {
          ...nextEntries[idx],
          score,
          rating_tt27: rating,
          is_manual_override: 1,
          updated_by: `${actor} (Excel)`,
          updated_at: now,
        };
      } else if (score !== null) {
        nextEntries.push({
          id: makeId('ent'),
          column_id: columnId,
          student_id: studentId,
          score,
          rating_tt27: rating,
          comment_text: '',
          is_manual_override: 1,
          updated_by: `${actor} (Excel)`,
          updated_at: now,
        });
      }
    };

    for (const row of rows) {
      if (row.errors.length > 0) {
        skippedCount += 1;
        continue;
      }

      const codeUpper = row.studentCode.trim().toUpperCase();
      const existingIdx = nextStudents.findIndex(
        (s) => s.class_id === classId && s.student_code.trim().toUpperCase() === codeUpper
      );

      let targetStudentId = '';

      if (existingIdx >= 0) {
        if (duplicateStrategy === 'skip' || duplicateStrategy === 'only_new') {
          skippedCount += 1;
          continue;
        }
        // 'overwrite'
        const prev = nextStudents[existingIdx];
        targetStudentId = prev.id;
        nextStudents[existingIdx] = {
          ...prev,
          full_name: row.fullName || prev.full_name,
          date_of_birth:
            templateType === 'roster' ? row.dateOfBirth || prev.date_of_birth : prev.date_of_birth,
          gender: templateType === 'roster' ? row.gender : prev.gender,
          status: templateType === 'roster' ? row.status : prev.status,
          note_tt27:
            templateType === 'roster'
              ? row.note
              : row.teacherComment || prev.note_tt27,
          updated_at: now,
        };
        updatedCount += 1;
      } else {
        targetStudentId = makeId('st');
        nextStudents.push({
          id: targetStudentId,
          class_id: classId,
          order_index: nextOrder++,
          student_code: codeUpper,
          full_name: row.fullName,
          date_of_birth: row.dateOfBirth || '01/01/2017',
          gender: row.gender,
          status: row.status,
          note_tt27:
            templateType === 'roster' ? row.note : row.teacherComment || '',
          updated_at: now,
        });
        addedCount += 1;
      }

      if (templateType === 'gradebook' && targetStudentId) {
        if (row.regularScore !== null && regCols.length > 0) {
          upsertEntry(regCols[0].id, targetStudentId, row.regularScore);
          for (let i = 1; i < regCols.length; i++) {
            upsertEntry(regCols[i].id, targetStudentId, null);
          }
        }
        if (row.gameScore !== null && gameCol) {
          upsertEntry(gameCol.id, targetStudentId, row.gameScore);
        }
        if (row.processScore !== null && procCols.length > 0) {
          for (const pc of procCols) {
            upsertEntry(pc.id, targetStudentId, row.processScore);
          }
        }
        if (row.examScore !== null && examCol) {
          upsertEntry(examCol.id, targetStudentId, row.examScore);
        }
        if (row.ratingTt27 || row.teacherComment) {
          reportOverrides.set(targetStudentId, {
            rating: row.ratingTt27 ?? undefined,
            comment: row.teacherComment || undefined,
          });
        }
      }
    }

    let recalculated = this.recalculateReportCards(
      {
        ...this.state,
        students: nextStudents,
        grade_columns: columns,
        grade_entries: nextEntries,
      },
      classId,
      semester
    );

    if (reportOverrides.size > 0) {
      recalculated = {
        ...recalculated,
        tt27_report_cards: recalculated.tt27_report_cards.map((rc) => {
          if (rc.class_id !== classId || rc.semester !== semester) return rc;
          const ov = reportOverrides.get(rc.student_id);
          if (!ov) return rc;
          return {
            ...rc,
            final_rating_tt27: ov.rating ?? rc.final_rating_tt27,
            teacher_comment: ov.comment ?? rc.teacher_comment,
            updated_at: now,
          };
        }),
      };
    }

    this.persist(recalculated);
    this.syncCoreClassesAndStudents();
    this.appendAuditLog(
      'IMPORT_EXCEL_TEMPLATE',
      `Nhập từ Excel (${templateType === 'roster' ? 'Danh sách lớp' : 'Bảng điểm TT27'}) lớp ${classId}: +${addedCount} mới, ~${updatedCount} cập nhật, bỏ qua ${skippedCount}.`
    );
    this.notify();

    const rosterPayload = this.buildRosterPayloadForClass(classId, recalculated.students);
    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'gradebook.roster_updated',
      payload: {
        action: 'excel_imported',
        ...rosterPayload,
        addedCount,
        updatedCount,
        skippedCount,
      },
    });
    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'gradebook.updated',
      payload: {
        classId,
        semester,
        reason: 'excel_imported',
        addedCount,
        updatedCount,
      },
    });

    return {
      ok: true,
      addedCount,
      updatedCount,
      skippedCount,
    };
  }

  syncRosterToSeating(classId: string): { ok: boolean; message: string } {
    this.syncCoreClassesAndStudents();
    const activeCount = this.state.students.filter(
      (s) => s.class_id === classId && s.status === 'active'
    ).length;

    this.appendAuditLog(
      'SYNC_ROSTER_TO_SEATING',
      `Đồng bộ ${activeCount} học sinh lớp ${classId} xuống sơ đồ ghế (classroom-seating)`
    );

    const rosterPayload = this.buildRosterPayloadForClass(classId);
    eventBus.emit({
      fromModule: 'gradebook-tt27',
      toModule: 'classroom-seating',
      channel: 'event',
      eventOrCommand: 'gradebook.roster_updated',
      payload: {
        action: 'manual_sync',
        ...rosterPayload,
        activeStudentCount: activeCount,
      },
    });

    return {
      ok: true,
      message: `Đã phát tín hiệu đồng bộ ${activeCount} học sinh đang học xuống Sơ đồ phòng máy.`,
    };
  }

  /* ==========================================================================
   * NHẬP / CHỈNH ĐIỂM & CỘT ĐIỂM (TAB 2)
   * ======================================================================== */

  addGradeColumn(params: {
    classId: string;
    semester: SemesterCode;
    category: GradeColumnCategory;
    title: string;
    weight?: number;
  }): { ok: boolean; error?: string } {
    if (this.isClassLocked(params.classId)) {
      return { ok: false, error: 'Sổ điểm đang khóa, không thể thêm cột điểm.' };
    }
    if (!params.title.trim()) {
      return { ok: false, error: 'Vui lòng nhập tên cột điểm.' };
    }
    const now = new Date().toISOString();
    const col: GradeColumnRow = {
      id: makeId('col'),
      class_id: params.classId,
      semester: params.semester,
      category: params.category,
      title: params.title.trim(),
      weight: params.weight ?? 1,
      is_auto_synced: 0,
      created_at: now,
    };

    const next = {
      ...this.state,
      grade_columns: [...this.state.grade_columns, col],
    };
    this.persist(next);
    this.notify();
    return { ok: true };
  }

  updateGradeEntry(params: {
    classId: string;
    semester: SemesterCode;
    columnId: string;
    studentId: string;
    score: number | null;
    ratingTt27?: Tt27Rating;
    commentText?: string;
    clearManualOverride?: boolean;
  }): { ok: boolean; error?: string } {
    if (this.isClassLocked(params.classId)) {
      return { ok: false, error: 'Sổ điểm đang khóa, không thể chỉnh sửa điểm.' };
    }

    const boundedScore =
      params.score === null || !Number.isFinite(params.score)
        ? null
        : round1(Math.max(0, Math.min(10, params.score)));

    const rating =
      params.ratingTt27 ??
      mapScoreToTt27(boundedScore, this.state.config.tt27Thresholds);

    const now = new Date().toISOString();
    const actor = permissionAuth.getSession().displayName;
    const isManual: 0 | 1 = params.clearManualOverride ? 0 : 1;

    const nextEntries = [...this.state.grade_entries];
    const idx = nextEntries.findIndex(
      (e) => e.column_id === params.columnId && e.student_id === params.studentId
    );

    const prevScore = idx >= 0 ? nextEntries[idx].score : null;

    if (idx >= 0) {
      nextEntries[idx] = {
        ...nextEntries[idx],
        score: boundedScore,
        rating_tt27: rating,
        comment_text: params.commentText ?? nextEntries[idx].comment_text,
        is_manual_override: isManual,
        updated_by: actor,
        updated_at: now,
      };
    } else {
      nextEntries.push({
        id: makeId('ent'),
        column_id: params.columnId,
        student_id: params.studentId,
        score: boundedScore,
        rating_tt27: rating,
        comment_text: params.commentText ?? '',
        is_manual_override: isManual,
        updated_by: actor,
        updated_at: now,
      });
    }

    const recalculated = this.recalculateReportCards(
      { ...this.state, grade_entries: nextEntries },
      params.classId,
      params.semester
    );

    this.persist(recalculated);
    this.syncCoreClassesAndStudents();

    const st = this.state.students.find((s) => s.id === params.studentId);
    const col = this.state.grade_columns.find((c) => c.id === params.columnId);
    this.appendAuditLog(
      'MANUAL_GRADE_OVERRIDE',
      `Chỉnh tay ô [${col?.title ?? params.columnId}] của ${st?.full_name ?? params.studentId}: ${prevScore ?? 'trống'} → ${boundedScore ?? 'trống'} (Mức ${rating})`
    );
    this.notify();

    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'gradebook.updated',
      payload: {
        classId: params.classId,
        semester: params.semester,
        studentId: params.studentId,
        columnId: params.columnId,
        score: boundedScore,
        isManualOverride: isManual === 1,
      },
    });

    return { ok: true };
  }

  updateCalculationConfig(
    patch: Partial<GradebookCalculationConfig>,
    activeClassId: string,
    activeSemester: SemesterCode
  ): { ok: boolean; error?: string } {
    if (this.isClassLocked(activeClassId)) {
      return { ok: false, error: 'Sổ điểm đang khóa, không thể thay đổi công thức tính.' };
    }
    const nextConfig: GradebookCalculationConfig = {
      gameAggregationMode: patch.gameAggregationMode ?? this.state.config.gameAggregationMode,
      processWeights: patch.processWeights ?? this.state.config.processWeights,
      tt27Thresholds: patch.tt27Thresholds ?? this.state.config.tt27Thresholds,
    };
    this.persist({ ...this.state, config: nextConfig });
    const syncRes = this.syncAllResultsForClass(activeClassId, activeSemester);
    this.appendAuditLog(
      'UPDATE_CALC_CONFIG',
      `Cập nhật công thức TT27 (Game: ${nextConfig.gameAggregationMode}, Ngưỡng T >= ${nextConfig.tt27Thresholds.goodMin})`
    );
    return { ok: syncRes.ok, error: syncRes.ok ? undefined : syncRes.message };
  }

  /* ==========================================================================
   * HỌC BẠ THÔNG TƯ 27 & KHÓA SỔ (TAB 3)
   * ======================================================================== */

  updateReportCard(
    classId: string,
    studentId: string,
    semester: SemesterCode,
    patch: Partial<Pick<Tt27ReportCardRow, 'final_rating_tt27' | 'teacher_comment' | 'is_finalized'>>
  ): { ok: boolean; error?: string } {
    if (this.isClassLocked(classId)) {
      return { ok: false, error: 'Sổ điểm đang khóa, không thể sửa đánh giá học bạ.' };
    }

    const now = new Date().toISOString();
    let updated = this.recalculateReportCards(this.state, classId, semester);
    const nextReports = updated.tt27_report_cards.map((r) =>
      r.class_id === classId && r.student_id === studentId && r.semester === semester
        ? { ...r, ...patch, updated_at: now }
        : r
    );

    updated = { ...updated, tt27_report_cards: nextReports };
    this.persist(updated);
    this.syncCoreClassesAndStudents();
    this.notify();

    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'gradebook.updated',
      payload: { classId, semester, studentId, ...patch },
    });
    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'TT27_EVALUATION_UPDATED',
      payload: { studentId, ...patch },
    });

    return { ok: true };
  }

  generateSuggestedComments(
    classId: string,
    semester: SemesterCode,
    overwriteExisting = false
  ): { ok: boolean; updatedCount: number; error?: string } {
    if (this.isClassLocked(classId)) {
      return { ok: false, updatedCount: 0, error: 'Sổ điểm đang khóa.' };
    }

    let updated = this.recalculateReportCards(this.state, classId, semester);
    const now = new Date().toISOString();
    const studentMap = new Map(updated.students.map((s) => [s.id, s]));
    let count = 0;

    const nextReports = updated.tt27_report_cards.map((rc) => {
      if (rc.class_id !== classId || rc.semester !== semester) return rc;
      if (!overwriteExisting && rc.teacher_comment.trim().length > 0) return rc;
      const st = studentMap.get(rc.student_id);
      if (!st) return rc;
      count += 1;
      return {
        ...rc,
        teacher_comment: generateTt27CommentSuggestion({
          student: st,
          avgRegular: rc.avg_regular,
          avgGame: rc.avg_game,
          avgProcess: rc.avg_process,
          examScore: rc.exam_score,
          rating: rc.final_rating_tt27,
        }),
        updated_at: now,
      };
    });

    updated = { ...updated, tt27_report_cards: nextReports };
    this.persist(updated);
    this.syncCoreClassesAndStudents();
    this.notify();

    return { ok: true, updatedCount: count };
  }

  finalizeReportCards(
    classId: string,
    semester: SemesterCode,
    finalized: boolean
  ): { ok: boolean; error?: string } {
    if (this.isClassLocked(classId)) {
      return { ok: false, error: 'Sổ điểm đang khóa.' };
    }
    const now = new Date().toISOString();
    let updated = this.recalculateReportCards(this.state, classId, semester);
    const nextReports = updated.tt27_report_cards.map((r) =>
      r.class_id === classId && r.semester === semester
        ? { ...r, is_finalized: (finalized ? 1 : 0) as 0 | 1, updated_at: now }
        : r
    );
    updated = { ...updated, tt27_report_cards: nextReports };
    this.persist(updated);
    this.appendAuditLog(
      finalized ? 'FINALIZE_REPORT_CARD' : 'UNFINALIZE_REPORT_CARD',
      `${finalized ? 'Chốt' : 'Mở chốt'} học bạ lớp ${classId} (${semester})`
    );
    this.notify();
    return { ok: true };
  }

  toggleClassLock(classId: string): boolean {
    const current = this.isClassLocked(classId);
    const nextLocked = !current;
    const now = new Date().toISOString();
    const updatedClasses = this.state.classes.map((c) =>
      c.id === classId
        ? { ...c, is_gradebook_locked: (nextLocked ? 1 : 0) as 0 | 1, updated_at: now }
        : c
    );
    this.persist({ ...this.state, classes: updatedClasses });
    permissionAuth.setGradebookLocked(nextLocked);
    this.notify();

    eventBus.emit({
      fromModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'gradebook.lock_toggled',
      payload: { classId, is_gradebook_locked: nextLocked ? 1 : 0 },
    });

    return nextLocked;
  }

  ensureSemesterInitialized(classId: string, semester: SemesterCode): void {
    const hasCols = this.state.grade_columns.some(
      (c) => c.class_id === classId && c.semester === semester
    );
    const hasReports = this.state.tt27_report_cards.some(
      (r) => r.class_id === classId && r.semester === semester
    );
    if (hasCols && hasReports) return;
    const next = this.recalculateReportCards(this.state, classId, semester);
    this.persist(next);
    this.notify();
  }
}

export const gradebookStore = new GradebookModuleStore();
