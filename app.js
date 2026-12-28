import React from "react";
import { registerRootComponent } from "expo";
import { Platform } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import * as SecureStore from "expo-secure-store";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import Workspace from "./mobile-ui/Workspace";
import { olvidarSesion, prepararNotificaciones, revisarRespuesta } from "./notificaciones"; // NOTIFICACIONES - Gary Choquehuanca

prepararNotificaciones().catch(() => {}); // NOTIFICACIONES - Gary Choquehuanca

const origins = [process.env.EXPO_PUBLIC_AUTH_API_URL, process.env.EXPO_PUBLIC_TENSADO_API_URL, process.env.EXPO_PUBLIC_CRM_API_URL].filter(Boolean).map(url => new URL(url).origin);
async function transport(url, options) {
  if (!origins.includes(new URL(url).origin)) throw new Error("Destino de API desconocido");
  const res = await fetch(url, options);
  const respuesta = { status: res.status, body: await res.text() };
  revisarRespuesta(url, options, respuesta); // NOTIFICACIONES - Gary Choquehuanca
  return respuesta;
}
async function persist(token) {
  if (!token) olvidarSesion(); // NOTIFICACIONES - Gary Choquehuanca
  if (Platform.OS === "web") return;
  if (token) await SecureStore.setItemAsync("tensado.session", token);
  else await SecureStore.deleteItemAsync("tensado.session");
}
function sanitizeStorageKey(key) {
  if (typeof key !== "string" || !key.startsWith("tensado_")) {
    throw new Error("Clave de almacenamiento no permitida");
  }
  return key.replace(/[^A-Za-z0-9._-]/g, "_");
}
async function getItem(key) {
  if (Platform.OS === "web") return null;
  try {
    return await SecureStore.getItemAsync(sanitizeStorageKey(key));
  } catch {
    return null;
  }
}
async function setItem(key, value) {
  if (Platform.OS === "web") return;
  try {
    const safeKey = sanitizeStorageKey(key);
    if (value == null) await SecureStore.deleteItemAsync(safeKey);
    else await SecureStore.setItemAsync(safeKey, String(value));
  } catch {}
}
async function share(name, bytes) {
  if (!/^desglose_tensados_[0-9-]+\.xlsx$/.test(name)) throw new Error("Nombre de planilla inválido");
  const file = new File(Paths.cache, name);
  file.create({overwrite:true});
  file.write(Uint8Array.from(bytes));
  await Sharing.shareAsync(file.uri, {mimeType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
}
export default function App() {
  return <SafeAreaProvider><SafeAreaView style={{flex:1,minHeight:0}}><Workspace native={Platform.OS !== "web"} transport={transport} persist={persist} share={share} getItem={getItem} setItem={setItem} dom={{style:{flex:1,minHeight:0}}}/></SafeAreaView></SafeAreaProvider>;
}
registerRootComponent(App);
