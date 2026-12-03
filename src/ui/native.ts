import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { StatusBar, Style } from '@capacitor/status-bar';

export const isNativeApp = () => Capacitor.isNativePlatform();

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/**
 * On Android/iOS native builds, save the file to app cache and open the OS share sheet
 * (Files, WhatsApp, AirDrop, Mail, etc.). Returns false on web so normal download runs.
 */
export async function shareNativeFile(
  data: Uint8Array | string,
  filename: string,
  mime: string,
): Promise<boolean> {
  if (!isNativeApp()) return false;
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  await Filesystem.writeFile({
    path: filename,
    data: bytesToBase64(bytes),
    directory: Directory.Cache,
  });
  const { uri } = await Filesystem.getUri({
    path: filename,
    directory: Directory.Cache,
  });
  await Share.share({
    title: filename,
    url: uri,
    dialogTitle: `Share ${filename}`,
  });
  void mime;
  return true;
}

/** Wire native status bar theming and OS file-open intents (`.cantor` files). */
export function initNativeShell(onOpenFile: (file: File) => void): () => void {
  if (!isNativeApp()) return () => {};

  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const applyStatusBar = () => {
    const dark = media.matches;
    StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => {});
    if (Capacitor.getPlatform() === 'android') {
      StatusBar.setBackgroundColor({ color: dark ? '#121110' : '#f3efe6' }).catch(() => {});
    }
  };
  applyStatusBar();
  media.addEventListener('change', applyStatusBar);

  let removeUrlListener: (() => void) | null = null;
  CapApp.addListener('appUrlOpen', async ({ url }) => {
    if (!url) return;
    try {
      const name = decodeURIComponent(url.split('/').pop()?.split('?')[0] || 'score.cantor');
      let bytes: Uint8Array;
      if (url.startsWith('content://') || url.startsWith('file://')) {
        const res = await Filesystem.readFile({ path: url });
        bytes =
          typeof res.data === 'string'
            ? base64ToBytes(res.data)
            : new Uint8Array(await res.data.arrayBuffer());
      } else {
        const resp = await fetch(Capacitor.convertFileSrc(url));
        bytes = new Uint8Array(await resp.arrayBuffer());
      }
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      onOpenFile(new File([copy], name, { type: 'application/vnd.cantor.score' }));
    } catch {
      /* ignore unreadable external URIs */
    }
  }).then((handle) => {
    removeUrlListener = () => {
      handle.remove().catch(() => {});
    };
  });

  return () => {
    media.removeEventListener('change', applyStatusBar);
    removeUrlListener?.();
  };
}
