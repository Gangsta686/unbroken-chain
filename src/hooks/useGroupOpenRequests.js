// Requests to open the Groups tab from outside the app: an invite link (bellum://group/<CODE>,
// at a cold start or while the app runs) or a tap on a group bet notification.
// Uses Linking from react-native and expo-notifications, both already in the build.

import { useCallback, useEffect, useState } from 'react';
import { Linking } from 'react-native';
import { parseGroupLink } from '../../lib/groupBetLinks';
import { isGroupNotificationData } from '../../lib/groupBetNotifications';
import { addNotificationTapListener, takeLastNotificationResponse } from '../../lib/notifications';

// Per run of the app: the start link and handled taps are not handled again when the signed-in
// part of the app mounts once more (sign out and in).
let initialUrlTaken = false;
const handledTaps = new Set();
let nextSeq = 1;

/**
 * @returns {[{code: string|null, isInvalid: boolean, seq: number}|null, () => void]} the newest
 *   request (code null: just open the tab) and a function to mark it handled
 */
export function useGroupOpenRequests() {
  const [request, setRequest] = useState(null);

  useEffect(() => {
    let alive = true;
    const push = (code, isInvalid = false) => {
      if (alive) setRequest({ code, isInvalid, seq: nextSeq++ });
    };
    const fromUrl = (url) => {
      const link = parseGroupLink(url);
      if (link) push(link.code, link.code === null);
    };
    const fromTap = (response) => {
      const notification = response?.notification;
      if (!notification || !isGroupNotificationData(notification.request?.content?.data)) return;
      const key = `${notification.request.identifier}:${notification.date}`;
      if (handledTaps.has(key)) return;
      handledTaps.add(key);
      push(null);
    };

    if (!initialUrlTaken) {
      initialUrlTaken = true;
      Linking.getInitialURL()
        .then((url) => url && fromUrl(url))
        .catch(() => {});
    }
    const linkSub = Linking.addEventListener('url', ({ url }) => fromUrl(url));
    fromTap(takeLastNotificationResponse());
    const tapSub = addNotificationTapListener(fromTap);
    return () => {
      alive = false;
      linkSub.remove();
      tapSub.remove();
    };
  }, []);

  const done = useCallback(() => setRequest(null), []);
  return [request, done];
}
