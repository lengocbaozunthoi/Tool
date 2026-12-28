import { useMemo, useState } from 'react';
import { eventBus } from '../../../../core/event-bus/EventBus';
import { useSqliteData } from '../../../../core/hooks/useCoreStore';
import { sqliteStorage } from '../../../../core/storage-sqlite/SqliteStorage';
import { FileTransferJobRow, ModuleManifest } from '../../../../core/types';
import { UiModuleAdapter } from '../../../adapters/types';
import manifestJson from '../manifest.json';

export const fileExchangeManifest = manifestJson as ModuleManifest;

export interface VirtualFileNode {
  name: string;
  path: string;
  type: 'folder' | 'file';
  sizeKb?: number;
}

export const TEACHER_MOCK_FILES: VirtualFileNode[] = [
  { name: 'Tuan14_Scratch_Mau.sb3', path: 'D:/GiaoAn/Lop5/Tuan14_Scratch_Mau.sb3', type: 'file', sizeKb: 420 },
  { name: 'Bo_Hinh_Ghep_Linh_Kien/', path: 'D:/GiaoAn/Lop5/Bo_Hinh_Ghep_Linh_Kien/', type: 'folder' },
  { name: 'HuongDan_ThucHanh_Word.docx', path: 'D:/GiaoAn/Lop5/HuongDan_ThucHanh_Word.docx', type: 'file', sizeKb: 185 },
  { name: 'DuLieu_Mau_Excel.xlsx', path: 'D:/GiaoAn/Lop5/DuLieu_Mau_Excel.xlsx', type: 'file', sizeKb: 64 },
];

export const STUDENT_MOCK_FILES: VirtualFileNode[] = [
  { name: 'BaiLam_Scratch_PC01.sb3', path: 'C:/DCLab_NopBai/BaiLam_Scratch_PC01.sb3', type: 'file', sizeKb: 312 },
  { name: 'ThucHanh_ThuMuc.zip', path: 'C:/DCLab_NopBai/ThucHanh_ThuMuc.zip', type: 'file', sizeKb: 890 },
  { name: 'BaiVe_Paint.png', path: 'C:/DCLab_NopBai/BaiVe_Paint.png', type: 'file', sizeKb: 128 },
];

export const fileExchangeDomainService = {
  sendFilesToMachines(params: {
    jobName: string;
    sourcePath: string;
    targetPath: string;
    targetMachineIds: string[];
    includeSubfolders: boolean;
    openImmediately: boolean;
    className: string;
  }): FileTransferJobRow {
    const job: FileTransferJobRow = {
      id: `job_${Date.now().toString(36)}`,
      direction: 'send',
      jobName: params.jobName,
      sourcePath: params.sourcePath,
      targetPath: params.targetPath,
      targetMachineIds: params.targetMachineIds,
      includeSubfolders: params.includeSubfolders,
      openImmediately: params.openImmediately,
      extractZip: false,
      clearOldFiles: false,
      academicYear: '2026-2027',
      semester: 'HK1',
      className: params.className,
      status: 'completed',
      processedCount: params.targetMachineIds.length,
      createdAt: new Date().toISOString(),
    };

    sqliteStorage.insert('file_transfer_jobs', job);
    eventBus.emit({
      fromModule: 'file-exchange',
      channel: 'command',
      eventOrCommand: 'FILES_SENT_TO_STUDENTS',
      targetMachineIds: params.targetMachineIds,
      payload: {
        jobId: job.id,
        fileName: params.jobName,
        targetPath: params.targetPath,
        openImmediately: params.openImmediately,
      },
    });
    return job;
  },

  collectAssignments(params: {
    turnName: string;
    sourcePath: string;
    academicYear: string;
    semester: string;
    className: string;
    extractZip: boolean;
    clearOldFiles: boolean;
    targetMachineIds: string[];
  }): FileTransferJobRow {
    const job: FileTransferJobRow = {
      id: `job_${Date.now().toString(36)}`,
      direction: 'collect',
      jobName: params.turnName,
      sourcePath: params.sourcePath,
      targetPath: `D:/BaiDaNop/${params.academicYear}/${params.semester}/${params.className}/`,
      targetMachineIds: params.targetMachineIds,
      includeSubfolders: true,
      openImmediately: false,
      extractZip: params.extractZip,
      clearOldFiles: params.clearOldFiles,
      academicYear: params.academicYear,
      semester: params.semester,
      className: params.className,
      status: 'completed',
      processedCount: params.targetMachineIds.length,
      createdAt: new Date().toISOString(),
    };

    sqliteStorage.insert('file_transfer_jobs', job);
    eventBus.emit({
      fromModule: 'file-exchange',
      channel: 'command',
      eventOrCommand: 'ASSIGNMENTS_COLLECTED',
      targetMachineIds: params.targetMachineIds,
      payload: {
        jobId: job.id,
        namingRule: 'Tên máy - Tên học sinh',
        extractZip: params.extractZip,
        clearOldFiles: params.clearOldFiles,
      },
    });
    return job;
  },
};

export function useFileExchangeAdapter() {
  const db = useSqliteData();
  const [selectedTeacherFile, setSelectedTeacherFile] = useState(
    TEACHER_MOCK_FILES[0].path
  );
  const [selectedMachineId, setSelectedMachineId] = useState(db.machines[0]?.id ?? '');
  const [archiveYear, setArchiveYear] = useState('2026-2027');
  const [archiveSemester, setArchiveSemester] = useState('HK1');
  const [archiveClass, setArchiveClass] = useState('ALL');

  const onlineMachineIds = useMemo(
    () => db.machines.filter((m) => m.powerState === 'online').map((m) => m.id),
    [db.machines]
  );

  const archivedJobs = useMemo(
    () =>
      db.file_transfer_jobs.filter(
        (j) =>
          j.direction === 'collect' &&
          j.academicYear === archiveYear &&
          j.semester === archiveSemester &&
          (archiveClass === 'ALL' || j.className === archiveClass)
      ),
    [db.file_transfer_jobs, archiveYear, archiveSemester, archiveClass]
  );

  const viewModel = {
    classes: db.classes,
    machines: db.machines,
    onlineMachineIds,
    students: db.students,
    seats: db.seat_assignments,
    jobs: db.file_transfer_jobs,
    archivedJobs,
    teacherFiles: TEACHER_MOCK_FILES,
    studentFiles: STUDENT_MOCK_FILES,
    selectedTeacherFile,
    selectedMachineId,
    archiveYear,
    archiveSemester,
    archiveClass,
  };

  const actions = {
    selectTeacherFile: setSelectedTeacherFile,
    selectMachineId: setSelectedMachineId,
    setArchiveYear,
    setArchiveSemester,
    setArchiveClass,
    sendSelectedFile: (includeSubfolders: boolean, openImmediately: boolean) => {
      const fileName = selectedTeacherFile.split('/').filter(Boolean).pop() ?? 'TuLieu';
      fileExchangeDomainService.sendFilesToMachines({
        jobName: `Gửi ${fileName}`,
        sourcePath: selectedTeacherFile,
        targetPath: 'C:/DCLab_NhanBai/Tuan14/',
        targetMachineIds: onlineMachineIds,
        includeSubfolders,
        openImmediately,
        className: archiveClass === 'ALL' ? '' : archiveClass,
      });
    },
    collectAssignments: (turnName: string, extractZip: boolean, clearOldFiles: boolean) => {
      fileExchangeDomainService.collectAssignments({
        turnName: turnName.trim() || 'Thu bài theo lượt',
        sourcePath: 'C:/DCLab_NopBai/',
        academicYear: archiveYear,
        semester: archiveSemester,
        className: archiveClass === 'ALL' ? '' : archiveClass,
        extractZip,
        clearOldFiles,
        targetMachineIds: onlineMachineIds,
      });
    },
  };

  return { viewModel, actions } satisfies UiModuleAdapter<typeof viewModel, typeof actions>;
}
