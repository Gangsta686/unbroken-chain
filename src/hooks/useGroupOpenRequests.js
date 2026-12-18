// Requests to open the Groups tab from outside the app: an invite link (bellum://group/<CODE>,
// at a cold start or while the app runs) or a tap on a group bet notification.
// Uses Linking from react-native and expo-notifications, both already in the build.
//
// A request counts as handled only when the screen has acted on it (`done`). Until then the start
// link and the notification that started the app are offered again, e.g. when the signed-in part
// of the app mounts once the person has signed in.

import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking } from 'react-native';
import { parseGroupLink } from '../../lib/groupBetLinks';
import { isGroupNotificationData } from '../../lib/groupBetNotifications';
import { addNotificationTapListener, forgetLastNotificationResponse, lastNotificationResponse } from '../../lib/notifications';

// Per run of the app.
let handledStartUrl = null;
const handledTaps = new Set();
let nextSeq = 1;

const tapKey = (response) => {
  const notification = response?.notification;
  if (!notification || !isGroupNotificationData(notification.request?.content?.data)) return null;
  return `${notification.request.identifier}:${notification.date}`;
};

/** Marks a request as handled, so it is not offered again. */
function markHandled(request) {
  if (!request) return;
  if (request.startUrl) handledStartUrl = request.startUrl;
  if (request.tapKey) {
    handledTaps.add(request.tapKey);
    forgetLastNotificationResponse();
  }
}

/**
 * @returns {[{code: string|null, isInvalid: boolean, groupId?: string|null, seq: number}|null, () => void]}
 *   the newest request (code null: just open the tab; groupId: the group of a tapped notification)
 *   and a function to call once it has been acted on
 */
export function useGroupOpenRequests() {
  const [request, setRequest] = useState(null);
  const requestRef = useRef(null);

  useEffect(() => {
    let alive = true;
    const push = (fields) => {
      if (!alive) return;
      // A newer request replaces one still waiting: the older one counts as handled.
      markHandled(requestRef.current);
      const next = { code: null, isInvalid: false, ...fields, seq: nextSeq++ };
      requestRef.current = next;
      setRequest(next);
    };
    const fromUrl = (url, isStart) => {
      const link = parseGroupLink(url);
      if (!link) return;
      push({ code: link.code, isInvalid: link.code === null, startUrl: isStart ? url : null });
    };
    const fromTap = (response) => {
      const key = tapKey(response);
      const groupId = response?.notification?.request?.content?.data?.groupId ?? null;
      if (key && !handledTaps.has(key)) push({ tapKey: key, groupId });
    };

    Linking.getInitialURL()
      .then((url) => {
        if (url && url !== handledStartUrl) fromUrl(url, true);
      })
      .catch(() => {});
    const linkSub = Linking.addEventListener('url', ({ url }) => fromUrl(url, false));
    fromTap(lastNotificationResponse());
    const tapSub = addNotificationTapListener(fromTap);
    return () => {
      alive = false;
      linkSub.remove();
      tapSub.remove();
    };
  }, []);

  const done = useCallback(() => {
    markHandled(requestRef.current);
    requestRef.current = null;
    setRequest(null);
  }, []);
  return [request, done];
}
