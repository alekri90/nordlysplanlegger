import type { TextProps } from 'react-native';

/** A real <h1>/<h2>/<h3> on the web (react-native-web picks the tag from the level; React Native's types leave it out). */
export const heading = (level: 1 | 2 | 3) => ({ role: 'heading', 'aria-level': level }) as TextProps;
