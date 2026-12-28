import React from 'react';
import { Building2, GraduationCap, Send, ShieldCheck } from 'lucide-react';
import { useClassManagementBridge } from '../../logic/bridge';

/**
 * Khung giao diện vỏ cho module con: Phân hiệu & Lớp đang học (`campus-class`).
 */
export const CampusClassView: React.FC = () => {
  const {
    state,
    activeCampus,
    contextClasses,
    activeClass,
    contextMachines,
    contextStudents,
    actions,
  } = useClassManagementBridge();

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Cột trái: Phân hiệu & Cô lập máy + Chọn lớp đang học */}
      <div className="lg:col-span-5 space-y-5">
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Building2 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              Phân hiệu &amp; Cô lập phòng máy
            </h3>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              {state.tables.campuses.length} phân hiệu
            </span>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {state.tables.campuses.map((campus) => {
              const isSelected = campus.id === activeCampus?.id;
              return (
                <div
                  key={campus.id}
                  className="py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => actions.campusClass.selectCampus(campus.id)}
                    className="text-left min-w-0 flex-1"
                  >
                    <div
                      className={`font-semibold truncate ${
                        isSelected
                          ? 'text-blue-700 dark:text-blue-400'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {campus.name} · {campus.code}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 truncate">
                      {campus.address}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      actions.campusClass.toggleCampusIsolation(campus.id)
                    }
                    className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 ${
                      campus.isolated
                        ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>{campus.isolated ? 'Đang cô lập' : 'Không cô lập'}</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <GraduationCap className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              Chọn lớp đang học
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {contextMachines.length} máy trong phạm vi
            </span>
          </div>

          <div className="space-y-2">
            {contextClasses.map((cl) => {
              const isCurrent = cl.id === activeClass?.id;
              return (
                <button
                  key={cl.id}
                  type="button"
                  onClick={() => actions.campusClass.selectActiveClass(cl.id)}
                  className={`w-full rounded-md border px-3 py-2 text-left text-xs transition-colors flex items-center justify-between ${
                    isCurrent
                      ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 text-blue-900 dark:text-blue-200'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <div>
                    <div className="font-semibold">
                      Lớp {cl.name} · Khối {cl.grade}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400">
                      GVCN: {cl.homeroomTeacher} · Năm học {cl.academicYear}
                    </div>
                  </div>
                  <span className="font-medium shrink-0">
                    {isCurrent ? 'Đang chọn' : 'Chọn lớp'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Cột phải: Hồ sơ lớp & Đẩy danh sách học sinh xuống máy con */}
      <div className="lg:col-span-7 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Danh sách học sinh · Lớp {activeClass?.name ?? '—'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              Sĩ số: {contextStudents.length} học sinh
              {activeClass?.rosterPushedAt
                ? ` · Đã đẩy xuống máy con lúc ${new Date(
                    activeClass.rosterPushedAt
                  ).toLocaleTimeString('vi-VN')}`
                : ' · Chưa đẩy hồ sơ xuống máy con'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => actions.campusClass.pushRosterToClients()}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 hover:bg-blue-800 px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap shrink-0"
          >
            <Send className="h-3.5 w-3.5" />
            <span>Đẩy thông tin HS xuống máy con</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-3 font-medium">Mã HS</th>
                <th className="py-2 pr-3 font-medium">Họ và tên</th>
                <th className="py-2 pr-3 font-medium">Mã lớp</th>
                <th className="py-2 font-medium">Phân hiệu</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {contextStudents.map((st) => (
                <tr key={st.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <td className="py-2 pr-3 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    {st.studentCode}
                  </td>
                  <td className="py-2 pr-3 font-medium text-slate-900 dark:text-slate-100">
                    {st.fullName}
                  </td>
                  <td className="py-2 pr-3 font-mono text-slate-500 dark:text-slate-400">
                    {st.classId}
                  </td>
                  <td className="py-2 font-mono text-slate-500 dark:text-slate-400">
                    {st.campusId}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
