import { Platform } from 'react-native';

/** On a computer Enter in a field does what the button does. The app keeps its keyboards as they are. */
export function onEnter(run: () => void, ready = true) {
  return Platform.OS === 'web' ? { onSubmitEditing: () => (ready ? run() : undefined) } : null;
}
