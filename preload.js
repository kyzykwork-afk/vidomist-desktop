'use strict';

// Minimal sandboxed preload script (contextIsolation enabled, no Node APIs exposed)
const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('vidomistDesktop', {
  isDesktop: true,
  platform: process.platform,
});
