import {
  GradebookCalculationConfig,
  GradebookDatabaseState,
  GradeColumnRow,
  SemesterCode,
} from './types';

export const DEFAULT_CALCULATION_CONFIG: GradebookCalculationConfig = {
  gameAggregationMode: 'average',
  processWeights: {
    practice: 0.5,
    participation: 0.3,
    attendance: 0.2,
  },
  tt27Thresholds: {
    goodMin: 8.5,
    completeMin: 5.0,
  },
};

export function createDefaultColumnsForClass(
  classId: string,
  semester: SemesterCode,
  createdAt: string
): GradeColumnRow[] {
  const prefix = `${classId}_${semester}`;
  const examLabel =
    semester === 'HK1'
      ? 'KTĐK Cuối HK1'
      : semester === 'HK2'
        ? 'KTĐK Cuối HK2'
        : 'Tổng kết Cả năm';
  return [
    {
      id: `${prefix}_reg_1`,
      class_id: classId,
      semester,
      category: 'regular',
      title: 'TX 1 (Thực hành máy)',
      weight: 1,
      is_auto_synced: 0,
      created_at: createdAt,
    },
    {
      id: `${prefix}_reg_2`,
      class_id: classId,
      semester,
      category: 'regular',
      title: 'TX 2 (Sản phẩm số)',
      weight: 1,
      is_auto_synced: 0,
      created_at: createdAt,
    },
    {
      id: `${prefix}_game_avg`,
      class_id: classId,
      semester,
      category: 'game_avg',
      title: 'TB Game tương tác',
      weight: 1,
      is_auto_synced: 1,
      created_at: createdAt,
    },
    {
      id: `${prefix}_proc_practice`,
      class_id: classId,
      semester,
      category: 'process',
      title: 'QT · Thực hành (50%)',
      weight: 0.5,
      is_auto_synced: 0,
      created_at: createdAt,
    },
    {
      id: `${prefix}_proc_participation`,
      class_id: classId,
      semester,
      category: 'process',
      title: 'QT · Tham gia/Nhóm (30%)',
      weight: 0.3,
      is_auto_synced: 0,
      created_at: createdAt,
    },
    {
      id: `${prefix}_proc_attendance`,
      class_id: classId,
      semester,
      category: 'process',
      title: 'QT · Chuyên cần (20%)',
      weight: 0.2,
      is_auto_synced: 0,
      created_at: createdAt,
    },
    {
      id: `${prefix}_final_exam`,
      class_id: classId,
      semester,
      category: 'final',
      title: examLabel,
      weight: 1,
      is_auto_synced: 1,
      created_at: createdAt,
    },
  ];
}

export function createCleanGradebookDatabase(): GradebookDatabaseState {
  return {
    classes: [],
    students: [],
    grade_columns: [],
    grade_entries: [],
    tt27_report_cards: [],
    learning_results: [],
    config: DEFAULT_CALCULATION_CONFIG,
    activeSession: {
      campusId: 'campus_default',
      classId: '',
      sessionId: '',
      schoolYear: '2026-2027',
    },
  };
}
