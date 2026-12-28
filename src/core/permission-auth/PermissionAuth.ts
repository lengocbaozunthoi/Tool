import { eventBus } from '../event-bus/EventBus';
import { sqliteStorage } from '../storage-sqlite/SqliteStorage';
import { AuthSession, UserRole } from '../types';

const AUTH_STORAGE_KEY = 'dclab_modular_auth_v1';

const DEFAULT_SESSION: AuthSession = {
  userId: 'usr_teacher_01',
  displayName: 'Cô Nguyễn Thị Minh Anh',
  email: 'minhanh.tin@dclab.edu.vn',
  role: 'admin',
  allowedCampusIds: ['*'],
  allowedClassIds: ['*'],
  gradebookLocked: false,
};

class CorePermissionAuth {
  private session: AuthSession;
  private listeners: Set<() => void> = new Set();

  constructor() {
    this.session = this.load();
  }

  private load(): AuthSession {
    try {
      const raw = window.localStorage.getItem(AUTH_STORAGE_KEY);
      if (raw) return JSON.parse(raw) as AuthSession;
    } catch {
      // Dùng phiên mặc định nếu lỗi đọc bộ nhớ
    }
    return DEFAULT_SESSION;
  }

  private save(next: AuthSession): void {
    this.session = next;
    try {
      window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Bỏ qua lỗi ghi bộ nhớ
    }
    for (const l of this.listeners) l();
  }

  getSession(): AuthSession {
    return this.session;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  switchRole(role: UserRole): void {
    const next: AuthSession =
      role === 'admin'
        ? {
            ...this.session,
            role: 'admin',
            displayName: 'Cô Nguyễn Thị Minh Anh (Quản trị)',
            allowedCampusIds: ['*'],
            allowedClassIds: ['*'],
          }
        : {
            ...this.session,
            role: 'teacher',
            displayName: 'Giáo viên Tin học',
            allowedCampusIds: ['*'],
            allowedClassIds: ['*'],
          };
    this.save(next);
    eventBus.emit({
      fromModule: 'permission-auth',
      channel: 'audit',
      eventOrCommand: 'AUTH_ROLE_CHANGED',
      payload: { role: next.role, displayName: next.displayName },
    });
  }

  setGradebookLocked(locked: boolean): void {
    this.save({ ...this.session, gradebookLocked: locked });
    sqliteStorage.insert('module_audit_logs', {
      id: `log_${Date.now().toString(36)}`,
      moduleId: 'gradebook-tt27',
      action: locked ? 'LOCK_GRADEBOOK' : 'UNLOCK_GRADEBOOK',
      actor: this.session.displayName,
      detail: locked
        ? 'Đã khóa sổ điểm Thông tư 27, chặn chỉnh sửa trực tiếp.'
        : 'Đã mở khóa sổ điểm Thông tư 27 để nhập/cập nhật đánh giá.',
      createdAt: new Date().toISOString(),
    });
    eventBus.emit({
      fromModule: 'permission-auth',
      toModule: 'gradebook-tt27',
      channel: 'event',
      eventOrCommand: 'GRADEBOOK_LOCK_STATE_CHANGED',
      payload: { gradebookLocked: locked },
    });
  }

  canAccessClass(classId: string): boolean {
    if (this.session.role === 'admin') return true;
    if (this.session.allowedClassIds.includes('*')) return true;
    return this.session.allowedClassIds.includes(classId);
  }

  canModifyModuleCore(): boolean {
    return this.session.role === 'admin';
  }
}

export const permissionAuth = new CorePermissionAuth();
