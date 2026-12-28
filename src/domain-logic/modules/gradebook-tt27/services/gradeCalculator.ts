import {
  GameAggregationMode,
  GradebookCalculationConfig,
  GradebookLearningResultRow,
  GradebookStudentRow,
  ProcessWeights,
  SemesterCode,
  Tt27Rating,
  Tt27Thresholds,
} from '../state/types';

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Chuẩn hóa điểm từ hoạt động tương tác (Game / Luyện tập) về thang điểm 10 (tối đa 10.0).
 */
export function normalizeActivityScore(params: {
  rawScore: number;
  maxRawScore?: number;
  accuracyPct?: number;
}): number {
  const { rawScore, maxRawScore, accuracyPct } = params;
  let score10 = 0;

  if (typeof maxRawScore === 'number' && maxRawScore > 0) {
    score10 = (rawScore / maxRawScore) * 10;
  } else if (typeof accuracyPct === 'number' && accuracyPct >= 0) {
    score10 = accuracyPct / 10;
  } else {
    score10 = rawScore <= 10 ? rawScore : rawScore / 10;
  }

  const clamped = Math.max(0, Math.min(10, score10));
  return round1(clamped);
}

/**
 * Tổng hợp điểm trung bình Game tương tác theo quy tắc cấu hình.
 * Tự động bỏ qua các lượt vắng / chưa tham gia (không có bản ghi hoặc điểm < 0).
 */
export function aggregateGameScores(
  attempts: GradebookLearningResultRow[],
  mode: GameAggregationMode
): number | null {
  const valid = attempts.filter(
    (a) =>
      (a.source_type === 'game' || a.source_module.startsWith('activities-hub')) &&
      Number.isFinite(a.normalized_score) &&
      a.normalized_score >= 0
  );

  if (valid.length === 0) return null;

  if (mode === 'highest') {
    return round1(Math.max(...valid.map((v) => v.normalized_score)));
  }

  if (mode === 'latest_session') {
    const sorted = [...valid].sort((a, b) =>
      b.submitted_at.localeCompare(a.submitted_at)
    );
    const latestSessionId = sorted[0]?.session_id;
    const sessionItems = latestSessionId
      ? sorted.filter((item) => item.session_id === latestSessionId)
      : [sorted[0]];
    const sum = sessionItems.reduce((acc, item) => acc + item.normalized_score, 0);
    return round1(sum / sessionItems.length);
  }

  if (mode === 'drop_lowest_if_ge3' && valid.length >= 3) {
    const sortedAsc = [...valid]
      .map((v) => v.normalized_score)
      .sort((a, b) => a - b);
    const kept = sortedAsc.slice(1);
    const sum = kept.reduce((acc, val) => acc + val, 0);
    return round1(sum / kept.length);
  }

  // Mặc định: Trung bình cộng các lượt đã tham gia
  const sum = valid.reduce((acc, item) => acc + item.normalized_score, 0);
  return round1(sum / valid.length);
}

/**
 * Tính điểm Đánh giá qua quá trình học theo trọng số (mặc định 0.50 Thực hành / 0.30 Tham gia / 0.20 Chuyên cần).
 */
export function computeProcessScore(
  practice: number | null,
  participation: number | null,
  attendance: number | null,
  weights: ProcessWeights
): number | null {
  const parts: Array<{ value: number; weight: number }> = [];
  if (practice !== null && Number.isFinite(practice)) {
    parts.push({ value: practice, weight: Math.max(0, weights.practice) });
  }
  if (participation !== null && Number.isFinite(participation)) {
    parts.push({ value: participation, weight: Math.max(0, weights.participation) });
  }
  if (attendance !== null && Number.isFinite(attendance)) {
    parts.push({ value: attendance, weight: Math.max(0, weights.attendance) });
  }

  if (parts.length === 0) return null;

  const totalWeight = parts.reduce((acc, p) => acc + p.weight, 0);
  if (totalWeight <= 0) {
    const simpleAvg = parts.reduce((acc, p) => acc + p.value, 0) / parts.length;
    return round1(simpleAvg);
  }

  const weightedSum = parts.reduce((acc, p) => acc + p.value * p.weight, 0);
  return round1(weightedSum / totalWeight);
}

/**
 * Chọn điểm Kiểm tra định kỳ (quiz-exam):
 * Chỉ lấy bài thi hợp lệ chính thức của học kỳ, KHÔNG cộng dồn hay chia trung bình khi học sinh nộp lại do rớt mạng.
 */
export function selectOfficialExamScore(
  submissions: GradebookLearningResultRow[],
  semester: SemesterCode
): number | null {
  const examItems = submissions.filter(
    (s) =>
      (s.source_type === 'exam' || s.source_module === 'quiz-exam') &&
      (semester === 'CN' ? true : s.semester === semester)
  );

  if (examItems.length === 0) return null;

  const official = examItems.filter((item) => item.is_official_exam !== false);
  const pool = official.length > 0 ? official : examItems;

  // Nhóm theo source_id để tránh cộng dồn nhiều lần gửi lại của cùng 1 đề thi
  const sortedDesc = [...pool].sort((a, b) =>
    b.submitted_at.localeCompare(a.submitted_at)
  );
  return round1(sortedDesc[0].normalized_score);
}

/**
 * Quy đổi điểm số về mức đánh giá Thông tư 27 (T / H / C).
 */
export function mapScoreToTt27(
  score: number | null,
  thresholds: Tt27Thresholds
): Tt27Rating {
  if (score === null || !Number.isFinite(score)) return 'H';
  if (score >= thresholds.goodMin) return 'T';
  if (score >= thresholds.completeMin) return 'H';
  return 'C';
}

/**
 * Tổng hợp điểm quy đổi & xếp loại Thông tư 27 cuối kỳ cho 1 học sinh.
 */
export function computeTt27Summary(params: {
  avgRegular: number | null;
  avgGame: number | null;
  avgProcess: number | null;
  examScore: number | null;
  config: GradebookCalculationConfig;
}): {
  compositeScore: number | null;
  rating: Tt27Rating;
} {
  const { avgRegular, avgGame, avgProcess, examScore, config } = params;

  const parts: Array<{ value: number; weight: number }> = [];
  if (avgRegular !== null) parts.push({ value: avgRegular, weight: 0.25 });
  if (avgGame !== null) parts.push({ value: avgGame, weight: 0.15 });
  if (avgProcess !== null) parts.push({ value: avgProcess, weight: 0.2 });
  if (examScore !== null) parts.push({ value: examScore, weight: 0.4 });

  if (parts.length === 0) {
    return { compositeScore: null, rating: 'H' };
  }

  const totalWeight = parts.reduce((acc, p) => acc + p.weight, 0);
  const compositeScore = round1(
    parts.reduce((acc, p) => acc + p.value * p.weight, 0) / totalWeight
  );

  // Tuân thủ Thông tư 27: Nếu có bài KTĐK dưới mức Hoàn thành thì xếp loại C;
  // nếu bài KTĐK đạt >= goodMin và quá trình/thường xuyên ổn định thì xếp loại T.
  let rating = mapScoreToTt27(compositeScore, config.tt27Thresholds);
  if (examScore !== null) {
    if (examScore < config.tt27Thresholds.completeMin) {
      rating = 'C';
    } else if (
      examScore >= config.tt27Thresholds.goodMin &&
      compositeScore >= config.tt27Thresholds.goodMin
    ) {
      rating = 'T';
    } else if (rating === 'T' && examScore < config.tt27Thresholds.goodMin) {
      rating = 'H';
    }
  }

  return { compositeScore, rating };
}

/**
 * Sinh gợi ý nhận xét học bạ theo Thông tư 27/2020/TT-BGDĐT dựa trên điểm thực tế và tiến độ.
 */
export function generateTt27CommentSuggestion(params: {
  student: GradebookStudentRow;
  avgRegular: number | null;
  avgGame: number | null;
  avgProcess: number | null;
  examScore: number | null;
  rating: Tt27Rating;
}): string {
  const { student, avgRegular, avgGame, avgProcess, examScore, rating } = params;
  const firstName = student.full_name.trim().split(/\s+/).slice(-1)[0] || student.full_name;

  if (rating === 'T') {
    const gameClause =
      avgGame !== null && avgGame >= 8.5
        ? 'tích cực tham gia và đạt kết quả cao ở các trò chơi tương tác,'
        : 'tham gia đầy đủ các hoạt động thực hành trên máy,';
    const examClause =
      examScore !== null
        ? `bài kiểm tra định kỳ đạt ${examScore.toFixed(1)} điểm.`
        : 'hoàn thành xuất sắc các nhiệm vụ học tập.';
    return `Em ${firstName} tiếp thu kiến thức Tin học nhanh, thao tác chuột và bàn phím thành thạo; ${gameClause} ${examClause} Biết hỗ trợ bạn trong giờ thực hành.`;
  }

  if (rating === 'H') {
    const practiceNote =
      avgProcess !== null && avgProcess >= 8.0
        ? 'có ý thức giữ gìn thiết bị và thái độ học tập tốt'
        : 'cần rèn thêm tốc độ thao tác và tính cẩn thận khi lưu trữ tệp';
    const regularClause =
      avgRegular !== null
        ? `điểm kiểm tra thường xuyên đạt mức ổn định (${avgRegular.toFixed(1)}),`
        : 'nắm được các thao tác Tin học cơ bản,';
    return `Em ${firstName} ${regularClause} hoàn thành các bài tập trên lớp; ${practiceNote}. Khuyến khích em luyện tập thêm để nâng cao kết quả.`;
  }

  return `Em ${firstName} bước đầu làm quen với thao tác máy tính nhưng còn lúng túng khi thực hành độc lập; cần giáo viên hướng dẫn trực tiếp thêm về kỹ năng quản lý tệp và làm bài kiểm tra trên hệ thống.`;
}
