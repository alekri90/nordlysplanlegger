import { Platform, type TextStyle, type ViewStyle } from 'react-native';

/**
 * Design tokens for Samle gjengen.
 * Warm, light and calm by default; dark is soft charcoal (never pure black) with the same coral–pink signature.
 * Coral is the social "do something" colour; ink (near-black) moves you forward in a flow.
 */

const palette = {
  coral50: '#FFF1F1',
  coral100: '#FFE3E4',
  coral200: '#FFC9CC',
  coral400: '#FF7F86',
  // Light-mode contrast (22.12.2026): white on the main button's gradient 2.55–2.68 → 3.3 (gradientStart and
  // gradientEnd in lightColors), the solid coral 2.95 → 3.24, the red text on its soft pink 3.92 → 4.68, and the third
  // text level 2.6 → 4.8 on the page and 4.5 on a muted card. The dark palette below is untouched.
  coral500: '#F85565',
  coral600: '#F2475A',
  coral700: '#C22B3F',
  pink500: '#FF6B9A',
  green50: '#E9F7EF',
  green500: '#22A06B',
  green600: '#1A8A5A',
  amber500: '#F5A524',
  sand0: '#FFFFFF',
  sand50: '#FBF8F6',
  sand100: '#F5F1EE',
  sand200: '#EDE7E3',
  sand300: '#DCD4CF',
  sand500: '#756D68',
  sand600: '#6E6661',
  sand900: '#16120F',
  night950: '#101116',
  night900: '#191A21',
  night800: '#202128',
  night750: '#292A32',
  night700: '#303139',
  night600: '#3E3F48',
  night500: '#898992',
  night300: '#A1A1AA',
  night100: '#F8F8FA',
  pinkDark: '#FF6385',
  coralDark: '#FF7772',
} as const;

export type ColorTokens = {
  background: string;
  surface: string;
  surfaceMuted: string;
  surfaceRaised: string;
  border: string;
  borderStrong: string;
  text: string;
  textSecondary: string;
  textTertiary: string;
  textOnDark: string;
  textOnPrimary: string;
  primary: string;
  primaryPressed: string;
  primarySoft: string;
  primaryOnSoft: string;
  gradientStart: string;
  gradientEnd: string;
  ink: string;
  inkPressed: string;
  textOnInk: string;
  success: string;
  successSoft: string;
  /** Text in green, on the soft one or on the page: `success` itself is for icons. */
  successOnSoft: string;
  warning: string;
  /** Behind a quiet «watch this» mark, and the text on it. */
  warningSoft: string;
  warningOnSoft: string;
  danger: string;
  dangerSoft: string;
  overlay: string;
  scrim: string;
  skeleton: string;
  tabBar: string;
  /** Dark highlight cards and toasts: ink in light mode, a raised charcoal in dark (ink turns light there). */
  feature: string;
  textOnFeature: string;
  /** Behind the phone-width web layout on desktop. */
  backdrop: string;
  /** Icon tiles that only tell choices apart (they mean nothing by themselves, unlike green and amber above): the tile, and the icon on it. */
  tileLilac: string;
  onTileLilac: string;
  tilePeach: string;
  onTilePeach: string;
  tileMint: string;
  onTileMint: string;
  tileSky: string;
  onTileSky: string;
  tileRose: string;
  onTileRose: string;
  /** My own words in a chat, and the count of new ones: white small text on it has to be read (4.5). */
  bubble: string;
};

export const lightColors: ColorTokens = {
  background: palette.sand50,
  surface: palette.sand0,
  surfaceMuted: palette.sand100,
  surfaceRaised: palette.sand0,
  border: palette.sand200,
  borderStrong: palette.sand300,
  text: palette.sand900,
  textSecondary: palette.sand600,
  textTertiary: palette.sand500,
  textOnDark: '#FFFFFF',
  textOnPrimary: '#FFFFFF',
  primary: palette.coral500,
  primaryPressed: palette.coral600,
  primarySoft: palette.coral100,
  primaryOnSoft: palette.coral700,
  gradientStart: '#F25A4B',
  gradientEnd: '#E85C8A',
  ink: palette.sand900,
  inkPressed: '#2B2521',
  textOnInk: '#FFFFFF',
  success: palette.green500,
  successSoft: palette.green50,
  successOnSoft: '#17744C',
  warning: palette.amber500,
  warningSoft: '#FFF1D6',
  warningOnSoft: '#7A4F00',
  danger: palette.coral700,
  dangerSoft: palette.coral50,
  overlay: 'rgba(15, 12, 10, 0.55)',
  scrim: 'rgba(15, 12, 10, 0.4)',
  skeleton: palette.sand200,
  tabBar: 'rgba(255, 255, 255, 0.96)',
  feature: palette.sand900,
  textOnFeature: '#FFFFFF',
  backdrop: palette.sand200,
  tileLilac: '#EEE6FA',
  onTileLilac: '#45297A',
  tilePeach: '#FFE6D2',
  onTilePeach: '#6E3B0C',
  tileMint: '#DFF3E4',
  onTileMint: '#134A30',
  tileSky: '#DDECF9',
  onTileSky: '#174468',
  tileRose: '#FFE1E5',
  onTileRose: '#8C1D35',
  bubble: '#D8384D',
};

export const darkColors: ColorTokens = {
  background: palette.night950,
  surface: palette.night800,
  surfaceMuted: palette.night900,
  surfaceRaised: palette.night750,
  border: palette.night700,
  borderStrong: palette.night600,
  text: palette.night100,
  textSecondary: palette.night300,
  textTertiary: palette.night500,
  textOnDark: '#FFFFFF',
  textOnPrimary: '#FFFFFF',
  primary: palette.pinkDark,
  primaryPressed: palette.coralDark,
  primarySoft: '#3A1D29',
  primaryOnSoft: '#FFB3C3',
  gradientStart: '#FF7A6B',
  gradientEnd: palette.pink500,
  ink: palette.night100,
  inkPressed: '#FFFFFF',
  textOnInk: palette.night950,
  success: '#3CC48A',
  successSoft: '#15291F',
  successOnSoft: '#5FD6A3',
  warning: palette.amber500,
  warningSoft: '#33260F',
  warningOnSoft: '#F3C66B',
  danger: palette.coralDark,
  dangerSoft: '#3A1D23',
  overlay: 'rgba(0, 0, 0, 0.6)',
  scrim: 'rgba(0, 0, 0, 0.55)',
  skeleton: palette.night750,
  tabBar: 'rgba(25, 26, 33, 0.97)',
  feature: palette.night750,
  textOnFeature: palette.night100,
  backdrop: '#0B0C10',
  tileLilac: '#2B2440',
  onTileLilac: '#CDBBF5',
  tilePeach: '#3A2919',
  onTilePeach: '#F4C79C',
  tileMint: '#183023',
  onTileMint: '#93DFB3',
  tileSky: '#192C3F',
  onTileSky: '#A6CDF3',
  tileRose: '#3D1D27',
  onTileRose: '#F8B1BF',
  bubble: '#D8384D',
};

/** Albert Sans: a geometric, Scandinavian-drawn sans — round and friendly, still crisp at small sizes. */
export const fonts = {
  regular: 'AlbertSans_400Regular',
  medium: 'AlbertSans_500Medium',
  semibold: 'AlbertSans_600SemiBold',
  bold: 'AlbertSans_700Bold',
  extrabold: 'AlbertSans_800ExtraBold',
} as const;

/** Type scale. Sizes are base sizes; Dynamic Type scales them (capped in <Text>). */
export const typography = {
  // Albert Sans is already snug; only the big sizes are tightened a little.
  display: { fontFamily: fonts.extrabold, fontSize: 34, lineHeight: 40, letterSpacing: -0.5 },
  title1: { fontFamily: fonts.bold, fontSize: 28, lineHeight: 34, letterSpacing: -0.3 },
  title2: { fontFamily: fonts.bold, fontSize: 22, lineHeight: 28, letterSpacing: -0.1 },
  title3: { fontFamily: fonts.semibold, fontSize: 18, lineHeight: 24 },
  headline: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22 },
  body: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 23 },
  bodyMedium: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 23 },
  callout: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 21 },
  subhead: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 },
  footnote: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
  caption: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 16, letterSpacing: 0.1 },
  overline: { fontFamily: fonts.semibold, fontSize: 12, lineHeight: 16, letterSpacing: 0.6, textTransform: 'uppercase' },
} satisfies Record<string, TextStyle>;

export type TypographyVariant = keyof typeof typography;

/** 4-pt spacing scale. */
export const spacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  huge: 48,
} as const;

/** Horizontal page gutter. */
export const gutter = 20;

export const radius = {
  sm: 10,
  md: 14,
  lg: 20,
  xl: 28,
  pill: 999,
} as const;

/** Minimum touch target (Apple HIG 44pt, Material 48dp). */
export const touchTarget = 48;

function shadow(y: number, blur: number, opacity: number, elevation: number): ViewStyle {
  return Platform.select<ViewStyle>({
    ios: { shadowColor: '#2A1810', shadowOffset: { width: 0, height: y }, shadowRadius: blur, shadowOpacity: opacity },
    android: { elevation },
    default: { boxShadow: `0px ${y}px ${blur * 2}px rgba(42, 24, 16, ${opacity})` },
  })!;
}

export const shadows = {
  none: {} as ViewStyle,
  sm: shadow(1, 3, 0.06, 1),
  md: shadow(6, 14, 0.08, 4),
  lg: shadow(14, 28, 0.12, 10),
  primary: Platform.select<ViewStyle>({
    ios: { shadowColor: palette.coral500, shadowOffset: { width: 0, height: 8 }, shadowRadius: 16, shadowOpacity: 0.32 },
    android: { elevation: 6 },
    default: { boxShadow: '0px 8px 24px rgba(255, 95, 109, 0.32)' },
  })!,
} as const;

export const motion = {
  fast: 160,
  normal: 240,
  slow: 380,
  spring: { damping: 18, stiffness: 220, mass: 0.9 },
  springSoft: { damping: 22, stiffness: 160, mass: 1 },
} as const;
