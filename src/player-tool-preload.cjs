const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('rainTool', Object.freeze({
  call: (action, args = {}) => ipcRenderer.invoke('player-tool:call', action, args),
  chooseDirectory: () => ipcRenderer.invoke('player-tool:choose', 'directory'),
  chooseFile: () => ipcRenderer.invoke('player-tool:choose', 'file'),
  openLink: url => ipcRenderer.invoke('player-tool:link', url),
}));

// Only real interaction in the isolated player view; never forward key values or page content.
for(const type of ['click','input','change','submit'])document.addEventListener(type,event=>{
  if(!event.isTrusted)return;
  if(type==='click'&&!event.target.closest('button,a[href],summary,[role=button],[onclick],canvas'))return;
  ipcRenderer.send('player-tool:activity');
},true);
