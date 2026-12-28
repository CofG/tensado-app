// -------------------- NOTIFICACIONES - Gary Choquehuanca --------------------
// Avisa en el celular cuando cambia el estado de una solicitud del cliente
import { AppState, LogBox, Platform } from "react-native";
import * as Notifications from "expo-notifications";

const CANAL = "solicitudes";
const TEXTOS = {
  APROBADA: ["Solicitud aprobada ✅", "fue aprobada."],
  RECHAZADA: ["Solicitud rechazada ❌", "fue rechazada."],
  CANCELADA: ["Solicitud cancelada ⚠️", "fue cancelada."]
};

let usuario = null;
let reloj = null;
const estados = new Map(); // último estado visto de cada solicitud
const consultas = new Map(); // listas de solicitudes que ya pidió la app
const activas = Platform.OS !== "web";

if (activas) {
  // Expo Go avisa que no admite avisos remotos; aquí solo se usan los locales
  LogBox.ignoreLogs(["expo-notifications"]);
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false
    })
  });
  // Con la app minimizada se sigue consultando mientras el celular lo permita
  AppState.addEventListener("change", (estado) => {
    clearInterval(reloj);
    reloj = estado === "background" ? setInterval(consultar, 8000) : null;
  });
}

export async function prepararNotificaciones() {
  if (!activas) return;
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync(CANAL, {
      name: "Solicitudes",
      importance: Notifications.AndroidImportance.MAX
    });
  }
  await Notifications.requestPermissionsAsync();
}

export function olvidarSesion() {
  usuario = null;
  estados.clear();
  consultas.clear();
}

function comparar(solicitud) {
  if (!solicitud || solicitud.solicitado_por_usuario_id !== usuario) return;
  const { solicitud_id: id, estado } = solicitud;
  const anterior = estados.get(id);
  estados.set(id, estado);
  if (!anterior || anterior === estado || !TEXTOS[estado]) return;
  const [titulo, texto] = TEXTOS[estado];
  Notifications.scheduleNotificationAsync({
    content: { title: titulo, body: `Tu solicitud #${id} ${texto}`, sound: true },
    trigger: Platform.OS === "android" ? { channelId: CANAL } : null
  }).catch(() => {});
}

// Recibe cada respuesta de la API que ya pasa por la app
export function revisarRespuesta(url, options, { status, body }) {
  if (!activas || status < 200 || status > 299) return;
  try {
    if (url.endsWith("/iniciar-sesion")) {
      olvidarSesion();
      usuario = JSON.parse(body).user.usuario_id;
    } else if (usuario !== null && /\/obras\/\d+\/solicitudes(\?|$)/.test(url)) {
      if ((options?.method || "GET") === "GET") consultas.set(url, options);
      [].concat(JSON.parse(body)).forEach(comparar);
    }
  } catch {}
}

async function consultar() {
  const sesion = usuario;
  for (const [url, options] of [...consultas]) {
    try {
      const res = await fetch(url, options);
      const body = await res.text();
      if (usuario !== sesion) return;
      revisarRespuesta(url, options, { status: res.status, body });
    } catch {}
  }
}
// ------------------ FIN NOTIFICACIONES ------------------
