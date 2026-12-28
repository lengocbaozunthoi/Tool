import React from 'react';
import {
  ArrowUpDown,
  Building2,
  Cpu,
  GraduationCap,
  Image,
  Target,
  X,
} from 'lucide-react';
import {
  ImageQualityMode,
  MachineSortMode,
  TargetScopeMode,
} from '../ui-bridge/UiBridge';
import { uiBridge, useSharedUiBridge } from '../ui-bridge/UiBridgeProvider';

interface ContextControlBarProps {
  activeNavId: string;
  onSelectNav: (id: string) => void;
}

export const ContextControlBar: React.FC<ContextControlBarProps> = ({
  activeNavId,
  onSelectNav,
}) => {
  const {
    campuses,
    selectedCampusId,
    setSelectedCampusId,
    campusClasses,
    activeClass,
    activeClassStudentCount,
    campusMachines,
    onlineCount,
    offlineCount,
    sortMode,
    setSortMode,
    imageQuality,
    setImageQuality,
    targetScope,
    setTargetScope,
    selectedMachineIds,
    lastActionNotice,
    clearNotice,
  } = useSharedUiBridge();

  const activeCampus = campuses.find((c) => c.id === selectedCampusId);
  const campusTitle = activeCampus
    ? `${activeCampus.name}${activeCampus.isolated ? ' (Cô lập)' : ''}`
    : 'Chọn phân hiệu';

  const classTitle = activeClass
    ? `Lớp ${activeClass.name} · GV: ${activeClass.homeroomTeacher} (${activeClassStudentCount} HS)`
    : 'Chọn lớp đang học';

  const sortLabels: Record<MachineSortMode, string> = {
    code: 'Theo mã máy',
    online_first: 'Trực tuyến trước',
    cpu_desc: 'Theo tải CPU',
  };

  const qualityLabels: Record<ImageQualityMode, string> = {
    auto: 'Tự động (theo đường truyền)',
    hd: 'Cao (HD 1080p)',
    low_bandwidth: 'Tiết kiệm băng thông LAN',
  };

  const scopeLabels: Record<TargetScopeMode, string> = {
    all: `Tất cả máy (${campusMachines.length})`,
    selected: `Máy đang chọn (${selectedMachineIds.length})`,
  };

  const selectCls =
    'h-[24px] min-w-0 flex-[1_1_0] max-w-[170px] rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-1.5 min-[1367px]:px-2 py-0 text-[11px] min-[1367px]:text-xs font-medium text-slate-900 dark:text-slate-100 text-ellipsis overflow-hidden whitespace-nowrap focus:outline-none focus:ring-1 focus:ring-blue-500';

  return (
    <div className="h-9 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-2 min-[1367px]:px-3 flex flex-nowrap items-center gap-2 overflow-x-auto overflow-y-hidden text-[11px] min-[1367px]:text-xs shrink-0 [scrollbar-width:thin]">
      {/* 1. Phân hiệu */}
      <label
        className="inline-flex items-center gap-1 min-w-[156px] max-w-[260px] flex-[1_1_0] text-slate-600 dark:text-slate-300 whitespace-nowrap"
        title={`Phân hiệu: ${campusTitle}`}
      >
        <Building2 className="h-3.5 w-3.5 text-slate-400 shrink-0" />
        <span className="font-medium whitespace-nowrap shrink-0">Phân hiệu:</span>
        <select
          value={selectedCampusId}
          onChange={(e) => setSelectedCampusId(e.target.value)}
          title={campusTitle}
          className={selectCls}
        >
          {campuses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {c.isolated ? ' (Cô lập)' : ''}
            </option>
          ))}
        </select>
      </label>

      {/* 2. Lớp đang học + (0 HS) */}
      <label
        className="inline-flex items-center gap-1 min-w-[215px] max-w-[315px] flex-[1.2_1_0] text-slate-600 dark:text-slate-300 whitespace-nowrap"
        title={`Lớp đang học: ${classTitle}`}
      >
        <GraduationCap className="h-3.5 w-3.5 text-slate-400 shrink-0" />
        <span className="font-medium whitespace-nowrap shrink-0">Lớp đang học:</span>
        <select
          value={activeClass?.id ?? ''}
          onChange={(e) => {
            if (e.target.value) uiBridge.setActiveClass(e.target.value);
          }}
          disabled={campusClasses.length === 0}
          title={classTitle}
          className={selectCls}
        >
          {campusClasses.length === 0 ? (
            <option value="">-- Chưa có lớp --</option>
          ) : (
            campusClasses.map((cl) => (
              <option key={cl.id} value={cl.id}>
                Lớp {cl.name} · GV: {cl.homeroomTeacher}
              </option>
            ))
          )}
        </select>
        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap shrink-0">
          ({activeClassStudentCount} HS)
        </span>
      </label>

      {/* 3. Trực tuyến / Ngoại tuyến */}
      <div
        className="inline-flex items-center gap-1.5 text-[11px] min-[1367px]:text-xs tabular-nums whitespace-nowrap shrink-0 px-1.5 border-x border-slate-200 dark:border-slate-800"
        title={`Trực tuyến: ${onlineCount} / Ngoại tuyến: ${offlineCount}`}
      >
        <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap shrink-0">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 inline-block shrink-0" />
          Trực tuyến: {onlineCount}
        </span>
        <span className="text-slate-300 dark:text-slate-700 shrink-0">/</span>
        <span className="inline-flex items-center gap-1 font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
          <span className="h-1.5 w-1.5 rounded-full bg-slate-400 inline-block shrink-0" />
          Ngoại tuyến: {offlineCount}
        </span>
      </div>

      {/* Thông báo thao tác nhanh (chỉ hiện gọn khi có) */}
      {lastActionNotice && (
        <div
          className="inline-flex items-center gap-1 min-w-[70px] max-w-[150px] shrink rounded bg-blue-50 dark:bg-blue-950/50 border border-blue-200/70 dark:border-blue-800/70 px-1.5 h-[22px] text-[11px] font-medium text-blue-700 dark:text-blue-300"
          title={lastActionNotice}
        >
          <span className="truncate min-w-0 flex-1">{lastActionNotice}</span>
          <button
            type="button"
            onClick={clearNotice}
            aria-label="Đóng thông báo"
            className="rounded p-0.5 hover:bg-blue-100 dark:hover:bg-blue-900/60 shrink-0"
          >
            <X className="h-2.5 w-2.5" />
          </button>
        </div>
      )}

      {/* 4. Sắp xếp */}
      <label
        className="inline-flex items-center gap-1 min-w-[148px] max-w-[240px] flex-[1_1_0] ml-auto text-slate-600 dark:text-slate-300 whitespace-nowrap"
        title={`Sắp xếp: ${sortLabels[sortMode]}`}
      >
        <ArrowUpDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
        <span className="whitespace-nowrap shrink-0">Sắp xếp:</span>
        <select
          value={sortMode}
          onChange={(e) => setSortMode(e.target.value as MachineSortMode)}
          title={sortLabels[sortMode]}
          className={selectCls}
        >
          <option value="code">Theo mã máy</option>
          <option value="online_first">Trực tuyến trước</option>
          <option value="cpu_desc">Theo tải CPU</option>
        </select>
      </label>

      {/* 5. Chất lượng ảnh */}
      <label
        className="inline-flex items-center gap-1 min-w-[180px] max-w-[275px] flex-[1.15_1_0] text-slate-600 dark:text-slate-300 whitespace-nowrap"
        title={`Chất lượng ảnh: ${qualityLabels[imageQuality]}`}
      >
        <Image className="h-3.5 w-3.5 text-slate-400 shrink-0" />
        <span className="whitespace-nowrap shrink-0">Chất lượng ảnh:</span>
        <select
          value={imageQuality}
          onChange={(e) => setImageQuality(e.target.value as ImageQualityMode)}
          title={qualityLabels[imageQuality]}
          className={selectCls}
        >
          <option value="auto">Tự động (theo đường truyền)</option>
          <option value="hd">Cao (HD 1080p)</option>
          <option value="low_bandwidth">Tiết kiệm băng thông LAN</option>
        </select>
      </label>

      {/* 6. Áp dụng cho + nút icon */}
      <div className="inline-flex items-center gap-1 min-w-[196px] max-w-[295px] flex-[1.15_1_0] shrink-0 whitespace-nowrap">
        <label
          className="inline-flex items-center gap-1 min-w-0 flex-1 text-slate-600 dark:text-slate-300 whitespace-nowrap"
          title={`Áp dụng cho: ${scopeLabels[targetScope]}`}
        >
          <Target className="h-3.5 w-3.5 text-slate-400 shrink-0" />
          <span className="whitespace-nowrap shrink-0">Áp dụng cho:</span>
          <select
            value={targetScope}
            onChange={(e) => setTargetScope(e.target.value as TargetScopeMode)}
            title={scopeLabels[targetScope]}
            className={selectCls}
          >
            <option value="all">Tất cả máy ({campusMachines.length})</option>
            <option value="selected">
              Máy đang chọn ({selectedMachineIds.length})
            </option>
          </select>
        </label>

        <button
          type="button"
          onClick={() => onSelectNav('core-architecture')}
          aria-label="Kiến trúc Lõi"
          className={`inline-flex items-center justify-center h-[24px] w-[24px] rounded border p-0 shrink-0 transition-colors ${
            activeNavId === 'core-architecture'
              ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
              : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
          title="Xem kiến trúc tách lớp UI/Logic, SQLite & EventBus"
        >
          <Cpu className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};
