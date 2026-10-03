import { useLayoutEffect } from 'react';
import { FadeIn } from 'react-native-reanimated';

// Message ids whose entrance already played; a recycled or refetched row appears
// instantly instead of fading in again. Capped so long sessions (thousands of
// rendered messages) don't grow the set for the app's lifetime; a cleared id at
// worst replays one fade.
const ENTERED_IDS_CAP = 2000;
const enteredIds = new Set<number>();

// Returns a declarative entering animation the first time a message id is seen, and
// undefined afterwards. Unlike a manual opacity shared value, Reanimated drives the
// fade to the row's natural opacity on the UI thread, so an interrupted animation can
// never leave a row stuck invisible.
export function useMessageEntrance(itemId: number) {
  const isFirstEntrance = !enteredIds.has(itemId);

  useLayoutEffect(() => {
    if (enteredIds.size >= ENTERED_IDS_CAP) {
      enteredIds.clear();
    }
    enteredIds.add(itemId);
  }, [itemId]);

  return isFirstEntrance ? FadeIn.duration(350) : undefined;
}
