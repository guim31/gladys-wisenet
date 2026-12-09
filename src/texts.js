// -----------------------------------------------------------------------------
// Every text the integration sends to Gladys, in English, French, German
// ("du") and Spanish ("usted"): connection status, action messages and
// errors, reports. Feature names are in src/devices.js, widget texts in
// src/widgets.js. test/i18n.test.js checks the four languages.
// -----------------------------------------------------------------------------

import { LANGUAGES } from './config.js';
import { ERROR_KINDS } from './sunapi/client.js';

export const LANGUAGE_FALLBACK = 'en';

export const pick = (text, language) => text[language] ?? text[LANGUAGE_FALLBACK];

/** A multi-language object built by a function of the language. */
export const localized = (render) =>
  Object.fromEntries(LANGUAGES.map((language) => [language, render(language)]));

/**
 * A failed action: Gladys shows in red what a handler throws, in green what it
 * returns. The message is the multi-language object, so the user reads it in
 * the language of the interface.
 */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

export const INIT_FAILED = {
  en: 'The integration could not start: see its logs.',
  fr: "L'intégration n'a pas pu démarrer : voir ses logs.",
  de: 'Die Integration konnte nicht starten: Sieh dir ihre Protokolle an.',
  es: 'La integración no pudo iniciarse: consulte sus registros.',
};

export const CONNECTION_TEXT = {
  noHost: {
    en: 'Enter the address of your Wisenet cameras in the configuration.',
    fr: "Saisissez l'adresse de vos caméras Wisenet dans la configuration.",
    de: 'Gib die Adresse deiner Wisenet-Kameras in der Konfiguration ein.',
    es: 'Introduzca la dirección de sus cámaras Wisenet en la configuración.',
  },
  invalidHost: {
    en: 'Address not understood, e.g. 192.168.1.90 (no password in the address).',
    fr: "Adresse incomprise, ex. 192.168.1.90 (pas de mot de passe dans l'adresse).",
    de: 'Adresse nicht verstanden, z. B. 192.168.1.90 (kein Passwort in der Adresse).',
    es: 'Dirección no válida, p. ej. 192.168.1.90 (sin contraseña en la dirección).',
  },
  noPassword: {
    en: 'Enter the password of your Wisenet cameras in the configuration.',
    fr: 'Saisissez le mot de passe de vos caméras Wisenet dans la configuration.',
    de: 'Gib das Passwort deiner Wisenet-Kameras in der Konfiguration ein.',
    es: 'Introduzca la contraseña de sus cámaras Wisenet en la configuración.',
  },
  someDown: {
    en: 'Connected, but some cameras do not answer: see the integration logs.',
    fr: "Connectée, mais certaines caméras ne répondent pas : voir les logs de l'intégration.",
    de: 'Verbunden, aber einige Kameras antworten nicht: Sieh dir die Protokolle der Integration an.',
    es: 'Conectada, pero algunas cámaras no responden: consulte los registros de la integración.',
  },
};

// One explanation per error kind (src/sunapi/client.js), shown in the
// connection status and in the reports.
export const ERROR_TEXT = {
  [ERROR_KINDS.UNREACHABLE]: {
    en: 'The camera does not answer: check its address and that Gladys can reach it.',
    fr: 'La caméra ne répond pas : vérifiez son adresse et que Gladys peut la joindre.',
    de: 'Die Kamera antwortet nicht: Prüfe ihre Adresse und ob Gladys sie erreicht.',
    es: 'La cámara no responde: compruebe su dirección y que Gladys pueda alcanzarla.',
  },
  [ERROR_KINDS.TIMEOUT]: {
    en: 'The camera takes too long to answer: check the network.',
    fr: 'La caméra met trop de temps à répondre : vérifiez le réseau.',
    de: 'Die Kamera antwortet zu langsam: Prüfe das Netzwerk.',
    es: 'La cámara tarda demasiado en responder: compruebe la red.',
  },
  [ERROR_KINDS.AUTH]: {
    en: 'Password refused: stopped so the camera does not lock the account. Fix it, then test the connection.',
    fr: 'Mot de passe refusé : arrêt pour que la caméra ne bloque pas le compte. Corrigez-le, puis testez la connexion.',
    de: 'Passwort abgelehnt: angehalten, damit die Kamera das Konto nicht sperrt. Korrigiere es, dann teste die Verbindung.',
    es: 'Contraseña rechazada: detenido para que la cámara no bloquee la cuenta. Corríjala y pruebe la conexión.',
  },
  [ERROR_KINDS.BLOCKED]: {
    en: 'The camera locked the account after failed logins: wait a few minutes, then test the connection.',
    fr: 'La caméra a bloqué le compte après des échecs : attendez quelques minutes, puis testez la connexion.',
    de: 'Die Kamera hat das Konto nach Fehlversuchen gesperrt: Warte ein paar Minuten, dann teste die Verbindung.',
    es: 'La cámara bloqueó la cuenta tras varios fallos: espere unos minutos y pruebe la conexión.',
  },
  [ERROR_KINDS.NOT_SUNAPI]: {
    en: 'This address does not answer like a Wisenet camera (no SUNAPI).',
    fr: 'Cette adresse ne répond pas comme une caméra Wisenet (pas de SUNAPI).',
    de: 'Diese Adresse antwortet nicht wie eine Wisenet-Kamera (kein SUNAPI).',
    es: 'Esta dirección no responde como una cámara Wisenet (sin SUNAPI).',
  },
  [ERROR_KINDS.UNSUPPORTED]: {
    en: 'The camera refused the request: its firmware may not offer it, or the account lacks the right.',
    fr: "La caméra a refusé la requête : son firmware ne l'offre peut-être pas, ou le compte n'a pas le droit.",
    de: 'Die Kamera hat die Anfrage abgelehnt: Die Firmware bietet sie vielleicht nicht, oder dem Konto fehlt das Recht.',
    es: 'La cámara rechazó la solicitud: puede que su firmware no la ofrezca o que la cuenta no tenga permiso.',
  },
  [ERROR_KINDS.HTTP]: {
    en: 'The camera answered with an error: see the integration logs.',
    fr: "La caméra a répondu par une erreur : voir les logs de l'intégration.",
    de: 'Die Kamera hat mit einem Fehler geantwortet: Sieh dir die Protokolle der Integration an.',
    es: 'La cámara respondió con un error: consulte los registros de la integración.',
  },
};

export const ACTION_TEXT = {
  notConfigured: CONNECTION_TEXT.noHost,
  pickCamera: {
    en: 'Choose a camera.',
    fr: 'Choisissez une caméra.',
    de: 'Wähle eine Kamera.',
    es: 'Elija una cámara.',
  },
  unknownCamera: {
    en: 'This camera is not configured in the integration any more.',
    fr: "Cette caméra n'est plus configurée dans l'intégration.",
    de: 'Diese Kamera ist in der Integration nicht mehr konfiguriert.',
    es: 'Esta cámara ya no está configurada en la integración.',
  },
  offline: {
    en: 'The camera does not answer at the moment.',
    fr: 'La caméra ne répond pas pour le moment.',
    de: 'Die Kamera antwortet gerade nicht.',
    es: 'La cámara no responde en este momento.',
  },
  snapshotFailed: {
    en: 'No image from the camera: see the integration logs.',
    fr: "Aucune image de la caméra : voir les logs de l'intégration.",
    de: 'Kein Bild von der Kamera: Sieh dir die Protokolle der Integration an.',
    es: 'Ninguna imagen de la cámara: consulte los registros de la integración.',
  },
  outputsDisabled: {
    en: 'Driving the alarm outputs is disabled: allow it in the configuration of the integration.',
    fr: "Le pilotage des sorties d'alarme est désactivé : autorisez-le dans la configuration de l'intégration.",
    de: 'Das Schalten der Alarmausgänge ist deaktiviert: Erlaube es in der Konfiguration der Integration.',
    es: 'El control de las salidas de alarma está desactivado: autorícelo en la configuración de la integración.',
  },
  noOutput: {
    en: 'This camera has no such alarm output.',
    fr: "Cette caméra n'a pas cette sortie d'alarme.",
    de: 'Diese Kamera hat diesen Alarmausgang nicht.',
    es: 'Esta cámara no tiene esa salida de alarma.',
  },
  badCommand: {
    en: 'Unknown alarm output or command: choose them again in the scene.',
    fr: "Sortie d'alarme ou commande inconnue : choisissez-les à nouveau dans la scène.",
    de: 'Unbekannter Alarmausgang oder Befehl: Wähle sie in der Szene neu.',
    es: 'Salida de alarma u orden desconocida: elíjalas de nuevo en la escena.',
  },
  outputFailed: {
    en: 'The camera did not drive the alarm output: see the integration logs.',
    fr: "La caméra n'a pas piloté la sortie d'alarme : voir les logs de l'intégration.",
    de: 'Die Kamera hat den Alarmausgang nicht geschaltet: Sieh dir die Protokolle der Integration an.',
    es: 'La cámara no accionó la salida de alarma: consulte los registros de la integración.',
  },
  stream: {
    en: 'For the "RTSP camera" integration of Gladys (replace PASSWORD):',
    fr: "Pour l'intégration « Caméra RTSP » de Gladys (remplacez PASSWORD) :",
    de: 'Für die Integration „RTSP-Kamera“ von Gladys (ersetze PASSWORD):',
    es: 'Para la integración «Cámara RTSP» de Gladys (sustituya PASSWORD):',
  },
};

// The connection test: one line per camera.
export const REPORT_TEXT = {
  en: {
    ok: (label, model, channels) =>
      `${label}: ${model}, ${channels} channel${channels > 1 ? 's' : ''}, OK.`,
    failed: (label, error) => `${label}: ${error}`,
  },
  fr: {
    ok: (label, model, channels) =>
      `${label} : ${model}, ${channels} ${channels > 1 ? 'canaux' : 'canal'}, OK.`,
    failed: (label, error) => `${label} : ${error}`,
  },
  de: {
    ok: (label, model, channels) =>
      `${label}: ${model}, ${channels} ${channels > 1 ? 'Kanäle' : 'Kanal'}, OK.`,
    failed: (label, error) => `${label}: ${error}`,
  },
  es: {
    ok: (label, model, channels) =>
      `${label}: ${model}, ${channels} canal${channels > 1 ? 'es' : ''}, OK.`,
    failed: (label, error) => `${label}: ${error}`,
  },
};
