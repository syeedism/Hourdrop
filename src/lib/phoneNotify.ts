let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;
let phoneAlertsEnabledMemory = true;

export function isPhoneNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getPhoneNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!isPhoneNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

export function isPhoneAlertsEnabledPref(): boolean {
  return phoneAlertsEnabledMemory;
}

export function setPhoneAlertsEnabledPref(enabled: boolean): void {
  phoneAlertsEnabledMemory = Boolean(enabled);
}

export async function registerNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  if (!swRegistrationPromise) {
    swRegistrationPromise = navigator.serviceWorker
      .getRegistration('/')
      .then((existing) => existing || navigator.serviceWorker.ready)
      .catch(() => null);
  }
  return swRegistrationPromise;
}

export async function requestPhoneNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (!isPhoneNotificationSupported()) return 'unsupported';
  await registerNotificationServiceWorker();
  try {
    const result = await Notification.requestPermission();
    if (result === 'granted') {
      setPhoneAlertsEnabledPref(true);
    }
    return result;
  } catch {
    return Notification.permission;
  }
}

export async function sendAdminPhoneNotification(params: {
  title: string;
  body: string;
  tag?: string;
}): Promise<boolean> {
  if (!isPhoneNotificationSupported() || Notification.permission !== 'granted') {
    return false;
  }
  if (!isPhoneAlertsEnabledPref()) {
    return false;
  }

  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate([200, 100, 200]);
    }
  } catch {
    // Ignore vibration errors
  }

  const options: NotificationOptions = {
    body: params.body,
    icon: '/favicon.ico',
    badge: '/favicon.ico',
    tag: params.tag || `valence-admin-${Date.now()}`,
    requireInteraction: true,
  };

  try {
    const reg = await registerNotificationServiceWorker();
    if (reg && typeof reg.showNotification === 'function') {
      await reg.showNotification(params.title, options);
      return true;
    }
  } catch {
    // Fallback to Notification constructor
  }

  try {
    const n = new Notification(params.title, options);
    n.onclick = () => {
      try {
        window.focus();
      } catch {
        // Ignore
      }
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}
