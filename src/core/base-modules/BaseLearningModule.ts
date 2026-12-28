import { eventBus } from '../event-bus/EventBus';
import { sqliteStorage } from '../storage-sqlite/SqliteStorage';
import { LearningResultRow } from '../types';

export interface ActivityPluginManifest {
  id: string;
  title: string;
  type: 'game' | 'learning_tool' | 'external_embed';
  version: string;
  author: string;
  subject: string;
  gradeRange: string;
  maxScore: number;
  description: string;
}

export interface ActivityScoreSubmission {
  studentId: string;
  classId: string;
  machineId: string;
  score: number;
  durationSec: number;
}

/**
 * Lớp cơ sở cho mọi trò chơi học tập mở rộng (VD: Trò chơi ghép hình, Đuổi hình bắt chữ...).
 * Module mới chỉ cần kế thừa BaseGameModule, khai báo manifest và gọi submitScore()
 * mà không cần chỉnh sửa tầng lõi hay module Sổ điểm TT27.
 */
export abstract class BaseGameModule {
  abstract readonly manifest: ActivityPluginManifest;

  private emergencyUnsub?: () => void;

  getManifest(): ActivityPluginManifest {
    return this.manifest;
  }

  protected computeTt27Suggestion(score: number, maxScore: number): 'T' | 'H' | 'C' {
    const ratio = maxScore > 0 ? score / maxScore : 0;
    if (ratio >= 0.8) return 'T';
    if (ratio >= 0.5) return 'H';
    return 'C';
  }

  submitScore(input: ActivityScoreSubmission): LearningResultRow {
    const result: LearningResultRow = {
      id: `res_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      studentId: input.studentId,
      classId: input.classId,
      machineId: input.machineId,
      sourceModule: `activities-hub:${this.manifest.id}`,
      activityTitle: this.manifest.title,
      score: input.score,
      maxScore: this.manifest.maxScore,
      durationSec: input.durationSec,
      tt27Suggested: this.computeTt27Suggestion(input.score, this.manifest.maxScore),
      submittedAt: new Date().toISOString(),
    };

    sqliteStorage.insert('learning_results', result);

    eventBus.emit({
      fromModule: 'activities-hub',
      toModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'LEARNING_RESULT_SUBMITTED',
      targetMachineIds: [input.machineId],
      payload: {
        resultId: result.id,
        pluginId: this.manifest.id,
        studentId: input.studentId,
        score: result.score,
        maxScore: result.maxScore,
        tt27Suggested: result.tt27Suggested,
      },
    });

    return result;
  }

  subscribeToEmergencyStop(onStop: (reason: string) => void): () => void {
    this.emergencyUnsub?.();
    this.emergencyUnsub = eventBus.on<{ reason?: string }>(
      `plugin:${this.manifest.id}`,
      'EMERGENCY_STOP_ACTIVITY',
      (env) => {
        onStop(env.payload.reason ?? 'Giáo viên đã kích hoạt dừng khẩn cấp.');
      }
    );
    return () => {
      this.emergencyUnsub?.();
    };
  }
}

/**
 * Lớp cơ sở cho các công cụ học tập tương tác (VD: Luyện gõ 10 ngón, Bảng tuần hoàn, Mô phỏng thuật toán).
 */
export abstract class BaseLearningTool {
  abstract readonly manifest: ActivityPluginManifest;

  saveToolPreference(machineId: string, key: string, value: unknown): void {
    try {
      window.localStorage.setItem(
        `dclab_tool_${this.manifest.id}_${machineId}_${key}`,
        JSON.stringify(value)
      );
    } catch {
      // Bỏ qua lỗi bộ nhớ
    }
  }

  loadToolPreference<T>(machineId: string, key: string, fallback: T): T {
    try {
      const raw = window.localStorage.getItem(
        `dclab_tool_${this.manifest.id}_${machineId}_${key}`
      );
      if (raw) return JSON.parse(raw) as T;
    } catch {
      // Dùng mặc định
    }
    return fallback;
  }

  emitToolTelemetry(machineId: string, action: string, detail: Record<string, unknown>): void {
    eventBus.emit({
      fromModule: `tool:${this.manifest.id}`,
      toModule: 'lab-monitor-control',
      channel: 'telemetry',
      eventOrCommand: 'LEARNING_TOOL_EVENT',
      targetMachineIds: [machineId],
      payload: { action, ...detail },
    });
  }
}
