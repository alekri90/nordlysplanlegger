import { useWindowDimensions } from 'react-native';

/** The phone's text is set clearly larger than normal: rows give the words more room. */
export const useBigText = () => useWindowDimensions().fontScale > 1.15;
