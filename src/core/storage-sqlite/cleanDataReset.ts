import { eventBus } from '../event-bus/EventBus';
import { sqliteStorage } from './SqliteStorage';

const MODULE_STORAGE_KEYS = [
  'dclab_modular_sqlite_v1',
  'lab_system_gradebook_tt27_v2',
  'dclab_module_seating_map_v1',
  'dclab_seating_sync_v1',
  'dclab_class_monitor_v1',
  'dclab_quiz_exam_v1',
  'dclab_interactive_lesson_v1',
  'dclab_activities_hub_v1',
];

const CLEAN_MIGRATION_FLAGS = [
  'dclab_clean_sqlite_v1',
  'dclab_clean_gb_v1',
  'dclab_clean_seating_map_v1',
  'dclab_clean_seating_sync_v1',
  'dclab_clean_monitor_v1',
];

/**
 * Xóa toàn bộ dữ liệu mẫu/kiểm thử cũ và đưa toàn hệ thống về trạng thái dữ liệu sạch.
 * Phát sự kiện `SYSTEM_DATA_RESET` qua EventBus để các module độc lập tự đặt lại store của mình.
 */
export function resetAllMockAndSessionData(sourceModule = 'system'): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      for (const key of MODULE_STORAGE_KEYS) {
        window.localStorage.removeItem(key);
      }
      for (const flag of CLEAN_MIGRATION_FLAGS) {
        window.localStorage.setItem(flag, '1');
      }
    }
  } catch {
    // Bỏ qua nếu trình duyệt hạn chế localStorage
  }

  sqliteStorage.resetToCleanDatabase();

  eventBus.emit({
    fromModule: sourceModule,
    channel: 'event',
    eventOrCommand: 'SYSTEM_DATA_RESET',
    payload: {
      reason: 'clean_reset',
      timestamp: new Date().toISOString(),
    },
  });
}
