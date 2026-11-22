import { apiFetch } from './api';

export async function enablePushNotifications(path: string, token?: string) {
  const publicKey = import.meta.env.VITE_VAPID_PUBLIC_KEY;
  if (!publicKey || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    throw new Error('Push notifications are not configured on this device.');
  }
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Allow browser notifications to receive restaurant alerts.');
  const registration = await navigator.serviceWorker.register('/service-worker.js');
  const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeKey(publicKey) });
  await apiFetch(path, { method: 'POST', token, body: { subscription } });
}

function decodeKey(key: string) {
  const decoded = window.atob(key.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(decoded, (character) => character.charCodeAt(0));
}