const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('studioHost', {
  isDesktop: true,
  setDirty: (v) => ipcRenderer.send('dirty', !!v),
  log: (level, msg) => ipcRenderer.send('log', level, msg),
  saveFile: (o) => ipcRenderer.invoke('save-file', o),
  openFile: (o) => ipcRenderer.invoke('open-file', o),
  autosave: (data) => ipcRenderer.invoke('autosave', data),
  autosaveRead: () => ipcRenderer.invoke('autosave-read')
});
