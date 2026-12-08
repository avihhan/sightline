import type { CSSProperties } from 'react';
import type { PlaybookKind } from '@shared/playbooks';

/** One hue per block kind, readable on the dark canvas. */
export const BLOCK_COLOR: Record<PlaybookKind, string> = {
  login: '#00e783',
  navigate: '#7ec8ff',
  click: '#ffb020',
  fill: '#c9a0ff',
  select: '#8b9cff',
  hover: '#5ee0d0',
  check: '#b6e36a',
  uncheck: '#ff9a8a',
  press: '#ff8c42',
  'save-text': '#6ad1ff',
  wait: '#c5cdd6',
  visibility: '#9ad7b2',
  url: '#6cb6ff',
  text: '#e6d36a',
  'app-state': '#d7a0ff',
  'element-state': '#7dcea0',
  visual: '#b388ff',
  saved: '#f0c36a',
};

export function kindStyle(kind: PlaybookKind): CSSProperties {
  return { '--kind': BLOCK_COLOR[kind] } as CSSProperties;
}
