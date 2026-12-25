/** This browser's push subscription, or null when notifications are off, not supported or blocked. */
export async function pushSubscription() {
  try {
    return (await (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription()) ?? null;
  } catch {
    return null;
  }
}
