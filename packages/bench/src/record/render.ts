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
  /** Output size. Default: 1920×1200 for MP4 (1080p playback on Drive), the layout size for GIF. */
  width?: number;
  height?: number;
  /** The canvas the layout is drawn on, scaled to the output size. Default 1440×900. */
  layoutWidth?: number;
  layoutHeight?: number;
  /** MP4 average bit rate in bit/s: a ceiling for VideoToolbox, which uses less on mostly static screen content. */
  bitrate?: number;
  /** MP4: also write the first frame here as a PNG at the output size. */
  poster?: string;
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
  const layout = { layoutWidth: 1440, layoutHeight: 900 };
  const output = cfg.format === 'mp4' ? { width: 1920, height: 1200, bitrate: 12_000_000 } : { width: 1440, height: 900 };
  const full = { ...layout, ...output, fps: cfg.format === 'gif' ? 12 : 30, ...cfg };
  const json = path.join(workDir, `${path.basename(cfg.out)}.render.json`);
  fs.writeFileSync(json, JSON.stringify(full, null, 2));
  return execFileSync(encoder(workDir), [json], { encoding: 'utf8' }).trim();
}
