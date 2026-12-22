import { Link, usePathname, useSegments } from 'expo-router';
import { useMemo, useRef, type ReactNode } from 'react';
import { Pressable, useWindowDimensions, View, type ViewStyle } from 'react-native';

import { AppLogo, BRAND } from '@/components/brand/AppLogo';
import { Text } from '@/components/ui/Text';
import { CARD_BOTTOM, CARD_TOP, frameFor, type Frame } from '@/lib/webFrame';
import { useSession } from '@/state/session';
import { fonts, radius, shadows, spacing, useColors } from '@/theme';
import { FrameContext } from './frame';
import { Sidebar } from './Sidebar';

/**
 * The website's frame around every screen (the rules are in lib/webFrame.ts): the phone-width column on
 * narrow windows, and on a computer the menu beside the screen, or a card in the middle for one task at a time.
 * The screens keep their place in the tree in every frame, so nothing starts over when the window is resized.
 */
export function WebShell({ children }: { children: ReactNode }) {
  const colors = useColors();
  const { width, height } = useWindowDimensions();
  const segments = (useSegments() as string[]).join('/');
  const path = usePathname();
  const status = useSession((s) => s.status);
  const frame = useMemo(() => frameFor({ width, height, segments: segments ? segments.split('/') : [], path, status }), [width, height, segments, path, status]);
  const column = useRef<View>(null);
  const card = frame.kind === 'card';

  return (
    <FrameContext.Provider value={frame}>
      <View style={{ flex: 1, flexDirection: 'row', backgroundColor: card || frame.kind === 'phone' ? colors.backdrop : colors.background }}>
        {frame.kind === 'shell' ? <Sidebar /> : null}
        <View style={{ flex: 1, alignItems: 'center' }} {...({ onWheel: (e: WheelEvent) => scrollFromMargin(e, column.current as unknown as HTMLElement | null) } as object)}>
          {card ? <Brand width={frame.width} /> : null}
          <View ref={column} style={columnStyle(frame, colors.border)}>
            {children}
          </View>
        </View>
      </View>
    </FrameContext.Provider>
  );
}

function columnStyle(frame: Frame, border: string): ViewStyle {
  switch (frame.kind) {
    case 'front':
      return { flex: 1, width: '100%' };
    case 'shell':
      return { flex: 1, width: frame.bleed ? '100%' : frame.width, overflow: 'hidden' };
    case 'card':
      return { width: frame.width, height: frame.height, marginBottom: CARD_BOTTOM, borderRadius: radius.xl, borderWidth: 1, borderColor: border, overflow: 'hidden', ...shadows.lg };
    default:
      return { flex: 1, width: '100%', maxWidth: frame.width, overflow: 'hidden' };
  }
}

/** The name above the card, and the way out to the front page (or home). */
function Brand({ width }: { width: number }) {
  return (
    <View role="banner" style={{ height: CARD_TOP, width, justifyContent: 'center' }}>
      <Link href="/" asChild>
        <Pressable accessibilityLabel={`${BRAND.name}, til forsiden`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, alignSelf: 'flex-start' }}>
          <AppLogo size={36} />
          <Text variant="headline" style={{ fontFamily: fonts.extrabold }}>
            {BRAND.name}
          </Text>
        </Pressable>
      </Link>
    </View>
  );
}

/** The wheel over the empty margin scrolls the screen, as on any page (the page itself never scrolls). */
function scrollFromMargin(e: WheelEvent, column: HTMLElement | null) {
  if (!column || column.contains(e.target as Node)) return;
  const box = column.getBoundingClientRect();
  let el = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
  while (el && column.contains(el)) {
    if (el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY)) {
      // Firefox counts in lines.
      el.scrollBy({ top: e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY });
      return;
    }
    el = el.parentElement;
  }
}
