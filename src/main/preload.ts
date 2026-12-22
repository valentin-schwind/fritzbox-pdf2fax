import { contextBridge, ipcRenderer } from "electron";

const api = {
  getSettings: () => ipcRenderer.invoke("settings:get"),
  saveSettings: (patch: unknown) => ipcRenderer.invoke("settings:save", patch),
  connect: (override?: unknown) => ipcRenderer.invoke("box:connect", override),
  openPdf: () => ipcRenderer.invoke("pdf:open"),
  send: (job: unknown) => ipcRenderer.invoke("fax:send", job),
  cancel: () => ipcRenderer.invoke("fax:cancel"),
  submitTotp: (code: string) => ipcRenderer.invoke("fax:totp", code),
  onEvent: (cb: (ev: unknown) => void) => {
    const listener = (_: unknown, ev: unknown) => cb(ev);
    ipcRenderer.on("fax:event", listener);
    return () => ipcRenderer.removeListener("fax:event", listener);
  },
};

contextBridge.exposeInMainWorld("fax", api);
