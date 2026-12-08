/** Runs scripts/frames-to-video.swift (compiled once into the work folder) on a render config. */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { REPO_DIR } from '../paths.ts';

export interface PaneConfig {
  dir: string;
  label?: string;
  timer?: boolean;
  endAt?: number;
  doneText?: string;
  toolLog?: boolean;
  countLabel?: string;
}

export interface RenderConfig {
  out: string;
  format: 'mp4' | 'gif';
  width?: number;
  height?: number;
  fps?: number;
  speed?: number;
  layout: 'single' | 'side-by-side';
  title?: string;
  subtitle?: string;
  footer?: string;
  badge?: string;
  band?: boolean;
  panes: PaneConfig[];
  leadMs?: number;
  tailMs?: number;
  durationMs?: number;
}

const SOURCE = path.join(REPO_DIR, 'scripts/frames-to-video.swift');

function encoder(workDir: string): string {
  const bin = path.join(workDir, 'frames-to-video');
  if (!fs.existsSync(bin) || fs.statSync(bin).mtimeMs < fs.statSync(SOURCE).mtimeMs) {
    execFileSync('swiftc', ['-O', SOURCE, '-o', bin], { stdio: 'inherit' });
  }
  return bin;
}

export function render(cfg: RenderConfig, workDir: string): string {
  fs.mkdirSync(workDir, { recursive: true });
  const full = { width: 1440, height: 900, fps: cfg.format === 'gif' ? 12 : 30, ...cfg };
  const json = path.join(workDir, `${path.basename(cfg.out)}.render.json`);
  fs.writeFileSync(json, JSON.stringify(full, null, 2));
  return execFileSync(encoder(workDir), [json], { encoding: 'utf8' }).trim();
}
