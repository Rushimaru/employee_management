const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tripolyAdmin', {
  getSettings: () => ipcRenderer.invoke('admin:get-settings'),
  saveSettings: (patch) => ipcRenderer.invoke('admin:save-settings', patch),
  checkHealth: (serverUrl) => ipcRenderer.invoke('admin:check-health', serverUrl),
  setupPassword: (serverUrl, password) => ipcRenderer.invoke('admin:setup', { serverUrl, password }),
  login: (serverUrl, password) => ipcRenderer.invoke('admin:login', { serverUrl, password }),
  logout: () => ipcRenderer.invoke('admin:logout'),
  changePassword: (newPassword) => ipcRenderer.invoke('admin:change-password', newPassword),
  fetchDashboardData: () => ipcRenderer.invoke('admin:fetch-dashboard'),
  approveEmployee: (employeeId) => ipcRenderer.invoke('admin:approve', employeeId),
  rejectEmployee: (employeeId, mode) => ipcRenderer.invoke('admin:reject', { employeeId, mode }),
  updateEmployee: (employeeId, payload) => ipcRenderer.invoke('admin:update-employee', { employeeId, payload }),
  upsertRecord: (employeeId, payload) => ipcRenderer.invoke('admin:upsert-record', { employeeId, payload }),
  approveRecordDelete: (recordId) => ipcRenderer.invoke('admin:approve-record-delete', recordId),
  rejectRecordDelete: (recordId) => ipcRenderer.invoke('admin:reject-record-delete', recordId),
  savePolicy: (policy) => ipcRenderer.invoke('admin:save-policy', policy),
  listSessions: (filters) => ipcRenderer.invoke('admin:list-sessions', filters),
  listScreenshots: (filters) => ipcRenderer.invoke('admin:list-screenshots', filters),
  fetchScreenshotDataUrl: (screenshotId) => ipcRenderer.invoke('admin:fetch-screenshot', screenshotId),
  saveScreenshotCopy: (screenshotId, suggestedName) =>
    ipcRenderer.invoke('admin:save-screenshot-copy', { screenshotId, suggestedName }),
  deleteScreenshot: (screenshotId) => ipcRenderer.invoke('admin:delete-screenshot', screenshotId),
  chooseExcelDir: () => ipcRenderer.invoke('admin:choose-excel-dir'),
  openExcelDir: () => ipcRenderer.invoke('admin:open-excel-dir'),
  generateAllExcel: () => ipcRenderer.invoke('admin:generate-excel'),
  generateEmployeeExcel: (employeeId, employeeName) =>
    ipcRenderer.invoke('admin:generate-employee-excel', { employeeId, employeeName }),
  openPath: (target) => ipcRenderer.invoke('admin:open-path', target),
  printReportHtml: (htmlContent) => ipcRenderer.invoke('admin:print-report', htmlContent),
  openExternal: (url) => ipcRenderer.invoke('admin:open-external', url),
});
