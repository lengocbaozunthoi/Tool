import { useState } from 'react';
import { eventBus } from '../../../../core/event-bus/EventBus';
import {
  useModuleRegistryList,
  useModuleSnapshots,
  useSqliteData,
} from '../../../../core/hooks/useCoreStore';
import { moduleRegistry } from '../../../../core/module-registry/ModuleRegistry';
import { sqliteStorage } from '../../../../core/storage-sqlite/SqliteStorage';
import { DriveSyncRecord, ModuleManifest } from '../../../../core/types';
import { UiModuleAdapter } from '../../../adapters/types';
import manifestJson from '../manifest.json';

export const techAiUpdaterManifest = manifestJson as ModuleManifest;

export interface RepairLogEntry {
  id: string;
  machineCode: string;
  issue: string;
  resolution: string;
  technician: string;
  date: string;
}

export interface SoftwarePackageItem {
  id: string;
  name: string;
  version: string;
  installedCount: number;
}

const REPAIR_STORAGE_KEY = 'dclab_repair_logs_v1';

const DEFAULT_REPAIRS: RepairLogEntry[] = [
  {
    id: 'rep_01',
    machineCode: 'PC-06',
    issue: 'Mất kết nối LAN nội bộ, không nhận tín hiệu Wake-on-LAN',
    resolution: 'Đã kiểm tra đầu bấm cáp RJ45 tại switch tầng 2, chờ thay dây nhảy.',
    technician: 'Kỹ thuật viên AI + Thầy Bảo',
    date: '2026-12-15',
  },
  {
    id: 'rep_02',
    machineCode: 'PC-03',
    issue: 'Thiếu font tiếng Việt khi mở bài tập Word mẫu',
    resolution: 'Đã triển khai gói Font TCVN3/Unicode qua lệnh cài đặt hàng loạt.',
    technician: 'Kỹ thuật viên AI',
    date: '2026-12-14',
  },
];

const DEFAULT_SOFTWARE: SoftwarePackageItem[] = [
  { id: 'sw_01', name: 'Scratch 3.0 Desktop', version: '3.29.1', installedCount: 9 },
  { id: 'sw_02', name: 'RapidTyping 5', version: '5.4', installedCount: 9 },
  { id: 'sw_03', name: 'MSWLogo 6.5b', version: '6.5', installedCount: 8 },
  { id: 'sw_04', name: 'Unikey 4.6 RC2', version: '4.6', installedCount: 10 },
];

export const updaterDomainService = {
  getRepairLogs(): RepairLogEntry[] {
    try {
      const raw = window.localStorage.getItem(REPAIR_STORAGE_KEY);
      if (raw) return JSON.parse(raw) as RepairLogEntry[];
    } catch {
      // Dùng mặc định
    }
    return DEFAULT_REPAIRS;
  },

  addRepairLog(entry: Omit<RepairLogEntry, 'id' | 'date'>): RepairLogEntry[] {
    const current = this.getRepairLogs();
    const next: RepairLogEntry[] = [
      {
        ...entry,
        id: `rep_${Date.now().toString(36)}`,
        date: new Date().toISOString().slice(0, 10),
      },
      ...current,
    ];
    try {
      window.localStorage.setItem(REPAIR_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Bỏ qua lỗi ghi
    }
    return next;
  },

  getSoftwarePackages(): SoftwarePackageItem[] {
    return DEFAULT_SOFTWARE;
  },

  runDiagnostics(): { okCount: number; warningCount: number; summary: string } {
    const machines = sqliteStorage.getAll('machines');
    const okCount = machines.filter((m) => m.powerState === 'online' && m.networkOk).length;
    const warningCount = machines.length - okCount;
    const summary = `Kiểm tra hoàn tất: ${okCount}/${machines.length} máy đạt chuẩn Phần cứng/LAN/Internet.`;

    eventBus.emit({
      fromModule: 'tech-ai-updater',
      channel: 'telemetry',
      eventOrCommand: 'SYSTEM_DIAGNOSTIC_RUN',
      payload: { okCount, warningCount, summary },
    });

    return { okCount, warningCount, summary };
  },

  deploySoftware(softwareName: string, action: 'install' | 'uninstall'): void {
    sqliteStorage.insert('module_audit_logs', {
      id: `log_${Date.now().toString(36)}`,
      moduleId: 'tech-ai-updater',
      action: action === 'install' ? 'INSTALL_SOFTWARE' : 'UNINSTALL_SOFTWARE',
      actor: 'Kỹ thuật viên AI',
      detail: `${action === 'install' ? 'Cài đặt' : 'Gỡ bỏ'} hàng loạt gói "${softwareName}" trên các máy trực tuyến.`,
      createdAt: new Date().toISOString(),
    });
    eventBus.emit({
      fromModule: 'tech-ai-updater',
      channel: 'command',
      eventOrCommand: 'SOFTWARE_DEPLOYED',
      targetMachineIds: ['*'],
      payload: { softwareName, action },
    });
  },
};

export function useTechAiUpdaterAdapter() {
  const db = useSqliteData();
  const modules = useModuleRegistryList();
  const snapshots = useModuleSnapshots();
  const [repairLogs, setRepairLogs] = useState<RepairLogEntry[]>(() =>
    updaterDomainService.getRepairLogs()
  );
  const [diagSummary, setDiagSummary] = useState<string>('');
  const [upgradeNotice, setUpgradeNotice] = useState<string>('');
  const [exportPreview, setExportPreview] = useState<string>('');
  const [driveHistory, setDriveHistory] = useState<DriveSyncRecord[]>(() =>
    sqliteStorage.getDriveSyncHistory()
  );

  const viewModel = {
    machines: db.machines,
    modules,
    snapshots,
    repairLogs,
    softwarePackages: updaterDomainService.getSoftwarePackages(),
    diagSummary,
    upgradeNotice,
    exportPreview,
    driveHistory,
  };

  const actions = {
    runDiagnostics: () => {
      const res = updaterDomainService.runDiagnostics();
      setDiagSummary(res.summary);
    },
    deploySoftware: updaterDomainService.deploySoftware,
    addRepairLog: (machineCode: string, issue: string, resolution: string) => {
      const next = updaterDomainService.addRepairLog({
        machineCode,
        issue,
        resolution,
        technician: 'Giáo viên & Kỹ thuật viên AI',
      });
      setRepairLogs(next);
    },
    upgradeModule: (params: {
      moduleId: string;
      newVersion: string;
      source: 'file' | 'github' | 'prompt';
      changelog: string;
    }) => {
      const res = moduleRegistry.upgradeModule(params);
      if (res.ok) {
        setUpgradeNotice(
          `Đã chụp bản sao lưu ${res.snapshotId} và cập nhật "${params.moduleId}" lên v${params.newVersion} (${params.source}).`
        );
      }
    },
    rollbackModule: (moduleId: string, snapshotId: string, version: string) => {
      moduleRegistry.rollbackModule(moduleId, snapshotId);
      setUpgradeNotice(
        `Đã khôi phục module "${moduleId}" về bản ổn định v${version}.`
      );
    },
    exportJsonBackup: () => setExportPreview(sqliteStorage.exportJson()),
    exportSqlDump: () => setExportPreview(sqliteStorage.exportSqlDump()),
    importJsonBackup: (jsonText: string) => {
      const res = sqliteStorage.importJson(jsonText);
      setExportPreview(res.message);
      return res;
    },
    syncGoogleDrive: (folderName: string) => {
      const rec = sqliteStorage.syncToGoogleDriveFolder(folderName);
      setDriveHistory(sqliteStorage.getDriveSyncHistory());
      setExportPreview(
        `Đã đồng bộ ${rec.itemCount} bản ghi lên "${rec.folderPath}" lúc ${new Date(
          rec.syncedAt
        ).toLocaleTimeString('vi-VN')}.`
      );
    },
    resetMockData: () => {
      sqliteStorage.resetMockData();
      setExportPreview('-- Đã khôi phục dữ liệu mẫu ban đầu thành công.');
    },
  };

  return { viewModel, actions } satisfies UiModuleAdapter<typeof viewModel, typeof actions>;
}
