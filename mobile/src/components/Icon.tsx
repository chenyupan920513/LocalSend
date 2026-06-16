/**
 * Icon shim — drop-in replacement for @expo/vector-icons in bare RN CLI projects.
 *
 * Why this exists:
 * The original codebase was scaffolded with Expo and imports `MaterialCommunityIcons`
 * / `FontAwesome6` from `@expo/vector-icons`. The project is now bare React Native CLI
 * (no Expo runtime, no Expo bundler config, no Expo packages in package.json), so
 * installing `@expo/vector-icons` is out of scope. Rather than rewrite all 19 call
 * sites, this shim keeps the existing JSX (`<MaterialCommunityIcons name="x" size={N}
 * color={C} />`) intact and renders a Text glyph as a stand-in.
 *
 * Usage:
 *   import { MaterialCommunityIcons, FontAwesome6 } from '@/components/Icon';
 *   <MaterialCommunityIcons name="download" size={16} color="#fff" className="mr-2" />
 *
 * Unknown icon names render a generic dot — never throw at render time.
 */

import React from 'react';
import { Text, TextProps } from 'react-native';

// =============================================================================
// MaterialCommunityIcons — covers icons referenced across the app
// =============================================================================

const MATERIAL_COMMUNITY_GLYPHS: Record<string, string> = {
  // actions
  plus: '＋',
  close: '✕',
  'close-circle': '⊗',
  'close-circle-outline': '⊝',
  check: '✓',
  'check-circle': '✓',
  cancel: '✕',
  refresh: '↻',
  'arrow-right': '→',
  'account-arrow-right': '➦',
  magnify: '🔍',
  'magnify-close': '🔍̸',
  send: '➤',
  download: '⬇',
  upload: '⬆',
  'progress-upload': '⬆',
  delete: '🗑',
  'delete-outline': '🗑',
  edit: '✎',
  'edit-outline': '✎',
  'pencil-outline': '✎',
  restart: '↺',
  'stop-circle-outline': '⊘',
  loading: '◐',
  'dots-horizontal': '⋯',
  'dots-vertical': '⋮',

  // files
  file: '📄',
  'file-outline': '📄',
  'file-document': '📄',
  'file-document-outline': '📄',
  'file-pdf-box': '📕',
  'file-word': '📘',
  'file-excel': '📗',
  'file-powerpoint': '📙',
  'file-download': '📥',
  'file-download-outline': '📥',
  'file-upload': '📤',
  'file-upload-outline': '📤',
  'file-send-outline': '📤',
  'file-question': '❔',
  zip: '🗜',
  'zip-box': '🗜',
  'zip-outline': '🗜',
  'folder-zip-outline': '🗜',
  code: '〈〉',
  'code-json': '｛｝',
  'language-html5': '🌐',
  'language-css3': '🎨',
  note: '📝',
  'note-outline': '📝',
  document: '📄',
  'document-outline': '📄',
  blank: '▢',
  'blank-outline': '▢',
  circle: '●',
  'circle-outline': '○',
  down: '↓',
  'down-outline': '↓',
  'upload-outline': '⬆',
  image: '🖼',
  'image-outline': '🖼',
  'image-broken': '🖼̸',
  video: '🎬',
  'video-outline': '🎬',
  music: '🎵',
  'music-note-outline': '🎵',
  video_vintage: '🎞',

  // alerts
  alert: '⚠',
  'alert-circle': '⚠',
  information: 'ⓘ',
  'clock-alert': '⏰',
  'clock-outline': '🕒',
  'timer-off': '⏲̸',
  'shield-alert': '🛡',
  'lock-outline': '🔒',
  'lock-alert': '🔒̸',
  'harddisk-remove': '💾̸',
  'wifi-off': '📡̸',
  'lan-disconnect': '🔌̸',
  inbox: '📥',
  'inbox-outline': '📥',
  history: '🕘',
  radar: '📡',
  cellphone: '📱',
  devices: '💻',

  // form
  'folder-edit-outline': '📁',

  // ui
  'checkbox-marked': '☑',
  'checkbox-blank-outline': '☐',
  'checkbox-blank-circle-outline': '○',
  'radiobox-marked': '◉',
  'radiobox-blank': '○',
};

// =============================================================================
// FontAwesome6 — used by SmartDateInput (clock / calendar only)
// =============================================================================

const FONTAWESOME6_GLYPHS: Record<string, string> = {
  clock: '🕒',
  calendar: '📅',
};

// =============================================================================
// Component
// =============================================================================

export interface IconProps extends TextProps {
  name: string;
  size?: number;
  color?: string;
}

function Glyph({
  name,
  size,
  color,
  className,
  style,
  ...rest
}: IconProps) {
  return (
    <Text
      {...rest}
      className={className}
      style={[
        { fontSize: size ?? 16, color: color ?? '#000', lineHeight: (size ?? 16) + 2 },
        style,
      ]}
      // Glyphs are pure text — no accessibility label needed.
      allowFontScaling={false}
    >
      {/* Glyph resolved at render time so unknown names don't crash. */}
      {ICON_NAME_TO_GLYPH(name)}
    </Text>
  );
}

// We resolve at call time so we can decide which family to look in.
const ICON_NAME_TO_GLYPH = (name: string): string => {
  return (
    MATERIAL_COMMUNITY_GLYPHS[name] ??
    FONTAWESOME6_GLYPHS[name] ??
    '•'
  );
};

export const MaterialCommunityIcons = Glyph;
export const FontAwesome6 = Glyph;

// Allow `<Icon name="x" />` style usage too.
export const Icon = Glyph;

export default Glyph;
