/**
 * Hợp đồng chuẩn cho UI Adapter / View-Model.
 * Mọi View trong `ui-layer/views/` chỉ được phép giao tiếp với `domain-logic/`
 * thông qua cấu trúc { viewModel, actions } này.
 */
export interface UiModuleAdapter<TViewModel, TActions> {
  viewModel: TViewModel;
  actions: TActions;
}
