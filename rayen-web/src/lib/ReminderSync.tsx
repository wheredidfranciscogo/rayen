import * as React from 'react';

import { syncReminders } from './reminders';
import { useStore } from './store';

/**
 * Keeps the server's dates in step with the garden, for a phone that has reminders on.
 *
 * Without it, watering a plant would leave the server believing it was still due, and the
 * evening reminder would be wrong in the one way that makes people turn reminders off. It
 * waits a moment after the last change, so a burst of waterings is one request, and it
 * also runs once when the app opens, which corrects the timezone after travelling.
 * Renders nothing, and does nothing unless reminders are switched on.
 */
export function ReminderSync() {
  const { plants } = useStore();
  React.useEffect(() => {
    const wait = window.setTimeout(() => void syncReminders(plants), 1500);
    return () => window.clearTimeout(wait);
  }, [plants]);
  return null;
}
