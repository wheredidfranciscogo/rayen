/**
 * The one switch for reminders, at the foot of the Backup sheet (the sheet is where people
 * already go to find out what happens to their garden).
 *
 * It says plainly what leaves the phone before it asks for anything, because "nothing is
 * sent anywhere" was the app's promise until this existed. See lib/reminders.ts and D15.
 */

import * as React from 'react';

import {
  currentSubscription,
  reminderServerReady,
  reminderSupport,
  sendTimeLocal,
  turnOffReminders,
  turnOnReminders,
} from '../lib/reminders';
import { useStore } from '../lib/store';

type State = 'checking' | 'off' | 'on' | 'working' | 'denied' | 'failed';

export function Reminders() {
  const { plants } = useStore();
  const support = React.useMemo(() => reminderSupport(), []);
  const [state, setState] = React.useState<State>('checking');
  // The row appears only once the server says reminders are set up. Until it is (no
  // storage, no keys), a button that can only fail is worse than no button.
  const [served, setServed] = React.useState(false);

  React.useEffect(() => {
    if (support === 'unsupported') return;
    let spent = false;
    void reminderServerReady().then((ready) => {
      if (!spent) setServed(ready);
    });
    return () => {
      spent = true;
    };
  }, [support]);

  React.useEffect(() => {
    if (support !== 'ready') return;
    let spent = false;
    void currentSubscription().then((subscription) => {
      if (spent) return;
      if (Notification.permission === 'denied') setState('denied');
      else setState(subscription && Notification.permission === 'granted' ? 'on' : 'off');
    });
    return () => {
      spent = true;
    };
  }, [support]);

  if (support === 'unsupported' || !served) return null;

  if (support === 'needs-install') {
    return (
      <section className="reminders" aria-label="Reminders">
        <p className="backup__why">
          Reminders need Rayen on your home screen. Tap Share, then Add to Home Screen, and open
          it from there.
        </p>
      </section>
    );
  }

  const turnOn = () => {
    setState('working');
    void turnOnReminders(plants).then((outcome) =>
      setState(outcome === 'on' ? 'on' : outcome === 'denied' ? 'denied' : 'failed'),
    );
  };

  const turnOff = () => {
    setState('working');
    turnOffReminders().then(
      () => setState('off'),
      () => setState('on'),
    );
  };

  return (
    <section className="reminders" aria-label="Reminders">
      {state === 'on' ? (
        <>
          <p className="backup__why">
            Reminders are on. You get one nudge a day, around {sendTimeLocal()}, when a plant would
            like water.
          </p>
          <button type="button" className="sheet__alt" onClick={turnOff}>
            turn off reminders
          </button>
        </>
      ) : (
        <>
          <p className="backup__why">
            A nudge once a day, around {sendTimeLocal()}, when a plant would like water. To send it,
            Rayen's server keeps your phone's push address and the date each plant is next due. No
            names and no photos. Turn it off and they are deleted.
          </p>
          {state === 'denied' && (
            <p className="backup__bad">
              Notifications are blocked for Rayen. Allow them in your phone's settings, then try
              again.
            </p>
          )}
          {state === 'failed' && (
            <p className="backup__bad">Reminders could not be turned on. Try again in a moment.</p>
          )}
          <button
            type="button"
            className="sheet__alt"
            onClick={turnOn}
            disabled={state === 'checking' || state === 'working'}
          >
            {state === 'working' ? 'turning on…' : 'remind me'}
          </button>
        </>
      )}
    </section>
  );
}
