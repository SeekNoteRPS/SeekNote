import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
export default defineConfig({
  testDir: './tests/browser', timeout: 240000, workers: 1,
  use: { baseURL: process.env.SEEKNOTE_URL ?? 'http://127.0.0.1:5173', locale: 'zh-CN', viewport: { width: 1440, height: 1000 },
    launchOptions: existsSync(edge) ? { executablePath: edge } : {}, screenshot: 'only-on-failure' },
  reporter: [['list']],
});
