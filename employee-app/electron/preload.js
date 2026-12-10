const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tripolyEmployee', {
  getBootstrap: () => ipcRenderer.invoke('employee:get-bootstrap'),
  submitEnrollment: (payload) => ipcRenderer.invoke('employee:enroll', payload),
  refreshStatus: () => ipcRenderer.invoke('employee:refresh-status'),
  resetEnrollmentView: () => ipcRenderer.invoke('employee:reset-view'),
  saveWorkRecord: (record) => ipcRenderer.invoke('employee:save-work-record', record),
  loadWorkRecord: (workDate) => ipcRenderer.invoke('employee:load-work-record', workDate),
  requestDeleteWorkRecord: (recordId) => ipcRenderer.invoke('employee:request-delete-work-record', recordId),
  uploadManualScreenshots: (payload) => ipcRenderer.invoke('employee:upload-manual-screenshots', payload),
  setActiveProject: (project) => ipcRenderer.invoke('employee:set-active-project', project),
  triggerSyncNow: () => ipcRenderer.invoke('employee:sync-now'),
  getScreenshotPreview: (localPath) => ipcRenderer.invoke('employee:get-screenshot-preview', localPath),
  openFilePath: (filePath) => ipcRenderer.invoke('employee:open-path', filePath),
  exportMyExcel: () => ipcRenderer.invoke('employee:export-excel'),
  toggleAutoStart: (enabled) => ipcRenderer.invoke('employee:toggle-autostart', enabled),
  toggleRenderMode: (enabled) => ipcRenderer.invoke('employee:toggle-render-mode', enabled),
  logoutAndQuit: () => ipcRenderer.invoke('employee:logout-quit'),
  onStateUpdate: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('employee:state-update', handler);
    return () => ipcRenderer.removeListener('employee:state-update', handler);
  },
  onNavigateTab: (callback) => {
    const handler = (_event, tab) => callback(tab);
    ipcRenderer.on('employee:navigate-tab', handler);
    return () => ipcRenderer.removeListener('employee:navigate-tab', handler);
  },
});
