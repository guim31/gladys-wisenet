// -----------------------------------------------------------------------------
// Dashboard widget (manifest `widgets`, Gladys 5.1+): `wisenet`.
//
// The use case: a glance at the wall tablet, "who came by, are the cameras
// up?". So the widget shows:
//   - two tiles: cameras online (3/4) and detections over 24 hours;
//   - the last detections, newest first, each with the image taken when it
//     happened (card-list, list display, its date under the title): persons,
//     vehicles, video analytics, tampering, alarm inputs, and motion only on
//     the cameras that tell neither persons nor vehicles (it would flood the
//     list); never sound;
//   - the state of the cameras (online or not).
// Every camera by default, or the one chosen in the settings; the list and the
// states each have a setting to hide them.
//
// Budget (8 components, ≤ 2 texts): two tiles, one card-list, one status, one
// caption. The detections are kept in memory: the list starts empty after a
// restart. Images: keys `det-<id>`, served by onWidgetGetImage from the hub.
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { NAMES } from './devices.js';
import { INPUT_KIND, WIDGET_KEY } from './hub.js';
import { ERROR_TEXT, pick } from './texts.js';

export const TEXT = {
  configure: {
    en: 'Enter the address and password of your Wisenet cameras in the configuration of the integration.',
    fr: "Saisissez l'adresse et le mot de passe de vos caméras Wisenet dans la configuration de l'intégration.",
    de: 'Gib Adresse und Passwort deiner Wisenet-Kameras in der Konfiguration der Integration ein.',
    es: 'Introduzca la dirección y la contraseña de sus cámaras Wisenet en la configuración de la integración.',
  },
  unknown: {
    en: 'This camera is no longer configured: choose another one in the widget settings.',
    fr: "Cette caméra n'est plus configurée : choisissez-en une autre dans les réglages du widget.",
    de: 'Diese Kamera ist nicht mehr konfiguriert: Wähle eine andere in den Widget-Einstellungen.',
    es: 'Esta cámara ya no está configurada: elija otra en la configuración del widget.',
  },
  noDetection: {
    en: 'No detection since the integration started.',
    fr: "Aucune détection depuis le démarrage de l'intégration.",
    de: 'Keine Erkennung seit dem Start der Integration.',
    es: 'Ninguna detección desde el inicio de la integración.',
  },
  online: {
    en: 'Cameras online',
    fr: 'Caméras en ligne',
    de: 'Kameras online',
    es: 'Cámaras en línea',
  },
  detections: {
    en: 'Detections 24 h',
    fr: 'Détections 24 h',
    de: 'Erkennungen 24 h',
    es: 'Detecciones 24 h',
  },
  isOnline: { en: 'Online', fr: 'En ligne', de: 'Online', es: 'En línea' },
  isOffline: { en: 'Offline', fr: 'Hors ligne', de: 'Offline', es: 'Sin conexión' },
};

const t = (text, language) => pick(text, language);
const fit = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
// A boolean setting may arrive as a string; absent means shown.
const shown = (value) =>
  value === undefined || value === null || value === '' || value === true || value === 'true';

function message(text, language) {
  return {
    ttl_seconds: 300,
    components: [{ type: 'text', variant: 'body', text: t(text, language) }],
  };
}

/** "Person · Front door" — what happened, and where. */
export function detectionTitle(detection, cameraName, language) {
  const names = NAMES[language] ?? NAMES.en;
  const what =
    detection.kind === INPUT_KIND ? `${names.input} ${detection.input}` : names[detection.kind];
  return fit(`${what} · ${cameraName}`, 60);
}

async function get(hub, { settings = {}, language = 'en' } = {}) {
  const view = hub.view();
  if (!view.configured) {
    return message(TEXT.configure, language);
  }
  let channels = view.channels;
  if (settings.device) {
    const channel = view.channels.find((entry) => entry.externalId === settings.device);
    if (!channel) {
      return message(TEXT.unknown, language);
    }
    channels = [channel];
  }
  const components = [];
  // Only the cameras shown: a chosen camera that answers shows no error.
  const failed = view.failed.filter((device) =>
    channels.some((channel) => channel.device === device),
  );
  if (failed.length > 0) {
    const kind = failed[0].error?.kind;
    components.push({
      type: 'text',
      variant: 'caption',
      text: fit(t(ERROR_TEXT[kind] ?? ERROR_TEXT.http, language), 80),
    });
  }

  const onlineCount = channels.filter((channel) => channel.online).length;
  const key = settings.device ? channels[0].key : null;
  components.push(
    {
      type: 'value',
      value: `${onlineCount}/${channels.length}`,
      label: t(TEXT.online, language),
      icon: 'video',
      color:
        onlineCount === channels.length && channels.length > 0
          ? WIDGET_COLORS.SUCCESS
          : WIDGET_COLORS.DANGER,
    },
    {
      type: 'value',
      value: view.detectionsToday(key),
      label: t(TEXT.detections, language),
      icon: 'eye',
    },
  );

  if (shown(settings.show_detections)) {
    const byKey = new Map(view.channels.map((channel) => [channel.key, channel]));
    const detections = view.detections
      .filter((detection) => !key || detection.key === key)
      .filter((detection) => byKey.has(detection.key));
    if (detections.length > 0) {
      components.push({
        type: 'card-list',
        display: 'list',
        items: detections.slice(0, 8).map((detection) => ({
          title: detectionTitle(detection, byKey.get(detection.key).name, language),
          date: new Date(detection.at).toISOString(),
          ...(detection.imageKey ? { image: detection.imageKey } : {}),
        })),
      });
    } else if (failed.length === 0) {
      components.push({ type: 'text', variant: 'caption', text: t(TEXT.noDetection, language) });
    }
  }

  if (shown(settings.show_status)) {
    const items = channels.slice(0, 10).map((channel) => ({
      label: fit(channel.name, 40),
      icon: channel.online ? 'video' : 'video-off',
      value: t(channel.online ? TEXT.isOnline : TEXT.isOffline, language),
      color: channel.online ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.DANGER,
    }));
    if (items.length > 0) {
      components.push({ type: 'status', items });
    }
  }
  // Detections and outages nudge the widget (requestWidgetRefresh); the TTL is a net.
  return { ttl_seconds: 120, components };
}

export const WIDGETS = {
  [WIDGET_KEY]: { get },
};
