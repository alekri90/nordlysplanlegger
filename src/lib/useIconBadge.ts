/**
 * The number on the icon is iOS only (useIconBadge.ios.ts). Android makes its own mark from the notifications that aren't
 * read yet, and expo-notifications can only take a number away there by removing every notification from the app
 * (BadgeHelper.kt calls cancelAll), also the ones about money. So never set it on Android.
 */
export function useIconBadge(_userId: string | null | undefined) {}
